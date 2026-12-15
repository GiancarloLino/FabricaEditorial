const fs = require('node:fs')
const path = require('node:path')
const { EventEmitter } = require('node:events')

const bus = new EventEmitter()
bus.setMaxListeners(50)

const STATIONS = [
  {
    id: '01-pauta',
    numero: '01',
    nome: 'Pauta',
    titulo: 'Pauta & Estratégia',
    papel: 'Estrategista Editorial',
    ativo: true,
    bancada: { xPct: 10.5, yPct: 78, anim: 'typing', corCamisa: '#937059', corCabelo: '#4b3026', corPele: '#ddaa7f' },
    descricao: 'Consulta estoque no Supabase, aplica a grade semanal e valida ficha e rótulo no Google.',
  },
  {
    id: '02-fotografia-carrossel',
    numero: '02',
    nome: 'Fotografia',
    titulo: 'Fotografia & Carrossel',
    papel: 'Diretor de Arte',
    ativo: true,
    bancada: { xPct: 30.5, yPct: 78, anim: 'camera', corCamisa: '#647966', corCabelo: '#4b3026', corPele: '#be845b' },
    descricao: 'Recria a garrafa no cenário natural e compõe Carrosséis 4:5, Feeds e Stories sem erros.',
  },
  {
    id: '03-video',
    numero: '03',
    nome: 'Vídeo',
    titulo: 'Vídeo · Fase 2',
    papel: 'Editor de Reels',
    ativo: false,
    bancada: { xPct: 50.0, yPct: 78, anim: 'standby', corCamisa: '#794552', corCabelo: '#272827', corPele: '#ddaa7f' },
    descricao: 'Setor em espera para a Fase 2 (produção de Reels 12–20s).',
  },
  {
    id: '04-revisao-qa',
    numero: '04',
    nome: 'Revisão',
    titulo: 'Revisão & QA Autônomo',
    papel: 'Editor-Chefe QA',
    ativo: true,
    bancada: { xPct: 69.5, yPct: 78, anim: 'inspect', corCamisa: '#d9b578', corCabelo: '#8c5e3c', corPele: '#ddaa7f' },
    descricao: 'Portão de qualidade: confere rótulo, ortografia, contraste, área segura e compliance 18+.',
  },
  {
    id: '05-publicacao',
    numero: '05',
    nome: 'Publicação',
    titulo: 'Publicação & Conferência',
    papel: 'Operador Meta Graph',
    ativo: true,
    bancada: { xPct: 89.5, yPct: 78, anim: 'dispatch', corCamisa: '#627785', corCabelo: '#2e2624', corPele: '#a97156' },
    descricao: 'Publica Feed, Carrossel e Story em segundo plano via Instagram Graph API e confirma permalink.',
  },
]

const VALID_IDS = new Set(STATIONS.map((s) => s.id))
const VALID_STATUSES = new Set(['ocioso', 'trabalhando', 'revisando', 'publicando', 'aguardando', 'standby', 'erro'])
const DOC_MAP = {
  prompt: 'PROMPT.md',
  skill: 'SKILL.md',
  aprendizados: 'APRENDIZADOS.md',
}

function assertStationId(id) {
  if (!VALID_IDS.has(id)) throw new Error('Estação desconhecida: ' + id)
  return id
}

function agentFilePath(rootDir, stationId, docType) {
  assertStationId(stationId)
  const fileName = DOC_MAP[docType]
  if (!fileName) throw new Error('Tipo de documento inválido.')
  const baseDir = path.resolve(rootDir, 'agentes')
  const target = path.resolve(baseDir, stationId, fileName)
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho inválido.')
  }
  return target
}

function readAgentDocs(rootDir, stationId) {
  assertStationId(stationId)
  const docs = {}
  for (const key of Object.keys(DOC_MAP)) {
    const file = agentFilePath(rootDir, stationId, key)
    docs[key] = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  }
  return docs
}

function writeAgentDoc(rootDir, stationId, docType, content) {
  const file = agentFilePath(rootDir, stationId, docType)
  const text = String(content ?? '')
  if (text.length > 60000) throw new Error('Documento excede o limite de 60.000 caracteres.')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, 'utf8')
  bus.emit('evento', { tipo: 'agente-doc', estacao: stationId, docType, atualizadoEm: new Date().toISOString() })
  return { estacao: stationId, docType, bytes: Buffer.byteLength(text, 'utf8') }
}

function updateStationActivity(db, stationId, opts = {}) {
  assertStationId(stationId)
  const status = opts.status || 'ocioso'
  if (!VALID_STATUSES.has(status)) throw new Error('Status inválido: ' + status)
  const tarefa = String(opts.tarefa || '').trim().slice(0, 280) || 'Sem descrição'
  const pecaAtual = opts.pecaAtual ? String(opts.pecaAtual).trim().slice(0, 12) : null
  const diaAtual = opts.diaAtual ? String(opts.diaAtual).trim().slice(0, 10) : null
  const progresso = Math.max(0, Math.min(100, Number.isFinite(Number(opts.progresso)) ? Math.round(Number(opts.progresso)) : 0))
  const now = new Date().toISOString()

  db.prepare(`
    INSERT OR REPLACE INTO atividade_agentes (estacao, status, tarefa, pecaAtual, diaAtual, progresso, atualizadoEm)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(stationId, status, tarefa, pecaAtual, diaAtual, progresso, now)

  if (status === 'ocioso' && progresso >= 100) {
    db.prepare(
      `UPDATE mensagens_agentes SET status = 'resolvida', respondidoEm = ?
       WHERE estacao = ? AND autor = 'agente' AND status = 'aberta'`
    ).run(now, stationId)
  } else if (status !== 'aguardando' && diaAtual) {
    db.prepare(
      `UPDATE mensagens_agentes SET status = 'resolvida', respondidoEm = ?
       WHERE estacao = ? AND autor = 'agente' AND status = 'aberta' AND dia IS NOT NULL AND dia < ?`
    ).run(now, stationId, diaAtual)
  }

  if (opts.log !== false) {
    const nivel = opts.logNivel || (status === 'erro' ? 'erro' : 'info')
    const msg = String(opts.logMensagem || tarefa).slice(0, 1000)
    db.prepare(`
      INSERT INTO execucoes_log (estacao, nivel, mensagem, dia, pecaId, criadoEm)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(stationId, nivel, msg, diaAtual, pecaAtual, now)
  }

  const state = { estacao: stationId, status, tarefa, pecaAtual, diaAtual, progresso, atualizadoEm: now }
  bus.emit('evento', { tipo: 'estacao', ...state })
  return state
}

function getOpenQuestionMap(db) {
  const rows = db
    .prepare(
      `SELECT estacao, id, mensagem, dia, pecaId, conversationId, criadoEm
       FROM mensagens_agentes
       WHERE autor = 'agente' AND status = 'aberta'
       ORDER BY id DESC`
    )
    .all()
  const byStation = new Map()
  for (const r of rows) {
    if (!byStation.has(r.estacao)) {
      byStation.set(r.estacao, { count: 0, latest: r })
    }
    byStation.get(r.estacao).count += 1
  }
  return byStation
}

function getStationsState(db) {
  const rows = db.prepare('SELECT * FROM atividade_agentes').all()
  const byId = new Map(rows.map((r) => [r.estacao, r]))
  const qMap = getOpenQuestionMap(db)
  const videoRow = db.prepare("SELECT valor FROM config_fabrica WHERE chave='video_fase2'").get()
  const videoAtivo = videoRow?.valor === 'true'

  return STATIONS.map((meta) => {
    const isVideo = meta.id === '03-video'
    const ativo = isVideo ? videoAtivo : meta.ativo
    const live = byId.get(meta.id) || {
      estacao: meta.id,
      status: ativo ? 'ocioso' : 'standby',
      tarefa: meta.descricao,
      pecaAtual: null,
      diaAtual: null,
      progresso: 0,
      atualizadoEm: null,
    }
    let resolvedStatus = live.status
    if (isVideo) {
      if (!videoAtivo) resolvedStatus = 'standby'
      else if (live.status === 'standby') resolvedStatus = 'ocioso'
    }
    const qInfo = qMap.get(meta.id)
    return {
      ...meta,
      ...live,
      ativo,
      status: resolvedStatus,
      perguntasAbertas: qInfo ? qInfo.count : 0,
      perguntaAtual: qInfo ? qInfo.latest.mensagem : '',
    }
  })
}

function addAgentQuestion(db, stationId, opts = {}) {
  assertStationId(stationId)
  const mensagem = String(opts.mensagem || '').trim().slice(0, 2000)
  if (!mensagem) throw new Error('Informe o texto da pergunta.')
  const dia = opts.dia ? String(opts.dia).trim().slice(0, 10) : null
  const pecaId = opts.pecaId ? String(opts.pecaId).trim().slice(0, 12) : null
  const conversationId = opts.conversationId ? String(opts.conversationId).trim().slice(0, 120) : null
  const now = new Date().toISOString()

  const info = db
    .prepare(
      `INSERT INTO mensagens_agentes (estacao, autor, mensagem, status, dia, pecaId, conversationId, criadoEm)
       VALUES (?, 'agente', ?, 'aberta', ?, ?, ?, ?)`
    )
    .run(stationId, mensagem, dia, pecaId, conversationId, now)

  updateStationActivity(db, stationId, {
    status: 'aguardando',
    tarefa: `Pergunta: ${mensagem.slice(0, 220)}`,
    diaAtual: dia,
    pecaAtual: pecaId,
    progresso: opts.progresso ?? 50,
    logNivel: 'aviso',
    logMensagem: `Pergunta ao proprietário: ${mensagem}`,
  })

  const created = {
    id: Number(info.lastInsertRowid),
    estacao: stationId,
    autor: 'agente',
    mensagem,
    status: 'aberta',
    dia,
    pecaId,
    conversationId,
    criadoEm: now,
  }
  bus.emit('evento', { tipo: 'pergunta', ...created })
  return created
}

function answerAgentQuestion(db, stationId, opts = {}) {
  assertStationId(stationId)
  const mensagem = String(opts.mensagem || '').trim().slice(0, 2000)
  if (!mensagem) throw new Error('Digite uma resposta para enviar ao agente.')
  const now = new Date().toISOString()

  const openQuestions = db
    .prepare(
      `SELECT id, dia, pecaId, conversationId FROM mensagens_agentes
       WHERE estacao = ? AND autor = 'agente' AND status = 'aberta'
       ORDER BY id DESC`
    )
    .all(stationId)

  const targetQ = opts.questionId
    ? openQuestions.find((q) => Number(q.id) === Number(opts.questionId)) || openQuestions[0]
    : openQuestions[0]

  const info = db
    .prepare(
      `INSERT INTO mensagens_agentes (estacao, autor, mensagem, status, dia, pecaId, conversationId, respostaId, criadoEm, respondidoEm)
       VALUES (?, 'usuario', ?, 'respondida', ?, ?, ?, ?, ?, ?)`
    )
    .run(
      stationId,
      mensagem,
      opts.dia || targetQ?.dia || null,
      opts.pecaId || targetQ?.pecaId || null,
      targetQ?.conversationId || null,
      targetQ?.id || null,
      now,
      now
    )

  if (openQuestions.length) {
    db.prepare(
      `UPDATE mensagens_agentes SET status = 'respondida', respondidoEm = ?
       WHERE estacao = ? AND autor = 'agente' AND status = 'aberta'`
    ).run(now, stationId)
  }

  updateStationActivity(db, stationId, {
    status: 'trabalhando',
    tarefa: `Resposta recebida: retomando trabalho...`,
    diaAtual: opts.dia || targetQ?.dia || null,
    pecaAtual: opts.pecaId || targetQ?.pecaId || null,
    progresso: 60,
    logMensagem: `Resposta do proprietário: ${mensagem}`,
  })

  const payload = {
    id: Number(info.lastInsertRowid),
    estacao: stationId,
    autor: 'usuario',
    mensagem,
    dia: opts.dia || targetQ?.dia || null,
    pecaId: opts.pecaId || targetQ?.pecaId || null,
    conversationId: targetQ?.conversationId || null,
    criadoEm: now,
  }
  bus.emit('evento', { tipo: 'resposta', ...payload })
  return payload
}

function resolveStationQuestions(db, stationId, opts = {}) {
  assertStationId(stationId)
  const now = new Date().toISOString()
  const info = db
    .prepare(
      `UPDATE mensagens_agentes SET status = 'resolvida', respondidoEm = ?
       WHERE estacao = ? AND autor = 'agente' AND status = 'aberta'`
    )
    .run(now, stationId)
  const resolvidas = Number(info.changes) || 0

  const current = db.prepare('SELECT status, diaAtual, pecaAtual FROM atividade_agentes WHERE estacao = ?').get(stationId)
  if (current && current.status === 'aguardando') {
    updateStationActivity(db, stationId, {
      status: 'ocioso',
      tarefa: String(opts.motivo || '').trim() || 'Pergunta marcada como resolvida',
      diaAtual: current.diaAtual || null,
      pecaAtual: current.pecaAtual || null,
      progresso: 100,
      logMensagem: String(opts.motivo || '').trim() || 'Pergunta pendente encerrada no estúdio',
    })
  }

  bus.emit('evento', { tipo: 'resposta', estacao: stationId, resolvidas })
  return { estacao: stationId, resolvidas }
}

function getStationMessages(db, stationId, limit = 50) {
  assertStationId(stationId)
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50))
  return db
    .prepare(
      `SELECT id, estacao, autor, mensagem, status, dia, pecaId, conversationId, respostaId, criadoEm, respondidoEm
       FROM mensagens_agentes
       WHERE estacao = ?
       ORDER BY id ASC
       LIMIT ?`
    )
    .all(stationId, safeLimit)
}

function getRecentLogs(db, stationId = null, limit = 40) {
  const safeLimit = Math.max(1, Math.min(150, Number(limit) || 40))
  if (stationId) {
    assertStationId(stationId)
    return db
      .prepare('SELECT id, estacao, nivel, mensagem, dia, pecaId, criadoEm FROM execucoes_log WHERE estacao=? ORDER BY id DESC LIMIT ?')
      .all(stationId, safeLimit)
  }
  return db
    .prepare('SELECT id, estacao, nivel, mensagem, dia, pecaId, criadoEm FROM execucoes_log ORDER BY id DESC LIMIT ?')
    .all(safeLimit)
}

module.exports = {
  STATIONS,
  VALID_IDS,
  VALID_STATUSES,
  addAgentQuestion,
  answerAgentQuestion,
  assertStationId,
  bus,
  getOpenQuestionMap,
  getRecentLogs,
  getStationMessages,
  getStationsState,
  readAgentDocs,
  resolveStationQuestions,
  updateStationActivity,
  writeAgentDoc,
}
