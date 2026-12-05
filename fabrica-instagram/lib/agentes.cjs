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

function getStationsState(db) {
  const rows = db.prepare('SELECT * FROM atividade_agentes').all()
  const byId = new Map(rows.map((r) => [r.estacao, r]))
  return STATIONS.map((meta) => {
    const live = byId.get(meta.id) || {
      estacao: meta.id,
      status: meta.ativo ? 'ocioso' : 'standby',
      tarefa: meta.descricao,
      pecaAtual: null,
      diaAtual: null,
      progresso: 0,
      atualizadoEm: null,
    }
    return { ...meta, ...live }
  })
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
  assertStationId,
  bus,
  getRecentLogs,
  getStationsState,
  readAgentDocs,
  updateStationActivity,
  writeAgentDoc,
}
