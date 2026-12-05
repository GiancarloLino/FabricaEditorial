const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

const executar = promisify(execFile)
const DEFAULT_AGENTAPI = path.join(os.homedir(), '.gemini', 'antigravity', 'bin', 'agentapi.bat')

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

async function dispararAntigravity({ rootDir, tipo, titulo, payload, model }) {
  const agentapi = resolveAgentApi()
  if (!fs.existsSync(agentapi)) {
    throw new Error('agentapi.bat não encontrado em: ' + agentapi)
  }
  const tarefaPath = gravarTarefa(rootDir, tipo, payload)
  const chosenModel = model || process.env.FABRICA_ANTIGRAVITY_MODEL || 'flash'
  const cleanTitle = String(titulo || 'Fabrica Vinhedo').replace(/["\r\n]/g, ' ').slice(0, 80)
  const prompt = `Execute a tarefa da Fabrica Editorial Vinhedo Virtual descrita em ${tarefaPath}. Leia os arquivos de fabrica-instagram/agentes/ correspondentes, atualize as estacoes em tempo real via painel.cjs estacao e siga rigorosamente OPERACAO.md.`

  const args = [
    '/c',
    agentapi,
    'new-conversation',
    `--model=${chosenModel}`,
    `--title=${cleanTitle}`,
    prompt,
  ]
  const { stdout, stderr } = await executar('cmd.exe', args, {
    cwd: rootDir,
    windowsHide: true,
    timeout: 45000,
  })
  return {
    tarefaPath,
    model: chosenModel,
    stdout: (stdout || '').trim(),
    stderr: (stderr || '').trim(),
  }
}

function acompanhar(db, getItem, opts = {}) {
  const rootDir = opts.rootDir || path.resolve(__dirname)
  const onEvent = opts.onEvent || (() => {})
  const enviar =
    opts.enviar ||
    ((tipo, titulo, payload) =>
      dispararAntigravity({ rootDir, tipo, titulo, payload }))

  let ocupado = false

  async function verificar() {
    if (ocupado) return
    ocupado = true
    try {
      const cfgRows = db.prepare('SELECT chave, valor FROM config_fabrica').all()
      const cfg = Object.fromEntries(cfgRows.map((r) => [r.chave, r.valor]))
      if (cfg.pausada === 'true') return

      const candidatas = db
        .prepare(
          `SELECT f.dia, f.id, f.versao, f.estado, f.motivo
           FROM fila f
           LEFT JOIN avisos_aprovacao a ON a.versao = f.versao
           WHERE f.estado IN ('aprovado', 'ajuste')
             AND (a.versao IS NULL OR (a.entregue = 0 AND a.tentar <= unixepoch()))`
        )
        .all()

      const aprovadas = []
      const ajustes = []

      for (const r of candidatas) {
        const item = getItem(r.dia, r.id)
        if (!item || item.estado !== r.estado || item.versao !== r.versao) continue
        const lease = db
          .prepare(
            `INSERT INTO avisos_aprovacao(versao, tentar) VALUES(?, unixepoch()+180)
             ON CONFLICT(versao) DO UPDATE SET tentar=excluded.tentar WHERE entregue=0 AND tentar<=unixepoch()`
          )
          .run(r.versao)
        if (!lease.changes) continue
        if (r.estado === 'aprovado') aprovadas.push({ dia: r.dia, id: r.id, versao: r.versao, hora: item.hora, formato: item.formato })
        if (r.estado === 'ajuste') ajustes.push({ dia: r.dia, id: r.id, versao: r.versao, motivo: r.motivo })
      }

      if (aprovadas.length) {
        await enviar('publicar-lote', 'Vinhedo · Publicar peças aprovadas', {
          acao: 'publicar_aprovadas',
          pecas: aprovadas,
        })
        for (const r of aprovadas) db.prepare('UPDATE avisos_aprovacao SET entregue=1 WHERE versao=?').run(r.versao)
        onEvent({ tipo: 'despacho', acao: 'publicar_aprovadas', count: aprovadas.length })
      }

      if (ajustes.length) {
        await enviar('ajustar-lote', 'Vinhedo · Ajustar peças devolvidas', {
          acao: 'ajustar_pecas',
          pecas: ajustes,
        })
        for (const r of ajustes) db.prepare('UPDATE avisos_aprovacao SET entregue=1 WHERE versao=?').run(r.versao)
        onEvent({ tipo: 'despacho', acao: 'ajustar_pecas', count: ajustes.length })
      }
    } catch (err) {
      console.error('Falha no despacho Antigravity:', err.message)
    } finally {
      ocupado = false
    }
  }

  verificar()
  const timer = setInterval(verificar, 5000)
  timer.unref()
  return timer
}

module.exports = {
  acompanhar,
  dispararAntigravity,
  gravarTarefa,
  resolveAgentApi,
}
