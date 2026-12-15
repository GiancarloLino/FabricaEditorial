const fs = require('node:fs')
const path = require('node:path')

const { getItem, insist } = require('./lotes.cjs')
const { cleanupSupabaseStorage, uploadToSupabaseStorage } = require('./publicador.cjs')

const CAMPO_GRANDE_OFFSET = '-04:00'

/**
 * Lê as credenciais Supabase configuradas para o agendamento em nuvem.
 * Desabilitado automaticamente quando `FABRICA_DISABLE_CLOUD=1` ou sem `service_role`.
 */
function getSupabaseRestConfig(env = process.env) {
  const url = String((env && env.VINHEDO_SUPABASE_URL) || '')
    .trim()
    .replace(/\/+$/, '')
  const serviceKey = String((env && env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY) || '').trim()
  const disabled = String((env && env.FABRICA_DISABLE_CLOUD) || '') === '1'
  return {
    url,
    serviceKey,
    enabled: !disabled && url.startsWith('https://') && Boolean(serviceKey),
  }
}

/**
 * Indica se a fila em nuvem Supabase está habilitada e autenticada para operação.
 */
function cloudSchedulingEnabled(env = process.env) {
  return getSupabaseRestConfig(env).enabled
}

/**
 * Converte data (`YYYY-MM-DD`) e hora local (`HH:MM`) de Campo Grande (-04:00) em ISO-8601 com offset.
 */
function toCampoGrandeIso(dia, hora) {
  const d = String(dia || '').trim()
  const h = String(hora || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw new Error(`Data inválida para agendamento em nuvem: "${dia}".`)
  }
  const match = h.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!match) {
    throw new Error(`Horário inválido para agendamento em nuvem: "${hora}".`)
  }
  const hh = Number(match[1])
  const mm = Number(match[2])
  const ss = Number(match[3] || '0')
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    throw new Error(`Horário fora do intervalo válido: "${hora}".`)
  }
  const iso = `${d}T${match[1]}:${match[2]}:${match[3] || '00'}${CAMPO_GRANDE_OFFSET}`
  if (Number.isNaN(new Date(iso).getTime())) {
    throw new Error(`Data/horário inválido para agendamento em nuvem: "${dia} ${hora}".`)
  }
  return iso
}

/**
 * Formata o rótulo curto exibido no painel e salvo no SQLite local para agendamentos em nuvem.
 */
function formatRegistroNuvem(hora) {
  return `Nuvem Supabase · ${String(hora || '--:--').trim() || '--:--'} CG`
}

async function restRequest(cfg, pathAndQuery, init = {}, fetchImpl = fetch) {
  const headers = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers || {}),
  }
  const res = await fetchImpl(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers,
  })
  const text = await res.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  if (!res.ok) {
    const detail = typeof parsed === 'string' ? parsed : parsed && parsed.message ? parsed.message : JSON.stringify(parsed)
    throw new Error(`Supabase REST HTTP ${res.status}: ${detail}`)
  }
  return parsed
}

function collectObjectNames(rows) {
  const names = []
  for (const row of Array.isArray(rows) ? rows : []) {
    for (const entry of Array.isArray(row && row.media_urls) ? row.media_urls : []) {
      const objName = entry && typeof entry === 'object' ? String(entry.objectName || '').trim() : ''
      if (objName) names.push(objName)
    }
  }
  return [...new Set(names)]
}

/**
 * Sincroniza o registro de agendamento em nuvem na tabela local `acompanhamento`
 * preservando o `estado` da `fila` (por exemplo `aprovado`) para manter ações do painel.
 */
function registrarAgendamentoNuvemLocal(db, item, registro, agendadoPara = null) {
  if (!db || !item || !item.dia || !item.id || !item.versao) return
  if (registro === null) {
    db.prepare(
      `UPDATE acompanhamento
       SET agendadoEm = NULL,
           agendadoPara = NULL,
           registroAgendamento = NULL
       WHERE dia = ? AND id = ? AND versao = ?`
    ).run(item.dia, item.id, item.versao)
    return
  }

  const nowIso = new Date().toISOString()
  db.prepare(
    `INSERT INTO acompanhamento (dia, id, versao, agendadoEm, agendadoPara, registroAgendamento)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(dia, id, versao) DO UPDATE SET
       agendadoEm = COALESCE(acompanhamento.agendadoEm, excluded.agendadoEm),
       agendadoPara = COALESCE(excluded.agendadoPara, acompanhamento.agendadoPara),
       registroAgendamento = excluded.registroAgendamento`
  ).run(item.dia, item.id, item.versao, nowIso, agendadoPara, registro)
}

/**
 * Cancela qualquer agendamento pendente na nuvem para `(dia, id)` e limpa suas mídias no Storage.
 */
async function cancelarNaNuvem(dia, id, motivo = 'Cancelado pelo painel local', opts = {}) {
  const cfg = getSupabaseRestConfig(opts.env)
  if (!cfg.enabled) return { skipped: true, cancelled: 0, rows: [] }

  const fetchImpl = opts.fetchImpl || fetch
  const cleanupFn = opts.cleanupFn || cleanupSupabaseStorage

  const active = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?select=id,estado,media_urls,versao&dia=eq.${encodeURIComponent(dia)}&peca_id=eq.${encodeURIComponent(id)}&estado=in.(agendada,publicando)`,
    { method: 'GET' },
    fetchImpl
  )

  if ((active || []).some((r) => r.estado === 'publicando')) {
    throw new Error('Esta peça está sendo publicada na nuvem neste instante. Aguarde alguns segundos antes de alterá-la.')
  }

  const scheduledIds = (active || []).filter((r) => r.estado === 'agendada').map((r) => r.id)
  if (scheduledIds.length === 0) {
    return { skipped: false, cancelled: 0, rows: [] }
  }

  const updated = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?dia=eq.${encodeURIComponent(dia)}&peca_id=eq.${encodeURIComponent(id)}&estado=eq.agendada`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        estado: 'cancelada',
        ultimo_erro: motivo || null,
      }),
    },
    fetchImpl
  )

  const objectNames = collectObjectNames(updated)
  if (objectNames.length > 0) {
    await Promise.resolve(cleanupFn(objectNames)).catch(() => {})
  }

  return {
    skipped: false,
    cancelled: Array.isArray(updated) ? updated.length : 0,
    rows: Array.isArray(updated) ? updated : [],
  }
}

/**
 * Envia mídias da peça para o Storage e agenda publicação 24/7 na tabela `fabrica_publicacoes_agendadas`.
 */
async function agendarNaNuvem(db, lotsDir, dia, id, opts = {}) {
  const cfg = getSupabaseRestConfig(opts.env)
  insist(cfg.enabled, 'Agendamento em nuvem Supabase não configurado neste ambiente.')

  const fetchImpl = opts.fetchImpl || fetch
  const uploadFn = opts.uploadFn || uploadToSupabaseStorage
  const cleanupFn = opts.cleanupFn || cleanupSupabaseStorage

  const item = opts.item || getItem(db, lotsDir, dia, id)
  insist(item, 'Peça não encontrada para agendamento em nuvem.')

  const agendadoParaIso = toCampoGrandeIso(item.dia, item.hora)
  const files = (item.slides || []).map((s) => path.join(lotsDir, item.dia, s.nome))
  insist(files.length > 0, 'Peça sem slides disponíveis para agendar na nuvem.')
  for (const file of files) {
    insist(fs.existsSync(file) && fs.statSync(file).size > 0, `Arquivo de mídia ausente ou vazio: ${path.basename(file)}`)
  }

  const existing = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?select=id,dia,peca_id,versao,estado,agendado_para,media_urls,publicacao_id,permalink&dia=eq.${encodeURIComponent(item.dia)}&peca_id=eq.${encodeURIComponent(item.id)}&estado=in.(agendada,publicando,publicado)&order=atualizado_em.desc&limit=5`,
    { method: 'GET' },
    fetchImpl
  )

  const publishedSame = (existing || []).find((r) => r.estado === 'publicado' && r.versao === item.versao)
  if (publishedSame) {
    return {
      ok: true,
      alreadyPublished: true,
      row: publishedSame,
      registro: formatRegistroNuvem(item.hora),
      agendadoPara: item.hora || '',
    }
  }

  if ((existing || []).some((r) => r.estado === 'publicando')) {
    throw new Error('Peça já está em publicação automática na nuvem neste momento.')
  }

  const activeRow = (existing || []).find((r) => r.estado === 'agendada')
  if (activeRow) {
    const sameVersao = activeRow.versao === item.versao
    const sameTime = new Date(activeRow.agendado_para).getTime() === new Date(agendadoParaIso).getTime()
    if (sameVersao && sameTime) {
      const registro = formatRegistroNuvem(item.hora)
      registrarAgendamentoNuvemLocal(db, item, registro, item.hora || agendadoParaIso)
      return {
        ok: true,
        alreadyScheduled: true,
        row: activeRow,
        registro,
        agendadoPara: item.hora || '',
      }
    }
    await cancelarNaNuvem(item.dia, item.id, 'Substituído por nova versão ou horário', opts)
  }

  const prefix = `agendado/${item.dia}/${item.id}-${String(item.versao || '').slice(0, 8)}`
  const uploaded = await uploadFn(files, prefix)
  const uploadedNames = (uploaded || []).map((u) => u && u.objectName).filter(Boolean)

  let inserted
  try {
    inserted = await restRequest(
      cfg,
      'fabrica_publicacoes_agendadas',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          dia: item.dia,
          peca_id: item.id,
          versao: item.versao,
          formato: item.formato,
          titulo: item.titulo,
          vinho: item.vinho || '',
          conta: item.conta || '@vinhedovirtual',
          legenda: item.legenda || '',
          media_urls: uploaded,
          agendado_para: agendadoParaIso,
          estado: 'agendada',
        }),
      },
      fetchImpl
    )
  } catch (err) {
    if (uploadedNames.length > 0) {
      await Promise.resolve(cleanupFn(uploadedNames)).catch(() => {})
    }
    throw err
  }

  const registro = formatRegistroNuvem(item.hora)
  registrarAgendamentoNuvemLocal(db, item, registro, item.hora || agendadoParaIso)

  return {
    ok: true,
    scheduled: true,
    row: Array.isArray(inserted) ? inserted[0] : inserted,
    registro,
    agendadoPara: item.hora || '',
  }
}

/**
 * Verifica se a peça está ativamente sendo publicada na nuvem neste momento.
 */
async function assertNaoPublicandoNaNuvem(dia, id, opts = {}) {
  const cfg = getSupabaseRestConfig(opts.env)
  if (!cfg.enabled) return
  const fetchImpl = opts.fetchImpl || fetch
  const active = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?select=id,estado&dia=eq.${encodeURIComponent(dia)}&peca_id=eq.${encodeURIComponent(id)}&estado=eq.publicando&limit=1`,
    { method: 'GET' },
    fetchImpl
  )
  if (Array.isArray(active) && active.length > 0) {
    throw new Error('Esta peça está sendo publicada na nuvem neste instante; aguarde alguns segundos antes de editar.')
  }
}

/**
 * Atualiza legenda, horário e versão de uma peça já agendada na nuvem sem reenviar imagens,
 * ou agenda na nuvem caso ainda não exista registro ativo.
 */
async function atualizarAgendamentoNaNuvem(db, lotsDir, dia, id, item, opts = {}) {
  const cfg = getSupabaseRestConfig(opts.env)
  if (!cfg.enabled) return { skipped: true }

  const targetItem = item || getItem(db, lotsDir, dia, id)
  insist(targetItem, 'Peça não encontrada para atualizar na nuvem.')

  const fetchImpl = opts.fetchImpl || fetch
  const agendadoParaIso = toCampoGrandeIso(targetItem.dia, targetItem.hora)

  const active = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?select=id,estado,versao&dia=eq.${encodeURIComponent(targetItem.dia)}&peca_id=eq.${encodeURIComponent(targetItem.id)}&estado=in.(agendada,publicando)&order=atualizado_em.desc&limit=5`,
    { method: 'GET' },
    fetchImpl
  )

  if ((active || []).some((r) => r.estado === 'publicando')) {
    throw new Error('Esta peça está sendo publicada na nuvem neste instante; aguarde alguns segundos antes de editar.')
  }

  const activeRow = (active || []).find((r) => r.estado === 'agendada')
  if (!activeRow) {
    return agendarNaNuvem(db, lotsDir, targetItem.dia, targetItem.id, { ...opts, item: targetItem })
  }

  const updated = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?id=eq.${encodeURIComponent(activeRow.id)}&estado=eq.agendada`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        versao: targetItem.versao,
        legenda: targetItem.legenda || '',
        agendado_para: agendadoParaIso,
      }),
    },
    fetchImpl
  )

  if (!Array.isArray(updated) || updated.length === 0) {
    throw new Error('Agendamento já estava em transição na nuvem; atualize o painel para conferir o status.')
  }

  const registro = formatRegistroNuvem(targetItem.hora)
  registrarAgendamentoNuvemLocal(db, targetItem, registro, targetItem.hora || agendadoParaIso)

  return {
    ok: true,
    updated: true,
    row: updated[0],
    registro,
    agendadoPara: targetItem.hora || '',
  }
}

/**
 * Consulta os registros mais recentes de agendamento/publicação na nuvem Supabase.
 */
async function buscarStatusNuvem(filtros = [], opts = {}) {
  const cfg = getSupabaseRestConfig(opts.env)
  if (!cfg.enabled) return []

  const fetchImpl = opts.fetchImpl || fetch
  const dias = [...new Set((Array.isArray(filtros) ? filtros : []).map((f) => f && f.dia).filter(Boolean))]
  const diaFilter = dias.length > 0 && dias.length <= 10 ? `&dia=in.(${dias.map((d) => encodeURIComponent(d)).join(',')})` : ''

  const rows = await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?select=id,dia,peca_id,versao,formato,estado,agendado_para,publicacao_id,permalink,ultimo_erro,publicado_em,atualizado_em${diaFilter}&order=atualizado_em.desc&limit=60`,
    { method: 'GET' },
    fetchImpl
  )

  return Array.isArray(rows) ? rows : []
}

/**
 * Lista alertas não lidos gerados pela publicação automática na nuvem.
 */
async function listarAlertasNuvem(opts = {}) {
  const cfg = getSupabaseRestConfig(opts.env)
  if (!cfg.enabled) return []
  const fetchImpl = opts.fetchImpl || fetch
  const rows = await restRequest(
    cfg,
    'fabrica_alertas?select=id,tipo,severidade,titulo,mensagem,dia,peca_id,lido,webhook_enviado,criado_em&lido=eq.false&order=criado_em.desc&limit=20',
    { method: 'GET' },
    fetchImpl
  )
  return Array.isArray(rows) ? rows : []
}

/**
 * Marca um alerta persistido no Supabase como visto/lido.
 */
async function marcarAlertaLidoNaNuvem(id, opts = {}) {
  const cleanId = String(id || '').trim()
  insist(cleanId, 'ID de alerta obrigatório.')
  const cfg = getSupabaseRestConfig(opts.env)
  if (!cfg.enabled) return { skipped: true }
  const fetchImpl = opts.fetchImpl || fetch
  const updated = await restRequest(
    cfg,
    `fabrica_alertas?id=eq.${encodeURIComponent(cleanId)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        lido: true,
        lido_em: new Date().toISOString(),
      }),
    },
    fetchImpl
  )
  return { ok: true, row: Array.isArray(updated) ? updated[0] || null : updated }
}

module.exports = {
  agendarNaNuvem,
  assertNaoPublicandoNaNuvem,
  atualizarAgendamentoNaNuvem,
  buscarStatusNuvem,
  cancelarNaNuvem,
  cloudSchedulingEnabled,
  formatRegistroNuvem,
  listarAlertasNuvem,
  marcarAlertaLidoNaNuvem,
  registrarAgendamentoNuvemLocal,
  toCampoGrandeIso,
}
