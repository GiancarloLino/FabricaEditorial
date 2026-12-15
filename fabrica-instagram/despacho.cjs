const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

const { localDateTime, CLOCK_PATTERN } = require('./lib/lotes.cjs')
const { publicarNoInstagram } = require('./lib/publicador.cjs')
const {
  acquireProductionLock,
  claimNextWeeklyDay,
  completeWeeklyDay,
  getConfig,
  getProductionLock,
  getWeeklyQueue,
  releaseProductionLock,
  setConfig,
} = require('./lib/db.cjs')
const {
  agendarNaNuvem,
  buscarStatusNuvem,
  cloudSchedulingEnabled,
  registrarAgendamentoNuvemLocal,
} = require('./lib/nuvem.cjs')

const executar = promisify(execFile)
const DEFAULT_AGENTAPI = path.join(os.homedir(), '.gemini', 'antigravity', 'bin', 'agentapi.bat')
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i

function resolveAgentApi() {
  return process.env.FABRICA_AGENTAPI_PATH || DEFAULT_AGENTAPI
}

function gravarTarefa(rootDir, tipo, payload) {
  const dir = path.join(rootDir, 'tarefas')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = path.join(dir, `${stamp}-${tipo}.json`)
  fs.writeFileSync(file, JSON.stringify({ tipo, criadoEm: new Date().toISOString(), ...payload }, null, 2), 'utf8')
  return file
}

async function runAgentApi(rootDir, args) {
  const agentapi = resolveAgentApi()
  if (!fs.existsSync(agentapi)) {
    throw new Error('agentapi.bat não encontrado em: ' + agentapi)
  }
  const { stdout, stderr } = await executar('cmd.exe', ['/c', agentapi, ...args], {
    cwd: rootDir,
    windowsHide: true,
    timeout: 45000,
  })
  return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() }
}

async function dispararAntigravity({ db, rootDir, tipo, titulo, payload, model, conversationId, promptOverride }) {
  const tarefaPath = gravarTarefa(rootDir, tipo, payload)
  const chosenModel = model || process.env.FABRICA_ANTIGRAVITY_MODEL || 'flash'
  const cleanTitle = String(titulo || 'Fabrica Vinhedo').replace(/["\r\n]/g, ' ').slice(0, 80)
  const prompt =
    promptOverride ||
    `Execute a tarefa da Fabrica Editorial Vinhedo Virtual descrita em ${tarefaPath}. Leia os arquivos de fabrica-instagram/agentes/ correspondentes, atualize as estacoes em tempo real via painel.cjs estacao (--progresso), use somente referencias reais de garrafas (salvar-referencia), libere a trava via painel.cjs lock liberar ao final e siga rigorosamente OPERACAO.md.`

  const savedId = db ? (getConfig(db).fabrica_conversation_id || '').trim() : ''
  const targetId = String(conversationId || savedId || '').trim()

  if (targetId) {
    try {
      const sent = await runAgentApi(rootDir, [
        'send-message',
        `--title=${cleanTitle}`,
        targetId,
        prompt,
      ])
      return {
        modo: 'send-message',
        conversationId: targetId,
        tarefaPath,
        model: chosenModel,
        ...sent,
      }
    } catch {
      // Conversa antiga pode ter sido removida: cai para new-conversation abaixo
    }
  }

  const created = await runAgentApi(rootDir, [
    'new-conversation',
    `--model=${chosenModel}`,
    `--title=${cleanTitle}`,
    prompt,
  ])
  const match = UUID_RE.exec(created.stdout + '\n' + created.stderr)
  const newId = match ? match[0] : ''
  if (newId && db) {
    try {
      setConfig(db, 'fabrica_conversation_id', newId)
    } catch {}
  }
  return {
    modo: 'new-conversation',
    conversationId: newId || null,
    tarefaPath,
    model: chosenModel,
    ...created,
  }
}

async function enviarRespostaAoAgente({ db, rootDir, estacao, mensagem, conversationId, dia, pecaId, anexoPath }) {
  const extraFoto = anexoPath ? ` Foto de referencia salva em: ${anexoPath}.` : ''
  const prompt = `O proprietario respondeu no painel da Fabrica Editorial para a estacao ${estacao}${dia ? ` (lote ${dia}${pecaId ? ' peca ' + pecaId : ''})` : ''}: "${mensagem}".${extraFoto} Retome a execucao desta etapa imediatamente atualizando o progresso via node painel.cjs estacao ${estacao} ...`
  return dispararAntigravity({
    db,
    rootDir,
    tipo: `resposta-${estacao}`,
    titulo: `Vinhedo · Resposta para ${estacao}`,
    payload: { acao: 'resposta_usuario', estacao, dia, pecaId, mensagem, anexoPath: anexoPath || null },
    conversationId,
    promptOverride: prompt,
  })
}

function isDueNow(item, clock) {
  const [today, now] = clock
  return Boolean(item && item.dia === today && CLOCK_PATTERN.test(item.hora || '') && item.hora <= now)
}

function isFutureScheduled(item, clock) {
  const [today, now] = clock
  if (!item || !CLOCK_PATTERN.test(item.hora || '')) return false
  return item.dia > today || (item.dia === today && item.hora > now)
}

function getNextScheduledSummary(items, clock = localDateTime()) {
  const queued = (items || [])
    .filter((i) => i.estado === 'aprovado' && isFutureScheduled(i, clock))
    .sort((a, b) => (a.dia + ' ' + a.hora).localeCompare(b.dia + ' ' + b.hora))
  if (!queued.length) return null
  const next = queued[0]
  return {
    dia: next.dia,
    id: next.id,
    formato: next.formato,
    hora: next.hora,
    totalAguardando: queued.length,
    resumo: `${next.id} (${next.formato}) em ${next.dia.split('-').reverse().join('/')} às ${next.hora}`,
  }
}

async function syncCloudQueue({
  allItems,
  cfg,
  clock,
  changeStateFn,
  updateStation,
  onEvent,
  syncAgendarNuvem,
  syncBuscarNuvem,
  markCloudLocal,
}) {
  const pendingLocal = allItems.filter((item) => item.estado !== 'publicado' && item.estado !== 'descartado')
  if (pendingLocal.length === 0) return

  const cloudRows = await syncBuscarNuvem(pendingLocal.map((i) => ({ dia: i.dia, peca_id: i.id })))
  const latestByPiece = new Map()
  for (const row of Array.isArray(cloudRows) ? cloudRows : []) {
    if (!row || !row.dia || !row.peca_id) continue
    const key = `${row.dia}:${row.peca_id}`
    if (!latestByPiece.has(key)) latestByPiece.set(key, row)
  }

  for (const item of pendingLocal) {
    try {
      const row = latestByPiece.get(`${item.dia}:${item.id}`)
      const sameVersionRow = row && row.versao === item.versao ? row : null

      if (sameVersionRow && sameVersionRow.estado === 'publicado') {
        const receipt = sameVersionRow.permalink || sameVersionRow.publicacao_id || 'publicado-nuvem'
        if (item.estado === 'pendente') {
          changeStateFn('aprovado', item.dia, item.id, item.versao, 'nuvem-reconciliacao')
        }
        if (item.estado === 'pendente' || item.estado === 'aprovado' || item.estado === 'ajuste') {
          changeStateFn('reservar', item.dia, item.id, item.versao, 'agora')
        }
        changeStateFn('confirmar', item.dia, item.id, item.versao, receipt)
        updateStation('05-publicacao', {
          status: 'ocioso',
          tarefa: `Publicado na nuvem: ${receipt}`,
          diaAtual: item.dia,
          pecaAtual: item.id,
          progresso: 100,
        })
        onEvent({ tipo: 'lote', acao: 'publicado', dia: item.dia, id: item.id })
        continue
      }

      if (sameVersionRow && sameVersionRow.estado === 'agendada' && item.estado === 'aprovado') {
        if (!String(item.registroAgendamento || '').startsWith('Nuvem Supabase')) {
          markCloudLocal(item, `Nuvem Supabase · ${item.hora || '--:--'} CG`, item.hora || sameVersionRow.agendado_para)
          onEvent({ tipo: 'lote', acao: 'agendado_nuvem', dia: item.dia, id: item.id })
        }
        continue
      }

      if (sameVersionRow && sameVersionRow.estado === 'erro' && item.estado === 'aprovado') {
        markCloudLocal(item, null)
        changeStateFn('reservar', item.dia, item.id, item.versao, 'agora')
        changeStateFn(
          'incerto',
          item.dia,
          item.id,
          item.versao,
          `Falha na publicação em nuvem: ${sameVersionRow.ultimo_erro || 'erro desconhecido'}`.slice(0, 1900)
        )
        updateStation('05-publicacao', {
          status: 'erro',
          tarefa: `Falha no agendamento em nuvem (${item.dia} ${item.id}): ${sameVersionRow.ultimo_erro || 'erro desconhecido'}`.slice(0, 260),
          diaAtual: item.dia,
          pecaAtual: item.id,
          progresso: 100,
        })
        onEvent({ tipo: 'lote', acao: 'erro-publicacao', dia: item.dia, id: item.id })
        continue
      }

      if (!isFutureScheduled(item, clock) || String(item.registroAgendamento || '').startsWith('Nuvem Supabase')) {
        continue
      }

      const canAutoSchedule =
        item.estado === 'aprovado' ||
        (cfg.modo_operacao === 'autopilot' && cfg.pausada !== 'true' && item.estado === 'pendente' && item.qaStatus === 'aprovado')

      if (!canAutoSchedule) continue
      if (sameVersionRow && ['agendada', 'publicando', 'publicado', 'erro'].includes(sameVersionRow.estado)) {
        continue
      }

      if (item.estado === 'pendente') {
        changeStateFn('aprovado', item.dia, item.id, item.versao, 'autopilot-nuvem')
      }
      const res = await syncAgendarNuvem(item.dia, item.id, item)
      if (res && res.registro) {
        markCloudLocal(item, res.registro, res.agendadoPara || item.hora)
      }
      updateStation('05-publicacao', {
        status: 'ocioso',
        tarefa: `Agendado na nuvem (${item.dia} ${item.hora})`,
        diaAtual: item.dia,
        pecaAtual: item.id,
        progresso: 100,
      })
      onEvent({ tipo: 'lote', acao: 'agendado_nuvem', dia: item.dia, id: item.id })
    } catch (err) {
      console.error('Falha ao sincronizar peça na nuvem:', item.dia, item.id, err.message)
    }
  }
}

function acompanhar(db, getItem, opts = {}) {
  const rootDir = opts.rootDir || path.resolve(__dirname)
  const onEvent = opts.onEvent || (() => {})
  const enviar =
    opts.enviar ||
    ((tipo, titulo, payload) =>
      dispararAntigravity({ rootDir, tipo, titulo, payload }))
  const publicar = opts.publicar || publicarNoInstagram
  const nowClock = opts.nowClock || localDateTime
  const reloadEnv = opts.reloadEnv || (() => {})
  const updateStation = opts.updateStation || (() => {})
  const listAllItems = opts.listItems || null
  const changeStateFn = opts.changeState || null
  const isCloudEnabled = opts.cloudEnabled || cloudSchedulingEnabled
  const syncAgendarNuvem =
    opts.agendarNaNuvem ||
    ((dia, id, item) => agendarNaNuvem(db, opts.lotsDir || path.join(rootDir, 'lotes'), dia, id, { item }))
  const syncBuscarNuvem = opts.buscarStatusNuvem || ((filtros) => buscarStatusNuvem(filtros))
  const markCloudLocal =
    opts.registrarAgendamentoNuvemLocal ||
    ((item, registro, agendadoPara) => registrarAgendamentoNuvemLocal(db, item, registro, agendadoPara))
  const listItemsForDay = opts.listItemsForDay || (() => [])
  const avancarFilaSemanal = opts.avancarFilaSemanal !== false
  const intervalMs = Number(opts.intervalMs) || 15000

  let activeRun = null
  const tentativasErro = new Map()

  async function runVerificar() {
    try {
      const cfgRows = db.prepare('SELECT chave, valor FROM config_fabrica').all()
      const cfg = Object.fromEntries(cfgRows.map((r) => [r.chave, r.valor]))
      if (cfg.pausada === 'true') return

      const clock = nowClock()

      // 1. Pedidos de ajuste continuam acionando o agente criativo
      const ajusteRows = db
        .prepare(
          `SELECT f.dia, f.id, f.versao, f.estado, f.motivo
           FROM fila f
           LEFT JOIN avisos_aprovacao a ON a.versao = f.versao
           WHERE f.estado = 'ajuste'
             AND (a.versao IS NULL OR (a.entregue = 0 AND a.tentar <= unixepoch()))`
        )
        .all()

      const ajustes = []
      for (const r of ajusteRows) {
        const item = getItem(r.dia, r.id)
        if (!item || item.estado !== 'ajuste' || item.versao !== r.versao) continue
        const lease = db
          .prepare(
            `INSERT INTO avisos_aprovacao(versao, tentar) VALUES(?, unixepoch()+180)
             ON CONFLICT(versao) DO UPDATE SET tentar=excluded.tentar WHERE entregue=0 AND tentar<=unixepoch()`
          )
          .run(r.versao)
        if (lease.changes) ajustes.push({ dia: r.dia, id: r.id, versao: r.versao, motivo: r.motivo })
      }

      if (ajustes.length) {
        await enviar('ajustar-lote', 'Vinhedo · Ajustar peças devolvidas', {
          acao: 'ajustar_pecas',
          pecas: ajustes,
        })
        for (const r of ajustes) db.prepare('UPDATE avisos_aprovacao SET entregue=1 WHERE versao=?').run(r.versao)
        onEvent({ tipo: 'despacho', acao: 'ajustar_pecas', count: ajustes.length })
      }

      // 2. Publicação direta por horário (sem gastar tokens esperando!)
      if (!changeStateFn || !listAllItems) return
      const allItems = listAllItems()
      if (isCloudEnabled()) {
        try {
          await syncCloudQueue({
            allItems,
            cfg,
            clock,
            changeStateFn,
            updateStation,
            onEvent,
            syncAgendarNuvem,
            syncBuscarNuvem,
            markCloudLocal,
          })
        } catch (err) {
          console.error('Falha ao sincronizar nuvem Supabase:', err.message)
        }
      }
      const currentItems = listAllItems()
      const publishCandidates = currentItems.filter((item) => {
        if (String(item.registroAgendamento || '').startsWith('Nuvem Supabase')) return false
        if (!isDueNow(item, clock)) return false
        if (item.estado === 'aprovado') return true
        if (cfg.modo_operacao === 'autopilot' && item.estado === 'pendente' && item.qaStatus === 'aprovado') return true
        return false
      })

      for (const item of publishCandidates) {
        if ((tentativasErro.get(item.versao) || 0) >= 3) continue
        const avisoRow = db.prepare('SELECT entregue, tentar FROM avisos_aprovacao WHERE versao=?').get(item.versao)
        if (avisoRow?.entregue === 1) continue

        const lease = db
          .prepare(
            `INSERT INTO avisos_aprovacao(versao, tentar) VALUES(?, unixepoch()+300)
             ON CONFLICT(versao) DO UPDATE SET tentar=excluded.tentar WHERE entregue=0 AND tentar<=unixepoch()`
          )
          .run(item.versao)
        if (!lease.changes) continue

        try {
          reloadEnv()
          if (item.estado === 'pendente') {
            changeStateFn('aprovado', item.dia, item.id, item.versao, '')
          }
          const reserva = changeStateFn('reservar', item.dia, item.id, item.versao, 'agora')
          updateStation('05-publicacao', {
            status: 'publicando',
            tarefa: `Publicando ${item.formato} agendado (${item.hora} CG)...`,
            diaAtual: item.dia,
            pecaAtual: item.id,
            progresso: 55,
          })

          const pub = await publicar(reserva, { dryRun: false })
          const receipt = pub.permalink || pub.publicacaoId
          changeStateFn('confirmar', item.dia, item.id, item.versao, receipt)
          db.prepare('UPDATE avisos_aprovacao SET entregue=1 WHERE versao=?').run(item.versao)
          tentativasErro.delete(item.versao)

          updateStation('05-publicacao', {
            status: 'ocioso',
            tarefa: `Publicado às ${item.hora}: ${receipt}`,
            diaAtual: item.dia,
            pecaAtual: item.id,
            progresso: 100,
          })
          onEvent({ tipo: 'lote', acao: 'publicado', dia: item.dia, id: item.id, permalink: pub.permalink || '' })
        } catch (err) {
          const fails = (tentativasErro.get(item.versao) || 0) + 1
          tentativasErro.set(item.versao, fails)
          const safeRetry = err?.safeToRetry === true
          if (safeRetry && fails < 3) {
            const retryDelay = Number.isFinite(Number(opts.retryBackoffSec)) ? Number(opts.retryBackoffSec) : fails === 1 ? 30 : 90
            try {
              changeStateFn(
                'reabrir',
                item.dia,
                item.id,
                item.versao,
                `Falha de rede antes da Meta (tentativa ${fails}/3): ${err.message}`.slice(0, 1900)
              )
            } catch {}
            try {
              db.prepare('UPDATE avisos_aprovacao SET entregue=0, tentar=unixepoch()+? WHERE versao=?').run(retryDelay, item.versao)
            } catch {}
            updateStation('05-publicacao', {
              status: 'erro',
              tarefa: `Tentativa ${fails}/3 falhou antes da Meta; nova tentativa automática em ${retryDelay}s: ${err.message}`.slice(0, 260),
              diaAtual: item.dia,
              pecaAtual: item.id,
              progresso: 25,
              logNivel: 'erro',
            })
            onEvent({ tipo: 'lote', acao: 'retentativa-publicacao', dia: item.dia, id: item.id, erro: err.message })
          } else {
            try {
              changeStateFn('incerto', item.dia, item.id, item.versao, `Falha na publicação automática (${item.hora}): ${err.message}`.slice(0, 1900))
            } catch {}
            updateStation('05-publicacao', {
              status: 'erro',
              tarefa: `Erro ao publicar ${item.id}: ${err.message}`.slice(0, 260),
              diaAtual: item.dia,
              pecaAtual: item.id,
              progresso: 0,
              logNivel: 'erro',
            })
            onEvent({ tipo: 'lote', acao: 'erro-publicacao', dia: item.dia, id: item.id, erro: err.message })
          }
        }
      }

      // 3. Avanço sequencial da fila semanal
      if (avancarFilaSemanal) {
        let filaSemanal = getWeeklyQueue(db)
        if (filaSemanal.ativa) {
          let changed = false
          for (const entry of filaSemanal.dias) {
            if (entry.status === 'pendente' || entry.status === 'em_andamento') {
              if (listItemsForDay(entry.dia).length >= 2) {
                completeWeeklyDay(db, entry.dia, 'concluido')
                changed = true
              }
            }
          }
          if (changed) {
            onEvent({ tipo: 'fila-semanal' })
            filaSemanal = getWeeklyQueue(db)
          }

          if (!getProductionLock(db)) {
            let staleClosed = false
            for (const entry of filaSemanal.dias) {
              if (entry.status === 'em_andamento') {
                completeWeeklyDay(db, entry.dia, 'erro', 'Produção encerrada sem concluir 2 peças.')
                staleClosed = true
              }
            }
            if (staleClosed) {
              onEvent({ tipo: 'fila-semanal' })
            }

            if (process.env.FABRICA_DISABLE_DISPATCH !== '1' || typeof opts.enviar === 'function') {
              const next = claimNextWeeklyDay(db)
              if (next) {
                const lockRes = acquireProductionLock(db, { dia: next.dia, origem: 'fila-semanal', ttlSec: 900 })
                if (lockRes.ok) {
                  updateStation('01-pauta', {
                    status: 'trabalhando',
                    tarefa: `Fila semanal: iniciando lote (${next.dia})`,
                    diaAtual: next.dia,
                    progresso: 10,
                  })
                  try {
                    await enviar('produzir-lote', `Vinhedo · produzir-lote (${next.dia})`, {
                      acao: 'produzir-lote',
                      estacao: '01-pauta',
                      dia: next.dia,
                      modo: cfg.modo_operacao,
                      origem: 'fila-semanal',
                    })
                  } catch (err) {
                    releaseProductionLock(db)
                    completeWeeklyDay(db, next.dia, 'erro', err.message)
                  }
                  onEvent({ tipo: 'fila-semanal' })
                }
              }
            }
          }
        }
      }
    } catch (err) {
      console.error('Falha no agendador/despacho:', err.message)
    }
  }

  function verificar() {
    if (activeRun) return activeRun
    activeRun = runVerificar().finally(() => {
      activeRun = null
    })
    return activeRun
  }

  verificar()
  const timer = setInterval(verificar, intervalMs)
  timer.unref()
  return { timer, verificar }
}

function resolveAutomationProjectId(sidecarId = 'vinhedo-fabrica-diaria') {
  const fromEnv = String(process.env.FABRICA_AUTOMATION_PROJECT_ID || '').trim()
  if (fromEnv) return fromEnv
  try {
    const cfgPath = path.join(os.homedir(), '.gemini', 'config', 'config.json')
    if (!fs.existsSync(cfgPath)) return ''
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
    return String(cfg?.sidecars?.[sidecarId]?.projectId || '').trim()
  } catch {
    return ''
  }
}

async function archiveOldAutomationChats(opts = {}) {
  const lsAddress = String(opts.lsAddress || process.env.ANTIGRAVITY_LS_ADDRESS || '').trim()
  const csrf = String(opts.csrf || process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim()
  const projectId = String(opts.projectId || resolveAutomationProjectId(opts.sidecarId || 'vinhedo-fabrica-diaria') || '').trim()

  if (!lsAddress || !csrf || !projectId) {
    return { ok: false, skipped: true, arquivadas: [] }
  }

  const callConv = async (method, body) => {
    const res = await fetch(`http://${lsAddress}/product.v1.ConversationService/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': csrf,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs || 25000),
    })
    if (!res.ok) {
      throw new Error(`ConversationService/${method} HTTP ${res.status}`)
    }
    return res.json()
  }

  const listed = await callConv('ListConversations', {
    projectId,
    pageSize: 50,
    includeArchived: false,
  })
  const rawList = Array.isArray(listed?.conversations) ? listed.conversations : []
  const tsOf = (c) => Date.parse(c?.state?.updateTime || c?.metadata?.createTime || '') || 0
  const list = [...rawList].sort((a, b) => tsOf(b) - tsOf(a))
  if (list.length <= 1) {
    return { ok: true, projectId, mantida: list[0]?.id || null, arquivadas: [] }
  }

  const preferredKeep = String(opts.keepConversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim()
  const keepId = list.some((c) => c.id === preferredKeep) ? preferredKeep : list[0].id
  const arquivadas = []

  for (const c of list) {
    if (!c?.id || c.id === keepId) continue
    if (c.state?.runState === 'RUN_STATE_RUNNING') continue
    await callConv('UpdateConversation', {
      conversationId: c.id,
      annotations: { archived: true },
    })
    arquivadas.push(c.id)
  }

  return { ok: true, projectId, mantida: keepId, arquivadas }
}

module.exports = {
  acompanhar,
  archiveOldAutomationChats,
  dispararAntigravity,
  enviarRespostaAoAgente,
  getNextScheduledSummary,
  gravarTarefa,
  isDueNow,
  isFutureScheduled,
  resolveAgentApi,
  resolveAutomationProjectId,
}
