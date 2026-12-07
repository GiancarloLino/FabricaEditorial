const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const DEFAULT_STATIONS = [
  { estacao: '01-pauta', status: 'ocioso', tarefa: 'Aguardando pauta do dia', progresso: 0 },
  { estacao: '02-fotografia-carrossel', status: 'ocioso', tarefa: 'Estúdio e compositor prontos', progresso: 0 },
  { estacao: '03-video', status: 'standby', tarefa: 'Fase 2 · Aguardando liberação de vídeo', progresso: 0 },
  { estacao: '04-revisao-qa', status: 'ocioso', tarefa: 'Pronta para inspeção visual e ortográfica', progresso: 0 },
  { estacao: '05-publicacao', status: 'ocioso', tarefa: 'Pronta para agendar/publicar via Graph API', progresso: 0 },
]

const DEFAULT_CONFIG = {
  modo_operacao: 'homologacao',
  pausada: 'false',
  horario_producao: '20:00',
  conta: '@vinhedovirtual',
  fabrica_conversation_id: '',
}

function resolveDbPath(rootDir) {
  if (process.env.FABRICA_DB_PATH) return path.resolve(process.env.FABRICA_DB_PATH)
  return path.join(rootDir, 'data', 'fabrica.sqlite')
}

function openDb(rootDir) {
  const dbPath = resolveDbPath(rootDir)
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS fila (
      dia TEXT,
      id TEXT,
      versao TEXT NOT NULL,
      estado TEXT NOT NULL,
      motivo TEXT NOT NULL,
      comprovante TEXT NOT NULL,
      PRIMARY KEY (dia, id)
    );
    CREATE TABLE IF NOT EXISTS acompanhamento (
      dia TEXT NOT NULL,
      id TEXT NOT NULL,
      versao TEXT NOT NULL,
      agendadoEm TEXT,
      agendadoPara TEXT,
      registroAgendamento TEXT,
      confirmadoEm TEXT,
      publicacaoId TEXT,
      permalink TEXT,
      qaStatus TEXT,
      qaNotas TEXT,
      qaAtualizadoEm TEXT,
      PRIMARY KEY (dia, id, versao)
    );
    CREATE TABLE IF NOT EXISTS avisos_aprovacao (
      versao TEXT PRIMARY KEY,
      entregue INTEGER NOT NULL DEFAULT 0,
      tentar INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS atividade_agentes (
      estacao TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      tarefa TEXT NOT NULL,
      pecaAtual TEXT,
      diaAtual TEXT,
      progresso INTEGER NOT NULL DEFAULT 0,
      atualizadoEm TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS execucoes_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      estacao TEXT NOT NULL,
      nivel TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      dia TEXT,
      pecaId TEXT,
      criadoEm TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS config_fabrica (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL,
      atualizadoEm TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS historico_editorial (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dia TEXT NOT NULL,
      vinho TEXT,
      formato TEXT NOT NULL,
      tema TEXT,
      abertura TEXT,
      cenario TEXT,
      cta TEXT,
      status TEXT NOT NULL,
      fonte TEXT,
      criadoEm TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS producao_lock (
      chave TEXT PRIMARY KEY,
      dia TEXT NOT NULL,
      origem TEXT NOT NULL,
      iniciadoEm TEXT NOT NULL,
      expiraEm INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mensagens_agentes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      estacao TEXT NOT NULL,
      autor TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'aberta',
      dia TEXT,
      pecaId TEXT,
      conversationId TEXT,
      respostaId INTEGER,
      criadoEm TEXT NOT NULL,
      respondidoEm TEXT
    );
  `)

  // Migração suave para bancos criados antes das colunas de QA em acompanhamento
  const cols = db.prepare("PRAGMA table_info('acompanhamento')").all().map((c) => c.name)
  for (const [col, def] of [
    ['qaStatus', 'TEXT'],
    ['qaNotas', 'TEXT'],
    ['qaAtualizadoEm', 'TEXT'],
  ]) {
    if (!cols.includes(col)) {
      db.exec(`ALTER TABLE acompanhamento ADD COLUMN ${col} ${def}`)
    }
  }

  const now = new Date().toISOString()
  const insertStation = db.prepare(`
    INSERT OR IGNORE INTO atividade_agentes (estacao, status, tarefa, pecaAtual, diaAtual, progresso, atualizadoEm)
    VALUES (?, ?, ?, NULL, NULL, ?, ?)
  `)
  for (const s of DEFAULT_STATIONS) {
    insertStation.run(s.estacao, s.status, s.tarefa, s.progresso, now)
  }

  const insertConfig = db.prepare(`
    INSERT OR IGNORE INTO config_fabrica (chave, valor, atualizadoEm)
    VALUES (?, ?, ?)
  `)
  for (const [k, v] of Object.entries(DEFAULT_CONFIG)) {
    insertConfig.run(k, v, now)
  }

  return db
}

function getConfig(db) {
  const rows = db.prepare('SELECT chave, valor FROM config_fabrica').all()
  const out = { ...DEFAULT_CONFIG }
  for (const r of rows) out[r.chave] = r.valor
  return out
}

function setConfig(db, chave, valor) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, chave)) {
    throw new Error('Configuração desconhecida: ' + chave)
  }
  const clean = String(valor)
  if (chave === 'modo_operacao' && !['homologacao', 'autopilot'].includes(clean)) {
    throw new Error('Modo inválido. Use homologacao ou autopilot.')
  }
  if (chave === 'pausada' && !['true', 'false'].includes(clean)) {
    throw new Error('Valor inválido para pausada.')
  }
  const now = new Date().toISOString()
  db.prepare('INSERT OR REPLACE INTO config_fabrica (chave, valor, atualizadoEm) VALUES (?, ?, ?)').run(chave, clean, now)
  return getConfig(db)
}

function getProductionLock(db) {
  const nowSec = Math.floor(Date.now() / 1000)
  db.prepare('DELETE FROM producao_lock WHERE expiraEm <= ?').run(nowSec)
  return db.prepare('SELECT chave, dia, origem, iniciadoEm, expiraEm FROM producao_lock WHERE chave=?').get('lote') || null
}

function acquireProductionLock(db, { dia, origem = 'painel', ttlSec = 900 } = {}) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const nowSec = Math.floor(Date.now() / 1000)
    db.prepare('DELETE FROM producao_lock WHERE expiraEm <= ?').run(nowSec)
    const active = db.prepare('SELECT chave, dia, origem, iniciadoEm, expiraEm FROM producao_lock WHERE chave=?').get('lote')
    if (active) {
      db.exec('COMMIT')
      return { ok: false, active }
    }
    const iniciadoEm = new Date().toISOString()
    const expiraEm = nowSec + Math.max(60, Number(ttlSec) || 900)
    db.prepare('INSERT INTO producao_lock (chave, dia, origem, iniciadoEm, expiraEm) VALUES (?, ?, ?, ?, ?)').run(
      'lote',
      String(dia || ''),
      String(origem || 'painel').slice(0, 80),
      iniciadoEm,
      expiraEm
    )
    db.exec('COMMIT')
    return { ok: true, active: { chave: 'lote', dia: String(dia || ''), origem, iniciadoEm, expiraEm } }
  } catch (err) {
    try { db.exec('ROLLBACK') } catch {}
    throw err
  }
}

function releaseProductionLock(db) {
  db.prepare('DELETE FROM producao_lock WHERE chave=?').run('lote')
  return { ok: true }
}

function computeDbWatermark(db) {
  const st = db.prepare('SELECT COUNT(*) AS n, MAX(atualizadoEm) AS t FROM atividade_agentes').get()
  const lg = db.prepare('SELECT COUNT(*) AS n, MAX(id) AS m FROM execucoes_log').get()
  const fl = db.prepare("SELECT COUNT(*) AS n, GROUP_CONCAT(dia || ':' || id || ':' || estado || ':' || versao) AS g FROM fila").get()
  const ac = db.prepare("SELECT COUNT(*) AS n, MAX(COALESCE(qaAtualizadoEm, confirmadoEm, agendadoEm, '')) AS t FROM acompanhamento").get()
  const ms = db.prepare("SELECT COUNT(*) AS n, MAX(id) AS m, SUM(CASE WHEN status='aberta' THEN 1 ELSE 0 END) AS a FROM mensagens_agentes").get()
  const cf = db.prepare('SELECT COUNT(*) AS n, MAX(atualizadoEm) AS t FROM config_fabrica').get()
  const lk = db.prepare('SELECT COUNT(*) AS n, MAX(expiraEm) AS e FROM producao_lock').get()
  return [
    st?.n, st?.t,
    lg?.n, lg?.m,
    fl?.n, fl?.g,
    ac?.n, ac?.t,
    ms?.n, ms?.m, ms?.a,
    cf?.n, cf?.t,
    lk?.n, lk?.e,
  ].join('|')
}

module.exports = {
  DEFAULT_CONFIG,
  DEFAULT_STATIONS,
  acquireProductionLock,
  computeDbWatermark,
  getConfig,
  getProductionLock,
  openDb,
  releaseProductionLock,
  resolveDbPath,
  setConfig,
}
