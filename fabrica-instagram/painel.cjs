// Node 24. Fábrica Editorial Vinhedo Virtual (@vinhedovirtual).
// Execute "node painel.cjs ajuda" para consultar todos os comandos locais.
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { randomBytes } = require('node:crypto')

const root = __dirname
const { loadEnv } = require('./lib/env.cjs')
loadEnv(root)

const { openDb, getConfig, setConfig, resolveDbPath } = require('./lib/db.cjs')
const {
  STATIONS,
  bus,
  getRecentLogs,
  getStationsState,
  readAgentDocs,
  updateStationActivity,
  writeAgentDoc,
} = require('./lib/agentes.cjs')
const {
  CLOCK_PATTERN,
  DECISIONS,
  LABELS,
  TIME_ZONE,
  changeState,
  days,
  expired,
  getItem,
  insist,
  listItems,
  localDateTime,
  recordQa,
} = require('./lib/lotes.cjs')
const { consultarCatalogo, gradeSemanalParaData } = require('./lib/catalogo.cjs')
const { renderBatch } = require('./lib/compositor.cjs')
const { getIntegrationHealth, publicarNoInstagram, testarConexoes } = require('./lib/publicador.cjs')
const { acompanhar, dispararAntigravity, getNextScheduledSummary } = require('./despacho.cjs')
const { renderShell } = require('./lib/ui.cjs')

const lotsDir = path.join(root, 'lotes')
const dbPath = resolveDbPath(root)
const enviosDir = path.join(path.dirname(dbPath), 'envios')
const db = openDb(root)
const csrfToken = randomBytes(32).toString('hex')

function buildSnapshot(selectedDay = null, history = false) {
  const dates = days(lotsDir)
  const clock = localDateTime()
  const [today] = clock
  const activeDays = dates.filter((d) => d > today || (d === today && listItems(db, lotsDir, d).some((p) => !expired(p, clock)))).sort()
  const pastDays = dates.filter((d) => !activeDays.includes(d))
  if (selectedDay && pastDays.includes(selectedDay)) history = true
  const available = history ? dates : activeDays
  const currentDay = selectedDay && available.includes(selectedDay) ? selectedDay : history ? pastDays[0] || dates[0] || null : activeDays[0] || null
  const items = currentDay ? listItems(db, lotsDir, currentDay).map((p) => ({ ...p, expirada: expired(p, clock) })) : []
  const pendingCount = items.filter((i) => i.estado === 'pendente' && !i.expirada).length

  return {
    agora: clock[0] + ' ' + clock[1],
    fuso: TIME_ZONE,
    config: getConfig(db),
    saude: getIntegrationHealth(),
    proximaPublicacao: getNextScheduledSummary(items, clock),
    estacoes: getStationsState(db),
    logs: getRecentLogs(db, null, 45),
    hoje: today,
    gradeHoje: gradeSemanalParaData(today),
    gradeLote: gradeSemanalParaData(currentDay || today),
    lote: {
      historico: history,
      diaAtual: currentDay,
      diasDisponiveis: available,
      todosDias: dates,
      pendentes: pendingCount,
      pecas: items,
    },
  }
}

async function readRequestBody(req, maxBytes = 131072) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    insist(total <= maxBytes, 'Corpo da requisição excede o limite permitido.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function createAppServer(port) {
  let host = '127.0.0.1:' + port
  let origin = 'http://' + host
  const sseClients = new Set()

  const broadcast = (payload) => {
    const frame = `data: ${JSON.stringify(payload)}\n\n`
    for (const res of sseClients) {
      try {
        res.write(frame)
      } catch {
        sseClients.delete(res)
      }
    }
  }

  const onBusEvent = (ev) => broadcast(ev)
  bus.on('evento', onBusEvent)

  const heartbeat = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(': ping\n\n')
      } catch {
        sseClients.delete(res)
      }
    }
  }, 15000)
  heartbeat.unref()

  const server = http.createServer(async (req, res) => {
    const addr = server.address()
    if (addr && typeof addr === 'object' && addr.port) {
      host = '127.0.0.1:' + addr.port
      origin = 'http://' + host
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    )

    const send = (status, type, data) => {
      res.writeHead(status, { 'Content-Type': type })
      res.end(data)
    }
    const sendJson = (status, obj) => send(status, 'application/json; charset=utf-8', JSON.stringify(obj))

    try {
      if (req.headers.host !== host) return send(403, 'text/plain; charset=utf-8', 'Host inválido.')
      const url = new URL(req.url, origin)

      // SSE em tempo real
      if (req.method === 'GET' && url.pathname === '/api/eventos') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        })
        res.write(`data: ${JSON.stringify({ tipo: 'init', snapshot: buildSnapshot(url.searchParams.get('dia'), url.searchParams.get('historico') === '1') })}\n\n`)
        sseClients.add(res)
        req.on('close', () => sseClients.delete(res))
        return
      }

      // APIs GET
      if (req.method === 'GET' && url.pathname === '/api/estado') {
        return sendJson(200, {
          token: csrfToken,
          ...buildSnapshot(url.searchParams.get('dia'), url.searchParams.get('historico') === '1'),
        })
      }

      if (req.method === 'GET' && url.pathname === '/api/catalogo') {
        const cat = await consultarCatalogo(root, db, url.searchParams.get('dia'))
        return sendJson(200, cat)
      }

      const agentGetMatch = /^\/api\/agentes\/([a-z0-9-]+)$/.exec(url.pathname)
      if (req.method === 'GET' && agentGetMatch) {
        const id = agentGetMatch[1]
        const station = getStationsState(db).find((s) => s.id === id)
        insist(station, 'Estação não encontrada.')
        return sendJson(200, {
          estacao: station,
          docs: readAgentDocs(root, id),
          logs: getRecentLogs(db, id, 40),
        })
      }

      // Mídia estática da UI
      if (req.method === 'GET' && url.pathname === '/') {
        const dia = url.searchParams.get('dia')
        const historico = url.searchParams.get('historico') === '1'
        const ok = url.searchParams.get('ok') === '1' ? 'Decisão registrada.' : ''
        const snapshot = buildSnapshot(dia, historico)
        return send(200, 'text/html; charset=utf-8', renderShell({ token: csrfToken, snapshot, notice: ok }))
      }
      if (req.method === 'GET' && url.pathname === '/estudio.png') {
        return send(200, 'image/png', fs.readFileSync(path.join(root, 'estudio.png')))
      }
      if (req.method === 'GET' && url.pathname === '/styles.css') {
        return send(200, 'text/css; charset=utf-8', fs.readFileSync(path.join(root, 'public', 'styles.css')))
      }
      if (req.method === 'GET' && url.pathname === '/app.js') {
        return send(200, 'application/javascript; charset=utf-8', fs.readFileSync(path.join(root, 'public', 'app.js')))
      }

      // Mídia de peças e slides do carrossel
      const mediaMatch = /^\/midia\/(\d{4}-\d{2}-\d{2})\/([A-Z])\/([a-f0-9]{64})(?:\/(\d+))?$/.exec(url.pathname)
      if (req.method === 'GET' && mediaMatch) {
        const [, dia, id, version, slideStr] = mediaMatch
        const item = getItem(db, lotsDir, dia, id, true)
        insist(item && item.versao === version, 'A mídia mudou. Atualize o painel.')
        const slideIdx = slideStr !== undefined ? Number(slideStr) : 0
        const slide = item.slidesBytes[slideIdx]
        insist(slide, 'Slide não encontrado.')
        const bytes = slide.bytes
        res.setHeader('Accept-Ranges', 'bytes')
        if (!req.headers.range) return send(200, slide.tipo, bytes)
        const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range)
        const start = r && Number(r[1])
        const end = r && Math.min(r[2] ? Number(r[2]) : bytes.length - 1, bytes.length - 1)
        if (!r || start > end || start >= bytes.length) {
          res.setHeader('Content-Range', 'bytes */' + bytes.length)
          return send(416, 'text/plain', '')
        }
        res.setHeader('Content-Range', `bytes ${start}-${end}/${bytes.length}`)
        return send(206, slide.tipo, bytes.subarray(start, end + 1))
      }

      // Rotas POST exigem mesma origem + CSRF token
      if (req.method === 'POST') {
        insist(req.headers.origin === origin, 'Origem inválida.')
        const contentType = req.headers['content-type']?.split(';')[0] || ''
        const rawBody = await readRequestBody(req)

        if (url.pathname === '/decidir') {
          let payload
          if (contentType === 'application/json') {
            payload = JSON.parse(rawBody || '{}')
          } else if (contentType === 'application/x-www-form-urlencoded') {
            const form = new URLSearchParams(rawBody)
            payload = {
              token: form.get('token'),
              estado: form.get('estado'),
              dia: form.get('dia'),
              id: form.get('id'),
              versao: form.get('versao'),
              nota: form.get('nota') || '',
            }
          } else {
            throw new Error('Content-Type inválido.')
          }
          insist(payload.token === csrfToken && DECISIONS.has(payload.estado), 'Formulário inválido.')
          const result = changeState(db, lotsDir, enviosDir, payload.estado, payload.dia, payload.id, payload.versao, payload.nota || '')
          bus.emit('evento', { tipo: 'lote', acao: payload.estado, dia: payload.dia, id: payload.id })
          if (contentType === 'application/json') return sendJson(200, { ok: true, result })
          res.writeHead(303, { Location: '/?dia=' + encodeURIComponent(payload.dia) + '&ok=1' })
          return res.end()
        }

        insist(contentType === 'application/json', 'Envie JSON.')
        const data = JSON.parse(rawBody || '{}')
        insist(data.token === csrfToken, 'Token de segurança inválido.')

        const agentPostMatch = /^\/api\/agentes\/([a-z0-9-]+)$/.exec(url.pathname)
        if (agentPostMatch) {
          const id = agentPostMatch[1]
          const saved = writeAgentDoc(root, id, data.docType, data.conteudo)
          return sendJson(200, { ok: true, saved })
        }

        const stationPostMatch = /^\/api\/estacao\/([a-z0-9-]+)$/.exec(url.pathname)
        if (stationPostMatch) {
          const state = updateStationActivity(db, stationPostMatch[1], data)
          return sendJson(200, { ok: true, state })
        }

        if (url.pathname === '/api/config') {
          let config = getConfig(db)
          if (data.modo_operacao !== undefined) config = setConfig(db, 'modo_operacao', data.modo_operacao)
          if (data.pausada !== undefined) config = setConfig(db, 'pausada', data.pausada)
          if (data.horario_producao !== undefined) config = setConfig(db, 'horario_producao', data.horario_producao)
          bus.emit('evento', { tipo: 'config', config })
          return sendJson(200, { ok: true, config })
        }

        if (url.pathname === '/api/executar') {
          const cfg = getConfig(db)
          insist(cfg.pausada !== 'true', 'Fábrica pausada. Retome a operação antes de acionar os agentes.')
          const acao = data.acao || 'produzir-lote'
          const estacaoAlvo = data.estacao || '01-pauta'
          const [today] = localDateTime()
          const diaAlvo = data.dia || today
          updateStationActivity(db, estacaoAlvo, {
            status: 'trabalhando',
            tarefa: acao === 'testar-estacao' ? `Executando estação ${estacaoAlvo}` : `Disparando produção editorial (${diaAlvo})`,
            diaAtual: diaAlvo,
            progresso: 10,
          })
          const dispatch = await dispararAntigravity({
            rootDir: root,
            tipo: acao,
            titulo: `Vinhedo · ${acao} (${diaAlvo})`,
            payload: { acao, estacao: estacaoAlvo, dia: diaAlvo, modo: cfg.modo_operacao },
          })
          return sendJson(200, { ok: true, dispatch })
        }

        if (url.pathname === '/api/testar-conexoes') {
          loadEnv(root, { override: true })
          const result = await testarConexoes()
          bus.emit('evento', { tipo: 'saude', saude: result.saude })
          return sendJson(200, result)
        }

        if (url.pathname === '/api/publicar') {
          const dryRun = Boolean(data.dryRun)
          const item = getItem(db, lotsDir, data.dia, data.id)
          insist(item && item.versao === data.versao, 'Peça ou versão inválida para publicar.')
          if (item.estado === 'pendente') {
            changeState(db, lotsDir, enviosDir, 'aprovado', data.dia, data.id, data.versao, '')
          }
          const reserva = dryRun
            ? {
                ...item,
                midias: item.slides.map((s) => path.join(lotsDir, data.dia, s.nome)),
                midia: path.join(lotsDir, data.dia, item.arquivo),
              }
            : changeState(db, lotsDir, enviosDir, 'reservar', data.dia, data.id, data.versao, 'agora')

          updateStationActivity(db, '05-publicacao', {
            status: 'publicando',
            tarefa: dryRun ? `Simulando publicação (${item.formato})` : `Publicando ${item.formato} no Instagram`,
            diaAtual: data.dia,
            pecaAtual: data.id,
            progresso: 60,
          })
          const pub = await publicarNoInstagram(reserva, { dryRun })
          if (!dryRun) {
            changeState(db, lotsDir, enviosDir, 'confirmar', data.dia, data.id, data.versao, pub.permalink || pub.publicacaoId)
          }
          updateStationActivity(db, '05-publicacao', {
            status: 'ocioso',
            tarefa: dryRun ? `Dry-run validado para ${item.id} (${item.formato})` : `Publicação confirmada: ${pub.permalink || pub.publicacaoId}`,
            diaAtual: data.dia,
            pecaAtual: data.id,
            progresso: 100,
          })
          bus.emit('evento', { tipo: 'lote', acao: dryRun ? 'dry-run' : 'publicado', dia: data.dia, id: data.id })
          return sendJson(200, { ok: true, pub })
        }

        return sendJson(404, { error: 'Rota POST desconhecida.' })
      }

      if (req.method !== 'GET') return send(405, 'text/plain; charset=utf-8', 'Método inválido.')
      return send(404, 'text/plain; charset=utf-8', 'Não encontrado.')
    } catch (e) {
      if (req.url?.startsWith('/api/')) {
        return sendJson(400, { ok: false, error: e.message })
      }
      return send(
        409,
        'text/html; charset=utf-8',
        `<html lang="pt-BR"><meta charset="utf-8"><p>${String(e.message).replace(/[<>&]/g, '')}</p><a href="/">Voltar à Fábrica editorial</a></html>`
      )
    }
  })

  server.on('close', () => {
    bus.off('evento', onBusEvent)
    clearInterval(heartbeat)
  })
  return server
}

async function serve(port) {
  insist(Number.isInteger(port) && port > 0 && port <= 65535, 'Porta inválida.')
  acompanhar(db, (d, id) => getItem(db, lotsDir, d, id), {
    rootDir: root,
    lotsDir,
    enviosDir,
    listItems: () => listItems(db, lotsDir),
    changeState: (action, dia, id, version, value) => changeState(db, lotsDir, enviosDir, action, dia, id, version, value),
    updateStation: (id, data) => updateStationActivity(db, id, data),
    reloadEnv: () => loadEnv(root, { override: true }),
    onEvent: (ev) => bus.emit('evento', ev),
  })
  const server = createAppServer(port)
  server.on('error', (err) => {
    console.error(err.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`))
  return server
}

function parseFlags(args) {
  const flags = {}
  const positional = []
  for (const a of args) {
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 2) flags[a.slice(2, eq)] = a.slice(eq + 1)
      else flags[a.slice(2)] = true
    } else {
      positional.push(a)
    }
  }
  return { flags, positional }
}

const help = `node painel.cjs servir [porta=8097]
node painel.cjs fila [AAAA-MM-DD]
node painel.cjs catalogo [AAAA-MM-DD]
node painel.cjs estacao <id> <status> "<tarefa>" [--dia=AAAA-MM-DD] [--peca=A] [--progresso=50]
node painel.cjs compor <manifesto.json>
node painel.cjs qa DIA ID VERSAO aprovado|reprovado "<resumo>"
node painel.cjs decidir DIA ID VERSAO aprovado|ajuste|descartado [motivo]
node painel.cjs reservar DIA ID VERSAO [agendar|agora]
node painel.cjs agendada DIA ID VERSAO "referência no Planejador/Meta"
node painel.cjs incerto DIA ID VERSAO "motivo"
node painel.cjs confirmar DIA ID VERSAO ID_META_OU_PERMALINK
node painel.cjs publicar DIA ID VERSAO [--dry-run]
node painel.cjs testar-meta
node painel.cjs pendencias`

async function runCli() {
  const { flags, positional } = parseFlags(process.argv.slice(2))
  const [command = 'servir', a1, a2, a3, a4, a5] = positional

  if (command === 'servir') {
    await serve(Number(a1 || 8097))
    return
  }
  if (command === 'pendencias') {
    const [hoje, agora] = localDateTime()
    const amanha = new Date(Date.parse(hoje + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10)
    const pendentes = db
      .prepare("SELECT dia,id,versao,estado FROM fila WHERE estado IN ('aprovado','ajuste','agendada','incerto','reservado','publicado')")
      .all()
    for (const row of pendentes) {
      const item = days(lotsDir).includes(row.dia) && getItem(db, lotsDir, row.dia, row.id)
      if (!item || row.versao !== item.versao || item.estado !== row.estado) continue
      if (row.estado === 'publicado' && item.permalink) continue
      if (row.estado === 'agendada' && row.dia + ' ' + item.hora > hoje + ' ' + agora) continue
      console.log(row.dia, row.id, row.estado)
    }
    if (agora >= '20:00' && (!days(lotsDir).includes(amanha) || listItems(db, lotsDir, amanha).length < 2)) {
      console.log('produzir', amanha)
    }
    return
  }
  if (command === 'ajuda') {
    console.log(help)
    return
  }
  if (command === 'fila') {
    console.log(JSON.stringify(listItems(db, lotsDir, a1), null, 2))
    return
  }
  if (command === 'catalogo') {
    const cat = await consultarCatalogo(root, db, a1 || null)
    console.log(JSON.stringify(cat, null, 2))
    return
  }
  if (command === 'testar-meta') {
    loadEnv(root, { override: true })
    const res = await testarConexoes()
    console.log(JSON.stringify(res, null, 2))
    return
  }
  if (command === 'estacao') {
    const state = updateStationActivity(db, a1, {
      status: a2,
      tarefa: a3 || '',
      diaAtual: flags.dia || null,
      pecaAtual: flags.peca || null,
      progresso: flags.progresso !== undefined ? Number(flags.progresso) : 0,
    })
    console.log(JSON.stringify(state))
    return
  }
  if (command === 'compor') {
    insist(a1 && fs.existsSync(a1), 'Informe o caminho do manifesto JSON para o compositor.')
    const specs = JSON.parse(fs.readFileSync(a1, 'utf8').replace(/^\uFEFF/, ''))
    const out = renderBatch(Array.isArray(specs) ? specs : specs.slides || [])
    console.log(JSON.stringify(out, null, 2))
    return
  }
  if (command === 'qa') {
    const res = recordQa(db, lotsDir, a1, a2, a3, a4, a5 || '')
    console.log(JSON.stringify(res))
    return
  }
  if (command === 'decidir') {
    insist(DECISIONS.has(a4), 'Decisão inválida.')
    console.log(JSON.stringify(changeState(db, lotsDir, enviosDir, a4, a1, a2, a3, a5 || '')))
    return
  }
  if (['reservar', 'agendada', 'incerto', 'confirmar'].includes(command)) {
    console.log(JSON.stringify(changeState(db, lotsDir, enviosDir, command, a1, a2, a3, a4 || '')))
    return
  }
  if (command === 'publicar') {
    const dryRun = Boolean(flags['dry-run'])
    const item = getItem(db, lotsDir, a1, a2)
    insist(item && item.versao === a3, 'Peça ou versão inválida para publicar.')
    const reserva = dryRun
      ? {
          ...item,
          midias: item.slides.map((s) => path.join(lotsDir, a1, s.nome)),
          midia: path.join(lotsDir, a1, item.arquivo),
        }
      : item.estado === 'reservado'
      ? {
          ...item,
          midias: item.slides.map((s) => path.join(enviosDir, item.versao, s.nome)),
          midia: path.join(enviosDir, item.versao, item.arquivo),
        }
      : changeState(db, lotsDir, enviosDir, 'reservar', a1, a2, a3, 'agora')
    const out = await publicarNoInstagram(reserva, { dryRun })
    if (!dryRun) {
      changeState(db, lotsDir, enviosDir, 'confirmar', a1, a2, a3, out.permalink || out.publicacaoId)
    }
    console.log(JSON.stringify(out, null, 2))
    return
  }

  throw new Error(help)
}

if (require.main === module) {
  runCli().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
}

module.exports = {
  buildSnapshot,
  createAppServer,
  db,
  enviosDir,
  lotsDir,
  serve,
}
