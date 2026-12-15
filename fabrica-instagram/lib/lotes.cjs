const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

const TIME_ZONE = 'America/Campo_Grande'
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const CLOCK_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const DECISIONS = new Set(['aprovado', 'ajuste', 'descartado'])
const IMMUTABLE = new Set(['reservado', 'agendada', 'incerto', 'publicado'])

const LEGACY_FORMATS = {
  A: ['Feed', 'A-feed.jpg', 'image/jpeg'],
  B: ['Reel', 'B-reel.mp4', 'video/mp4'],
  C: ['Story', 'C-story.jpg', 'image/jpeg'],
}

const FORMAT_TEMPLATES = {
  Carrossel: ['Carrossel', '-slide-01.jpg', 'image/jpeg'],
  Feed: ['Feed', '-feed.jpg', 'image/jpeg'],
  Story: ['Story', '-story.jpg', 'image/jpeg'],
  Reel: ['Reel', '-reel.mp4', 'video/mp4'],
}

const LABELS = {
  pendente: 'Aguardando aprovação',
  aprovado: 'Aprovada',
  ajuste: 'Ajuste solicitado',
  descartado: 'Descartada',
  reservado: 'Envio reservado',
  agendada: 'Agendada na Meta',
  incerto: 'Conferir na Meta',
  publicado: 'Publicada',
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function insist(test, message) {
  if (!test) throw new Error(message)
}

function mimeFromName(fileName) {
  const lower = String(fileName || '').toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.mp4')) return 'video/mp4'
  return 'application/octet-stream'
}

function safeFile(dir, name) {
  if (!name || typeof name !== 'string' || name.includes('..') || name.includes('/') || name.includes('\\')) {
    return null
  }
  const file = path.join(dir, name)
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  insist(stat.isFile() && !stat.isSymbolicLink(), 'Arquivo de lote inválido.')
  return fs.readFileSync(file)
}

function instagramLink(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('https://')) return ''
  let url
  try { url = new URL(raw) } catch { return '' }
  if (!['www.instagram.com', 'instagram.com'].includes(url.hostname) || url.username || url.password || url.port) return ''
  const post = /^\/(?:[a-zA-Z0-9._]+\/)?(p|reel)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname)
  if (post) return 'https://www.instagram.com/' + post[1] + '/' + post[2] + '/'
  if (/^\/stories\/[a-zA-Z0-9._]+\/\d+\/?$/.test(url.pathname)) return 'https://www.instagram.com' + url.pathname.replace(/\/?$/, '/')
  return ''
}

function localDateTime() {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date())
  const part = (key) => parts.find((p) => p.type === key).value
  return [part('year') + '-' + part('month') + '-' + part('day'), part('hour') + ':' + part('minute')]
}

function expired(item, clock = localDateTime()) {
  const [today, now] = clock
  return item.dia < today || (item.dia === today && CLOCK_PATTERN.test(item.hora) && item.hora < now)
}

function days(lotsDir) {
  if (!fs.existsSync(lotsDir)) return []
  insist(!fs.lstatSync(lotsDir).isSymbolicLink(), 'Pasta de lotes inválida.')
  return fs
    .readdirSync(lotsDir, { withFileTypes: true })
    .filter((x) => x.isDirectory() && DATE_PATTERN.test(x.name))
    .map((x) => x.name)
    .sort()
    .reverse()
}

function tracking(db, row) {
  if (!row?.versao) return {}
  const saved =
    db
      .prepare(
        'SELECT agendadoEm,agendadoPara,registroAgendamento,confirmadoEm,publicacaoId,permalink,qaStatus,qaNotas,qaAtualizadoEm FROM acompanhamento WHERE dia=? AND id=? AND versao=?'
      )
      .get(row.dia, row.id, row.versao) || {}
  if (!saved.registroAgendamento && ['agendada', 'incerto'].includes(row.estado) && row.comprovante) {
    saved.registroAgendamento = row.comprovante
  }
  if (row.estado === 'publicado') {
    if (!saved.publicacaoId && /^\d{5,}$/.test(row.comprovante)) saved.publicacaoId = row.comprovante
    if (!saved.permalink) saved.permalink = instagramLink(row.comprovante)
  }
  return saved
}

function detectSlides(dir, id, details) {
  if (Array.isArray(details.slides) && details.slides.length) {
    return details.slides.map((nome) => ({ nome, tipo: mimeFromName(nome) }))
  }
  const rx = new RegExp(`^${id}-slide-(\\d+)\\.(jpe?g|png)$`, 'i')
  const matched = fs
    .readdirSync(dir)
    .map((nome) => {
      const m = rx.exec(nome)
      return m ? { nome, order: Number(m[1]), tipo: mimeFromName(nome) } : null
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order)
  return matched.map(({ nome, tipo }) => ({ nome, tipo }))
}

function resolveMediaSpec(dir, id, details) {
  const requestedFormat = details.formato ? String(details.formato).trim() : ''
  let formato = requestedFormat || (LEGACY_FORMATS[id] ? LEGACY_FORMATS[id][0] : '')

  if (!formato) {
    const slides = detectSlides(dir, id, details)
    if (slides.length >= 2) formato = 'Carrossel'
    else if (safeFile(dir, `${id}-feed.jpg`)) formato = 'Feed'
    else if (safeFile(dir, `${id}-story.jpg`)) formato = 'Story'
    else if (safeFile(dir, `${id}-reel.mp4`)) formato = 'Reel'
  }
  if (!formato || !FORMAT_TEMPLATES[formato]) return null

  if (formato === 'Carrossel') {
    const slides = detectSlides(dir, id, details)
    if (slides.length < 2) return null
    const loaded = []
    for (const s of slides) {
      const bytes = safeFile(dir, s.nome)
      if (!bytes?.length) return null
      loaded.push({ nome: s.nome, tipo: s.tipo, bytes })
    }
    return { formato: 'Carrossel', slides: loaded, arquivo: loaded[0].nome, tipo: loaded[0].tipo }
  }

  const candidateName = details.arquivo || `${id}${FORMAT_TEMPLATES[formato][1]}`
  const bytes = safeFile(dir, candidateName)
  if (!bytes?.length) return null
  return {
    formato,
    slides: [{ nome: candidateName, tipo: mimeFromName(candidateName), bytes }],
    arquivo: candidateName,
    tipo: mimeFromName(candidateName),
  }
}

function getItem(db, lotsDir, dia, id, withBytes = false) {
  insist(DATE_PATTERN.test(dia) && /^[A-Z]$/.test(id) && days(lotsDir).includes(dia), 'Peça desconhecida.')
  const dir = path.join(lotsDir, dia)
  const meta = JSON.parse(safeFile(dir, 'lote.json')?.toString('utf8').replace(/^\uFEFF/, '') || '{}')
  const details = meta.pecas?.[id] || {}
  const media = resolveMediaSpec(dir, id, details)
  const copy = safeFile(dir, `${id}-legenda.txt`)
  if (!media || !copy?.length) return null

  const conta = String(meta.conta || '@vinhedovirtual').trim()
  const hora = String(details.hora || '').trim()
  const titulo = String(details.titulo || media.formato)
  const vinho = String(details.vinho || meta.vinho || '').trim()
  const objetivo = String(details.objetivo || '').trim()
  const cenario = String(details.cenario || '').trim()
  const legenda = copy.toString('utf8').replace(/^\uFEFF/, '').trim()
  const slideHashes = media.slides.map((s) => `${s.nome}:${sha256(s.bytes)}`)
  const versao = sha256(JSON.stringify([dia, id, media.formato, titulo, conta, hora, TIME_ZONE, slideHashes, sha256(copy)]))

  const row = db.prepare('SELECT * FROM fila WHERE dia=? AND id=?').get(dia, id)
  const mudou = Boolean(row && row.versao !== versao)
  const active = row && (!mudou || row.estado === 'descartado' || IMMUTABLE.has(row.estado)) ? row : {}
  const track = tracking(db, {
    dia,
    id,
    versao: active.versao || versao,
    estado: active.estado || 'pendente',
    comprovante: active.comprovante || '',
  })

  const qaStatus = track.qaStatus || details.qa?.status || 'pendente'
  const qaNotas = track.qaNotas || details.qa?.resumo || ''

  return {
    dia,
    id,
    formato: media.formato,
    arquivo: media.arquivo,
    tipo: media.tipo,
    slides: media.slides.map((s, idx) => ({ index: idx, nome: s.nome, tipo: s.tipo })),
    totalSlides: media.slides.length,
    titulo,
    vinho,
    objetivo,
    cenario,
    conta,
    hora,
    legenda,
    versao,
    versaoEnvio: IMMUTABLE.has(active.estado) ? active.versao : undefined,
    estado: active.estado || 'pendente',
    motivo: active.motivo || '',
    comprovante: active.comprovante || '',
    mudou,
    ...track,
    qaStatus,
    qaNotas,
    ...(withBytes ? { bytes: media.slides[0].bytes, slidesBytes: media.slides } : {}),
  }
}

function listItems(db, lotsDir, dia) {
  const allDays = days(lotsDir)
  return (dia ? [dia] : allDays).flatMap((day) => {
    insist(allDays.includes(day), 'Lote desconhecido.')
    return fs
      .readdirSync(path.join(lotsDir, day))
      .filter((nome) => /^[A-Z]-legenda\.txt$/.test(nome))
      .sort()
      .map((nome) => getItem(db, lotsDir, day, nome[0]))
      .filter(Boolean)
  })
}

function recordQa(db, lotsDir, dia, id, version, qaStatus, qaNotas = '') {
  insist(['aprovado', 'reprovado', 'pendente'].includes(qaStatus), 'Status de QA inválido.')
  const item = getItem(db, lotsDir, dia, id)
  insist(item, 'Peça não encontrada para registrar QA.')
  insist(item.versao === version, 'Versão divergente ao registrar QA.')
  const now = new Date().toISOString()
  const existing = db.prepare('SELECT * FROM acompanhamento WHERE dia=? AND id=? AND versao=?').get(dia, id, version) || {}
  db.prepare(`
    INSERT OR REPLACE INTO acompanhamento
    (dia, id, versao, agendadoEm, agendadoPara, registroAgendamento, confirmadoEm, publicacaoId, permalink, qaStatus, qaNotas, qaAtualizadoEm)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    dia,
    id,
    version,
    existing.agendadoEm || null,
    existing.agendadoPara || null,
    existing.registroAgendamento || null,
    existing.confirmadoEm || null,
    existing.publicacaoId || null,
    existing.permalink || null,
    qaStatus,
    String(qaNotas || '').trim().slice(0, 2000),
    now
  )
  return { dia, id, versao: version, qaStatus, qaNotas: String(qaNotas || '').trim(), qaAtualizadoEm: now }
}

function changeState(db, lotsDir, enviosDir, action, dia, id, version, value = '') {
  db.exec('BEGIN IMMEDIATE')
  try {
    const receipt = action === 'confirmar'
    const reporting = receipt || action === 'incerto' || action === 'agendada'
    const item = reporting
      ? db.prepare('SELECT * FROM fila WHERE dia=? AND id=?').get(dia, id)
      : getItem(db, lotsDir, dia, id, action === 'reservar')
    insist(item, 'Reserva, mídia ou legenda indisponível.')
    const previous = item.estado
    insist(version === item.versao, 'A versão mudou. Confira a prévia atual.')

    let reason = ''
    let proof = ''
    let state = action
    let snapshot = ''
    let snapshots = []
    const record = reporting ? tracking(db, item) : tracking(db, { dia, id, versao: version, estado: previous })

    if (DECISIONS.has(action)) {
      const discardingUncertain = action === 'descartado' && previous === 'incerto'
      insist(previous !== 'descartado', 'Esta peça foi descartada.')
      if (!discardingUncertain) {
        insist(!IMMUTABLE.has(previous), 'Esta peça já tem um envio reservado ou registrado.')
        insist(!expired(item), 'O horário desta peça já passou. Consulte o histórico ou prepare um novo horário para aprovação.')
      }
      reason = String(value || '').trim()
      insist(reason.length <= 2000 && (action !== 'ajuste' || reason.length), 'Descreva o ajuste em até 2.000 caracteres.')
      if (action === 'aprovado') insist(item.conta && CLOCK_PATTERN.test(item.hora), 'Defina conta e horário antes da aprovação.')
    } else if (action === 'reservar') {
      const [today, now] = localDateTime()
      insist(previous === 'aprovado' || (previous === 'incerto' && value === 'agora'), 'Somente uma peça aprovada pode ser reservada.')
      const future = item.dia > today || (item.dia === today && item.hora > now)
      insist(!value || value === 'agendar' || value === 'agora', 'Modo de reserva inválido.')
      if (value !== 'agora') {
        insist(
          CLOCK_PATTERN.test(item.hora) && (value === 'agendar' ? future : item.dia === today && now >= item.hora),
          'A data ou o horário da peça não permite essa modalidade de envio.'
        )
      }
      const dir = path.join(enviosDir, version)
      fs.mkdirSync(dir, { recursive: true })
      for (const s of item.slidesBytes) {
        const dest = path.join(dir, s.nome)
        fs.writeFileSync(dest, s.bytes)
        snapshots.push(dest)
      }
      snapshot = snapshots[0]
      fs.writeFileSync(path.join(dir, 'legenda.txt'), item.legenda)
      fs.writeFileSync(
        path.join(dir, 'manifest.json'),
        JSON.stringify(
          {
            dia,
            id,
            versao: version,
            formato: item.formato,
            conta: item.conta,
            hora: item.hora,
            titulo: item.titulo,
            slides: item.slidesBytes.map((s) => s.nome),
          },
          null,
          2
        )
      )
      state = 'reservado'
      record.agendadoPara = item.dia + ' ' + item.hora
    } else if (action === 'reabrir') {
      insist(previous === 'reservado', 'Somente um envio reservado pode ser reaberto para retentativa.')
      state = 'aprovado'
      reason = String(value || '').trim().slice(0, 2000)
      proof = ''
    } else if (reporting) {
      insist(['reservado', 'incerto', 'agendada'].includes(previous) || (previous === 'publicado' && receipt), 'Não há envio em aberto para reconciliar.')
      if (action === 'agendada') {
        proof = String(value || '').trim()
        insist(proof.length >= 6 && proof.length <= 2000, 'Informe a referência visível no Planejador/Graph API.')
        insist(previous !== 'agendada' || proof === record.registroAgendamento, 'Já existe outro comprovante de agendamento.')
        if (!record.registroAgendamento) record.agendadoEm = new Date().toISOString()
        record.registroAgendamento = proof
      } else if (receipt) {
        const link = instagramLink(value)
        const mediaId = /^\d{5,}$/.test(String(value || '').trim()) ? String(value).trim() : ''
        insist(mediaId || link, 'Informe ID da mídia ou permalink do Instagram.')
        if (link) {
          insist(!record.permalink || record.permalink === link, 'Já existe outro permalink para esta publicação.')
          record.permalink = link
        }
        if (mediaId) {
          insist(!record.publicacaoId || record.publicacaoId === mediaId, 'Já existe outro ID para esta publicação.')
          record.publicacaoId = mediaId
        }
        if (previous !== 'publicado') record.confirmadoEm = new Date().toISOString()
        state = 'publicado'
        proof = record.permalink || record.publicacaoId
      } else {
        proof = item.comprovante
        reason = String(value || '').trim()
        insist(reason.length && reason.length <= 2000, 'Registre o motivo da incerteza.')
      }
    } else {
      throw new Error('Ação desconhecida.')
    }

    if (reporting || snapshot) {
      db.prepare(`
        INSERT OR REPLACE INTO acompanhamento
        (dia,id,versao,agendadoEm,agendadoPara,registroAgendamento,confirmadoEm,publicacaoId,permalink,qaStatus,qaNotas,qaAtualizadoEm)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        dia,
        id,
        version,
        record.agendadoEm || null,
        record.agendadoPara || null,
        record.registroAgendamento || null,
        record.confirmadoEm || null,
        record.publicacaoId || null,
        record.permalink || null,
        record.qaStatus || null,
        record.qaNotas || null,
        record.qaAtualizadoEm || null
      )
    }

    db.prepare('INSERT OR REPLACE INTO fila(dia,id,versao,estado,motivo,comprovante) VALUES(?,?,?,?,?,?)').run(
      dia,
      id,
      version,
      state,
      reason,
      proof
    )
    db.exec('COMMIT')

    return {
      dia,
      id,
      versao: version,
      estado: state,
      comprovante: proof,
      ...record,
      ...(snapshot
        ? {
            midia: snapshot,
            midias: snapshots,
            legenda: item.legenda,
            conta: item.conta,
            formato: item.formato,
            hora: item.hora,
            fuso: TIME_ZONE,
          }
        : {}),
    }
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/**
 * Atualiza horário e/ou legenda da peça localmente preservando QA já aprovado
 * e migrando o estado ativo em `fila` e `acompanhamento` para a nova versão SHA-256.
 */
function updatePieceFields(db, lotsDir, dia, id, expectedVersao, { hora, legenda } = {}) {
  insist(DATE_PATTERN.test(dia) && /^[A-Z]$/.test(id) && days(lotsDir).includes(dia), 'Peça desconhecida.')
  const before = getItem(db, lotsDir, dia, id)
  insist(before && before.versao === expectedVersao, 'Peça ou versão inválida para edição.')
  insist(['pendente', 'aprovado', 'ajuste'].includes(before.estado), 'Peça neste estado não pode ser editada diretamente.')

  const nextHora = hora !== undefined ? String(hora || '').trim() : before.hora
  if (hora !== undefined) {
    insist(CLOCK_PATTERN.test(nextHora), 'Horário inválido. Informe no formato HH:MM.')
    insist(!expired({ dia, hora: nextHora }), 'Esse horário já passou. Escolha um horário futuro no dia.')
  }

  const nextLegenda = legenda !== undefined ? String(legenda || '').replace(/\r\n/g, '\n').trim() : before.legenda
  if (legenda !== undefined) {
    insist(nextLegenda.length >= 1 && nextLegenda.length <= 2200, 'A legenda deve ter entre 1 e 2.200 caracteres.')
  }

  if (nextHora === before.hora && nextLegenda === before.legenda) {
    return { changed: false, item: before, oldVersao: before.versao }
  }

  const dir = path.join(lotsDir, dia)
  if (nextHora !== before.hora) {
    const lotePath = path.join(dir, 'lote.json')
    const meta = JSON.parse(fs.readFileSync(lotePath, 'utf8').replace(/^\uFEFF/, ''))
    meta.pecas = meta.pecas || {}
    meta.pecas[id] = meta.pecas[id] || {}
    meta.pecas[id].hora = nextHora
    fs.writeFileSync(lotePath, JSON.stringify(meta, null, 2) + '\n', 'utf8')
  }
  if (nextLegenda !== before.legenda) {
    fs.writeFileSync(path.join(dir, `${id}-legenda.txt`), nextLegenda + '\n', 'utf8')
  }

  const after = getItem(db, lotsDir, dia, id)
  insist(after, 'Falha ao recarregar peça após edição.')

  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('UPDATE fila SET versao=? WHERE dia=? AND id=? AND versao=?').run(after.versao, dia, id, before.versao)

    const prevTrack = db.prepare('SELECT * FROM acompanhamento WHERE dia=? AND id=? AND versao=?').get(dia, id, before.versao)
    if (prevTrack) {
      const isCloud = String(prevTrack.registroAgendamento || '').startsWith('Nuvem Supabase')
      const nextAgPara = isCloud ? nextHora : prevTrack.agendadoPara
      const nextReg = isCloud ? `Nuvem Supabase · ${nextHora} CG` : prevTrack.registroAgendamento
      db.prepare(`
        INSERT OR REPLACE INTO acompanhamento
        (dia,id,versao,agendadoEm,agendadoPara,registroAgendamento,confirmadoEm,publicacaoId,permalink,qaStatus,qaNotas,qaAtualizadoEm)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        dia,
        id,
        after.versao,
        prevTrack.agendadoEm || null,
        nextAgPara || null,
        nextReg || null,
        prevTrack.confirmadoEm || null,
        prevTrack.publicacaoId || null,
        prevTrack.permalink || null,
        prevTrack.qaStatus || null,
        prevTrack.qaNotas || null,
        prevTrack.qaAtualizadoEm || null
      )
    }

    db.prepare('DELETE FROM avisos_aprovacao WHERE versao=?').run(before.versao)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }

  return { changed: true, item: getItem(db, lotsDir, dia, id), oldVersao: before.versao }
}

module.exports = {
  CLOCK_PATTERN,
  DATE_PATTERN,
  DECISIONS,
  IMMUTABLE,
  LABELS,
  TIME_ZONE,
  changeState,
  days,
  expired,
  getItem,
  insist,
  instagramLink,
  listItems,
  localDateTime,
  recordQa,
  updatePieceFields,
}
