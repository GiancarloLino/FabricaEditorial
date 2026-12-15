// Node 24. Fábrica Editorial Vinhedo Virtual (@vinhedovirtual).
// Execute "node painel.cjs ajuda" para consultar todos os comandos locais.
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { randomBytes } = require('node:crypto')

const root = __dirname
const { loadEnv } = require('./lib/env.cjs')
loadEnv(root)

const {
  acquireProductionLock,
  cancelWeeklyQueue,
  claimNextWeeklyDay,
  completeWeeklyDay,
  computeDbWatermark,
  enqueueWeeklyDays,
  getConfig,
  getProductionLock,
  getWeeklyQueue,
  openDb,
  releaseProductionLock,
  resolveDbPath,
  setConfig,
} = require('./lib/db.cjs')
const {
  STATIONS,
  addAgentQuestion,
  answerAgentQuestion,
  bus,
  getRecentLogs,
  getStationMessages,
  getStationsState,
  readAgentDocs,
  resolveStationQuestions,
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
  updatePieceFields,
} = require('./lib/lotes.cjs')
const { consultarCatalogo, gradeSemanalParaData } = require('./lib/catalogo.cjs')
const { renderBatch } = require('./lib/compositor.cjs')
const { getVideoCapability, renderReelFromManifest } = require('./lib/video.cjs')
const { getIntegrationHealth, publicarNoInstagram, testarConexoes } = require('./lib/publicador.cjs')
const { createCliRunner } = require('./lib/cli.cjs')
const {
  agendarNaNuvem,
  assertNaoPublicandoNaNuvem,
  atualizarAgendamentoNaNuvem,
  buscarStatusNuvem,
  cancelarNaNuvem,
  cloudSchedulingEnabled,
  listarAlertasNuvem,
  marcarAlertaLidoNaNuvem,
  registrarAgendamentoNuvemLocal,
} = require('./lib/nuvem.cjs')
const { obterResumoMetricas, sincronizarMetricasAgora } = require('./lib/metricas.cjs')
const {
  baixarReferenciaUrl,
  findReferenceImage,
  listarGarrafasComPreview,
  salvarReferenciaUpload,
} = require('./lib/garrafas.cjs')
const {
  acompanhar,
  archiveOldAutomationChats,
  dispararAntigravity,
  enviarRespostaAoAgente,
  getNextScheduledSummary,
} = require('./despacho.cjs')
const { renderShell } = require('./lib/ui.cjs')

const lotsDir = path.join(root, 'lotes')
const dbPath = resolveDbPath(root)
const enviosDir = path.join(path.dirname(dbPath), 'envios')
const db = openDb(root)
const csrfToken = randomBytes(32).toString('hex')

function addDaysIso(dayIso, offset) {
  const base = Date.parse(dayIso + 'T12:00:00Z')
  return new Date(base + offset * 86400000).toISOString().slice(0, 10)
}

function resolveNextTargetDay(clock = localDateTime()) {
  const [today, now] = clock
  const tomorrow = addDaysIso(today, 1)
  const existingDays = new Set(days(lotsDir))
  if (existingDays.has(today) || now >= '18:00') {
    if (!existingDays.has(tomorrow)) return tomorrow
    for (let i = 2; i <= 7; i++) {
      const candidate = addDaysIso(today, i)
      if (!existingDays.has(candidate)) return candidate
    }
    return tomorrow
  }
  return today
}

function listItemsForDaySafe(dia) {
  return days(lotsDir).includes(dia) ? listItems(db, lotsDir, dia) : []
}

function resolveNextMissingDays(count = 3, clock = localDateTime()) {
  const n = Math.max(1, Math.min(7, Number(count) || 3))
  const [today, now] = clock
  const queue = getWeeklyQueue(db)
  const activeSet = new Set(
    (queue.dias || [])
      .filter((d) => d.status === 'pendente' || d.status === 'em_andamento')
      .map((d) => d.dia)
  )
  const selected = []
  for (let offset = 0; offset <= 21 && selected.length < n; offset++) {
    if (offset === 0 && now >= '18:00') continue
    const candidate = addDaysIso(today, offset)
    if (activeSet.has(candidate)) continue
    if (listItemsForDaySafe(candidate).length >= 2) continue
    selected.push(candidate)
  }
  return selected
}

function computeLotsSignature(dir) {
  if (!fs.existsSync(dir)) return ''
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    return entries
      .map((d) => {
        const sub = path.join(dir, d)
        const files = fs.readdirSync(sub).sort().map((f) => {
          const st = fs.lstatSync(path.join(sub, f), { throwIfNoEntry: false })
          return st ? `${f}:${st.size}:${Math.floor(st.mtimeMs)}` : f
        })
        return `${d}[${files.join(',')}]`
      })
      .join(';')
  } catch {
    return ''
  }
}

function captureEnvConversationId() {
  const convId = String(process.env.ANTIGRAVITY_CONVERSATION_ID || '').trim()
  if (convId && /^[0-9a-f-]{16,}$/i.test(convId)) {
    try {
      setConfig(db, 'fabrica_conversation_id', convId)
    } catch {}
  }
  return convId
}

function buildSnapshot(selectedDay = null, history = false) {
  const dates = days(lotsDir)
  const clock = localDateTime()
  const [today] = clock
  const activeItemsByDay = new Map()
  const activeDays = dates
    .filter((d) => {
      if (d > today) {
        activeItemsByDay.set(d, listItems(db, lotsDir, d).map((p) => ({ ...p, expirada: expired(p, clock) })))
        return true
      }
      if (d === today) {
        const dayItems = listItems(db, lotsDir, d).map((p) => ({ ...p, expirada: expired(p, clock) }))
        if (dayItems.some((p) => !p.expirada)) {
          activeItemsByDay.set(d, dayItems)
          return true
        }
      }
      return false
    })
    .sort()

  const pastDays = dates.filter((d) => !activeDays.includes(d))
  if (selectedDay && pastDays.includes(selectedDay)) history = true
  const available = history ? dates : activeDays

  const resumoDiasAtivos = activeDays.map((d) => {
    const grade = gradeSemanalParaData(d)
    const dayItems = activeItemsByDay.get(d) || []
    const pendentes = dayItems.filter((i) => i.estado === 'pendente' && !i.expirada).length
    const aprovadas = dayItems.filter((i) => ['aprovado', 'agendada', 'reservado', 'publicado'].includes(i.estado)).length
    return {
      dia: d,
      diaSemana: grade.diaSemana,
      sigla: grade.sigla,
      nome: grade.nome,
      total: dayItems.length,
      pendentes,
      aprovadas,
    }
  })
  const pendentesTotal = resumoDiasAtivos.reduce((acc, r) => acc + r.pendentes, 0)
  const firstPendingDay = resumoDiasAtivos.find((r) => r.pendentes > 0)?.dia || null

  const currentDay =
    selectedDay && available.includes(selectedDay)
      ? selectedDay
      : history
        ? pastDays[0] || dates[0] || null
        : firstPendingDay || activeDays[0] || null

  const items = currentDay
    ? activeItemsByDay.get(currentDay) || listItems(db, lotsDir, currentDay).map((p) => ({ ...p, expirada: expired(p, clock) }))
    : []
  const allActiveItems = activeDays.flatMap((d) => activeItemsByDay.get(d) || [])
  const pendingCount = items.filter((i) => i.estado === 'pendente' && !i.expirada).length
  const estacoes = getStationsState(db)
  const perguntasAbertasTotal = estacoes.reduce((acc, s) => acc + (s.perguntasAbertas || 0), 0)

  return {
    agora: clock[0] + ' ' + clock[1],
    fuso: TIME_ZONE,
    config: getConfig(db),
    saude: getIntegrationHealth(),
    producaoAtiva: getProductionLock(db),
    filaSemanal: getWeeklyQueue(db),
    proximoDiaAlvo: resolveNextTargetDay(clock),
    perguntasAbertasTotal,
    proximaPublicacao: getNextScheduledSummary(allActiveItems.length ? allActiveItems : items, clock),
    estacoes,
    logs: getRecentLogs(db, null, 45),
    hoje: today,
    gradeHoje: gradeSemanalParaData(today),
    gradeLote: gradeSemanalParaData(currentDay || today),
    lote: {
      historico: history,
      diaAtual: currentDay,
      diasDisponiveis: available,
      todosDias: dates,
      resumoDiasAtivos,
      pendentes: pendingCount,
      pendentesTotal,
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

function createAppServer(port, opts = {}) {
  let host = '127.0.0.1:' + port
  let origin = 'http://' + host
  const sseClients = new Map()
  const watchIntervalMs = Number(opts.watchIntervalMs) || 1000

  const broadcast = (payload) => {
    const frame = `data: ${JSON.stringify(payload)}\n\n`
    for (const res of sseClients.keys()) {
      try {
        res.write(frame)
      } catch {
        sseClients.delete(res)
      }
    }
  }

  const onBusEvent = (ev) => broadcast(ev)
  bus.on('evento', onBusEvent)

  let lastWatermark = `${computeDbWatermark(db)}|${computeLotsSignature(lotsDir)}`
  const watcher = setInterval(() => {
    if (!sseClients.size) return
    try {
      const current = `${computeDbWatermark(db)}|${computeLotsSignature(lotsDir)}`
      if (current !== lastWatermark) {
        lastWatermark = current
        const cachedFrames = new Map()
        for (const [res, meta] of sseClients.entries()) {
          const cacheKey = `${meta.dia || ''}|${meta.historico ? '1' : '0'}`
          let frame = cachedFrames.get(cacheKey)
          if (!frame) {
            frame = `data: ${JSON.stringify({ tipo: 'sync', snapshot: buildSnapshot(meta.dia || null, Boolean(meta.historico)) })}\n\n`
            cachedFrames.set(cacheKey, frame)
          }
          try {
            res.write(frame)
          } catch {
            sseClients.delete(res)
          }
        }
      }
    } catch {}
  }, watchIntervalMs)
  watcher.unref()

  const heartbeat = setInterval(() => {
    for (const res of sseClients.keys()) {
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
        lastWatermark = `${computeDbWatermark(db)}|${computeLotsSignature(lotsDir)}`
        const clientMeta = {
          dia: url.searchParams.get('dia') || null,
          historico: url.searchParams.get('historico') === '1',
        }
        res.write(`data: ${JSON.stringify({ tipo: 'init', snapshot: buildSnapshot(clientMeta.dia, clientMeta.historico) })}\n\n`)
        sseClients.set(res, clientMeta)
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

      if (req.method === 'GET' && url.pathname === '/api/alertas') {
        const alertas = await listarAlertasNuvem().catch(() => [])
        return sendJson(200, {
          ok: true,
          alertas,
          webhookConfigurado: Boolean((process.env.FABRICA_ALERT_WEBHOOK_URL || '').trim()),
        })
      }

      if (req.method === 'GET' && url.pathname === '/api/metricas') {
        const out = await obterResumoMetricas({ includeAccount: true }).catch((err) => ({
          ok: false,
          habilitado: false,
          erro: err.message,
          totalPosts: 0,
          mediaLikes: 0,
          mediaComentarios: 0,
          topPosts: [],
          porFormato: [],
          melhoresVinhos: [],
        }))
        return sendJson(200, out)
      }

      if (req.method === 'GET' && url.pathname === '/api/acervo/garrafas') {
        const cat = await consultarCatalogo(root, db, null)
        const items = listarGarrafasComPreview(root, cat.vinhos)
        return sendJson(200, {
          ok: true,
          total: items.length,
          comFoto: items.filter((i) => i.temFotoLocal).length,
          itens: items,
        })
      }

      const refImgMatch = /^\/acervo\/garrafas\/([a-z0-9-]+)$/.exec(url.pathname)
      if (req.method === 'GET' && refImgMatch) {
        const filePath = findReferenceImage(root, refImgMatch[1])
        if (!filePath) return send(404, 'text/plain; charset=utf-8', 'Referência não encontrada.')
        const ext = path.extname(filePath).toLowerCase()
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
        return send(200, mime, fs.readFileSync(filePath))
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
          mensagens: getStationMessages(db, id, 50),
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
        const maxLimit =
          url.pathname === '/api/acervo/garrafas' || /^\/api\/agentes\/[a-z0-9-]+\/responder$/.test(url.pathname)
            ? 12 * 1024 * 1024
            : 131072
        const rawBody = await readRequestBody(req, maxLimit)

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
          const itemBefore = getItem(db, lotsDir, payload.dia, payload.id)
          insist(itemBefore && itemBefore.versao === payload.versao, 'Peça ou versão inválida para decidir.')
          let nuvem = null
          if (cloudSchedulingEnabled()) {
            if (payload.estado === 'ajuste' || payload.estado === 'descartado') {
              await cancelarNaNuvem(payload.dia, payload.id, `Decisão alterada para ${payload.estado}`)
            } else if (payload.estado === 'aprovado' && !expired(itemBefore)) {
              insist(['pendente', 'ajuste', 'aprovado'].includes(itemBefore.estado), 'Estado atual da peça não permite aprovação.')
              nuvem = await agendarNaNuvem(db, lotsDir, payload.dia, payload.id, { item: itemBefore })
            }
          }
          const result = changeState(db, lotsDir, enviosDir, payload.estado, payload.dia, payload.id, payload.versao, payload.nota || '')
          if (nuvem) {
            registrarAgendamentoNuvemLocal(db, itemBefore, nuvem.registro, nuvem.agendadoPara || itemBefore.hora)
            updateStationActivity(db, '05-publicacao', {
              status: 'ocioso',
              tarefa: `Agendado na nuvem (${itemBefore.dia} ${itemBefore.hora})`,
              diaAtual: itemBefore.dia,
              pecaAtual: itemBefore.id,
              progresso: 100,
            })
          } else if (payload.estado === 'ajuste' || payload.estado === 'descartado') {
            registrarAgendamentoNuvemLocal(db, itemBefore, null)
          }
          bus.emit('evento', { tipo: 'lote', acao: payload.estado, dia: payload.dia, id: payload.id })
          if (contentType === 'application/json') return sendJson(200, { ok: true, result, nuvem })
          res.writeHead(303, { Location: '/?dia=' + encodeURIComponent(payload.dia) + '&ok=1' })
          return res.end()
        }

        insist(contentType === 'application/json', 'Envie JSON.')
        const data = JSON.parse(rawBody || '{}')
        insist(data.token === csrfToken, 'Token de segurança inválido.')

        const agentResolveMatch = /^\/api\/agentes\/([a-z0-9-]+)\/resolver$/.exec(url.pathname)
        if (agentResolveMatch) {
          const stationId = agentResolveMatch[1]
          const result = resolveStationQuestions(db, stationId, { motivo: data.motivo })
          return sendJson(200, {
            ok: true,
            ...result,
            mensagens: getStationMessages(db, stationId, 50),
          })
        }

        const agentAnswerMatch = /^\/api\/agentes\/([a-z0-9-]+)\/responder$/.exec(url.pathname)
        if (agentAnswerMatch) {
          const stationId = agentAnswerMatch[1]
          let anexoPath = null
          if (data.anexoDataUrl && data.anexoSlug) {
            const savedRef = salvarReferenciaUpload(root, {
              slug: data.anexoSlug,
              nome: data.anexoNome || data.anexoSlug,
              dataUrl: data.anexoDataUrl,
              fonte: 'Foto enviada pelo proprietário na conversa do estúdio',
            })
            anexoPath = savedRef.arquivo
          }
          const ans = answerAgentQuestion(db, stationId, {
            mensagem: data.mensagem,
            questionId: data.questionId,
            dia: data.dia,
            pecaId: data.pecaId,
          })
          let dispatch = null
          if (data.disparar !== false && typeof opts.enviarResposta === 'function') {
            dispatch = await opts.enviarResposta({
              db,
              rootDir: root,
              estacao: stationId,
              mensagem: ans.mensagem,
              conversationId: ans.conversationId,
              dia: ans.dia,
              pecaId: ans.pecaId,
              anexoPath,
            })
          } else if (data.disparar !== false && process.env.FABRICA_DISABLE_DISPATCH !== '1') {
            try {
              dispatch = await enviarRespostaAoAgente({
                db,
                rootDir: root,
                estacao: stationId,
                mensagem: ans.mensagem,
                conversationId: ans.conversationId,
                dia: ans.dia,
                pecaId: ans.pecaId,
                anexoPath,
              })
            } catch (err) {
              dispatch = { aviso: err.message }
            }
          }
          return sendJson(200, {
            ok: true,
            resposta: ans,
            anexoPath,
            dispatch,
            mensagens: getStationMessages(db, stationId, 50),
          })
        }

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

        if (url.pathname === '/api/acervo/garrafas') {
          let result
          if (data.dataUrl) {
            result = salvarReferenciaUpload(root, {
              slug: data.slug,
              nome: data.nome,
              dataUrl: data.dataUrl,
              fonte: data.fonte,
            })
          } else if (data.url) {
            result = await baixarReferenciaUrl(root, {
              slug: data.slug,
              url: data.url,
              nome: data.nome,
              fonte: data.fonte || 'Link oficial enviado pelo painel',
            })
          } else {
            throw new Error('Envie uma imagem (dataUrl) ou uma URL HTTPS da garrafa.')
          }
          bus.emit('evento', { tipo: 'acervo', slug: result.slug })
          return sendJson(200, result)
        }

        if (url.pathname === '/api/config') {
          let config = getConfig(db)
          if (data.modo_operacao !== undefined) config = setConfig(db, 'modo_operacao', data.modo_operacao)
          if (data.pausada !== undefined) config = setConfig(db, 'pausada', data.pausada)
          if (data.horario_producao !== undefined) config = setConfig(db, 'horario_producao', data.horario_producao)
          if (data.video_fase2 !== undefined) {
            config = setConfig(db, 'video_fase2', data.video_fase2)
            updateStationActivity(db, '03-video', {
              status: config.video_fase2 === 'true' ? 'ocioso' : 'standby',
              tarefa:
                config.video_fase2 === 'true'
                  ? 'Fase 2 ativa · Pronta para compor Reels (12–20s)'
                  : 'Fase 2 · Aguardando liberação de vídeo',
              progresso: 0,
            })
          }
          const estacoes = getStationsState(db)
          bus.emit('evento', { tipo: 'config', config, estacoes })
          return sendJson(200, { ok: true, config, estacoes })
        }

        if (url.pathname === '/api/executar') {
          const cfg = getConfig(db)
          insist(cfg.pausada !== 'true', 'Fábrica pausada. Retome a operação antes de acionar os agentes.')
          const acao = data.acao || 'produzir-lote'
          const estacaoAlvo = data.estacao || '01-pauta'
          const diaAlvo = data.dia || resolveNextTargetDay()

          if (acao === 'produzir-lote') {
            const lockRes = acquireProductionLock(db, { dia: diaAlvo, origem: 'painel', ttlSec: 900 })
            if (!lockRes.ok) {
              return sendJson(409, {
                ok: false,
                error: `Já existe uma produção em andamento para ${lockRes.active.dia} (iniciada por ${lockRes.active.origem}). Aguarde ela finalizar.`,
                lock: lockRes.active,
              })
            }
          }

          updateStationActivity(db, estacaoAlvo, {
            status: 'trabalhando',
            tarefa: acao === 'testar-estacao' ? `Executando estação ${estacaoAlvo}` : `Disparando produção editorial (${diaAlvo})`,
            diaAtual: diaAlvo,
            progresso: 10,
          })

          let dispatch
          try {
            const fn = typeof opts.disparar === 'function' ? opts.disparar : dispararAntigravity
            dispatch = await fn({
              db,
              rootDir: root,
              tipo: acao,
              titulo: `Vinhedo · ${acao} (${diaAlvo})`,
              payload: { acao, estacao: estacaoAlvo, dia: diaAlvo, modo: cfg.modo_operacao },
            })
          } catch (err) {
            if (acao === 'produzir-lote') releaseProductionLock(db)
            throw err
          }
          bus.emit('evento', { tipo: 'sync', snapshot: buildSnapshot(null, false) })
          return sendJson(200, { ok: true, diaAlvo, dispatch })
        }

        if (url.pathname === '/api/produzir-semana') {
          const cfg = getConfig(db)
          insist(cfg.pausada !== 'true', 'Fábrica pausada. Retome a operação antes de enfileirar lotes.')
          const targetDays = Array.isArray(data.listaDias) && data.listaDias.length
            ? data.listaDias.slice(0, 7)
            : resolveNextMissingDays(data.dias || 3)
          insist(targetDays.length > 0, 'Todos os próximos dias já possuem lotes completos ou já estão na fila.')

          enqueueWeeklyDays(db, targetDays)
          let dispatch = null
          if (!getProductionLock(db)) {
            const next = claimNextWeeklyDay(db)
            if (next) {
              const lockRes = acquireProductionLock(db, { dia: next.dia, origem: 'fila-semanal', ttlSec: 900 })
              if (lockRes.ok) {
                updateStationActivity(db, '01-pauta', {
                  status: 'trabalhando',
                  tarefa: `Fila semanal: disparando lote (${next.dia})`,
                  diaAtual: next.dia,
                  progresso: 10,
                })
                try {
                  const fn = typeof opts.disparar === 'function' ? opts.disparar : dispararAntigravity
                  dispatch = await fn({
                    db,
                    rootDir: root,
                    tipo: 'produzir-lote',
                    titulo: `Vinhedo · produzir-lote (${next.dia})`,
                    payload: {
                      acao: 'produzir-lote',
                      estacao: '01-pauta',
                      dia: next.dia,
                      modo: cfg.modo_operacao,
                      origem: 'fila-semanal',
                    },
                  })
                } catch (err) {
                  releaseProductionLock(db)
                  completeWeeklyDay(db, next.dia, 'erro', err.message)
                  throw err
                }
              }
            }
          }

          const filaAtual = getWeeklyQueue(db)
          bus.emit('evento', { tipo: 'fila-semanal', fila: filaAtual })
          return sendJson(200, { ok: true, diasAdicionados: targetDays, fila: filaAtual, dispatch })
        }

        if (url.pathname === '/api/produzir-semana/cancelar') {
          const resCancel = cancelWeeklyQueue(db)
          bus.emit('evento', { tipo: 'fila-semanal', fila: resCancel.fila })
          return sendJson(200, { ok: true, ...resCancel })
        }

        if (url.pathname === '/api/testar-conexoes') {
          loadEnv(root, { override: true })
          const result = await testarConexoes()
          bus.emit('evento', { tipo: 'saude', saude: result.saude })
          return sendJson(200, result)
        }

        if (url.pathname === '/api/alertas/ler') {
          const result = await marcarAlertaLidoNaNuvem(data.id)
          bus.emit('evento', { tipo: 'alerta', acao: 'lido', id: data.id })
          return sendJson(200, { ok: true, result })
        }

        if (url.pathname === '/api/metricas/sincronizar') {
          const out = await sincronizarMetricasAgora()
          bus.emit('evento', { tipo: 'metricas' })
          return sendJson(200, out)
        }

        if (url.pathname === '/api/pecas/editar') {
          const before = getItem(db, lotsDir, data.dia, data.id)
          insist(before && before.versao === data.versao, 'Peça ou versão inválida para edição.')
          if (before.estado === 'aprovado' && cloudSchedulingEnabled()) {
            await assertNaoPublicandoNaNuvem(data.dia, data.id)
          }
          const edited = updatePieceFields(db, lotsDir, data.dia, data.id, data.versao, {
            hora: data.hora,
            legenda: data.legenda,
          })
          let nuvem = null
          if (edited.changed && edited.item.estado === 'aprovado' && cloudSchedulingEnabled()) {
            nuvem = await atualizarAgendamentoNaNuvem(db, lotsDir, data.dia, data.id, edited.item)
            updateStationActivity(db, '05-publicacao', {
              status: 'ocioso',
              tarefa: `Agendamento atualizado na nuvem (${edited.item.dia} ${edited.item.hora})`,
              diaAtual: edited.item.dia,
              pecaAtual: edited.item.id,
              progresso: 100,
            })
          }
          bus.emit('evento', { tipo: 'lote', acao: 'editado', dia: data.dia, id: data.id })
          return sendJson(200, { ok: true, changed: edited.changed, item: edited.item, nuvem })
        }

        if (url.pathname === '/api/publicar') {
          const dryRun = Boolean(data.dryRun)
          const item = getItem(db, lotsDir, data.dia, data.id)
          insist(item && item.versao === data.versao, 'Peça ou versão inválida para publicar.')
          if (!dryRun && cloudSchedulingEnabled()) {
            await cancelarNaNuvem(data.dia, data.id, 'Substituído por publicação manual imediata')
            registrarAgendamentoNuvemLocal(db, item, null)
          }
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
          let pub
          try {
            pub = await publicarNoInstagram(reserva, { dryRun })
            if (!dryRun) {
              changeState(db, lotsDir, enviosDir, 'confirmar', data.dia, data.id, data.versao, pub.permalink || pub.publicacaoId)
            }
          } catch (err) {
            if (!dryRun) {
              const targetAction = item.estado === 'incerto' || err?.safeToRetry !== true ? 'incerto' : 'reabrir'
              const reason =
                targetAction === 'incerto'
                  ? `Falha ao publicar manualmente: ${err.message}`
                  : `Falha antes da Meta: ${err.message}`
              try {
                changeState(db, lotsDir, enviosDir, targetAction, data.dia, data.id, data.versao, reason.slice(0, 1900))
              } catch {}
            }
            updateStationActivity(db, '05-publicacao', {
              status: 'erro',
              tarefa: `Erro ao publicar ${item.id}: ${err.message}`.slice(0, 260),
              diaAtual: data.dia,
              pecaAtual: data.id,
              progresso: 0,
              logNivel: 'erro',
            })
            bus.emit('evento', { tipo: 'lote', acao: 'erro-publicacao', dia: data.dia, id: data.id, erro: err.message })
            throw err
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
    clearInterval(watcher)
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
    listItemsForDay: listItemsForDaySafe,
    changeState: (action, dia, id, version, value) => changeState(db, lotsDir, enviosDir, action, dia, id, version, value),
    updateStation: (id, data) => updateStationActivity(db, id, data),
    reloadEnv: () => loadEnv(root, { override: true }),
    onEvent: (ev) => bus.emit('evento', ev),
    cloudEnabled: () => cloudSchedulingEnabled(),
    agendarNaNuvem: (dia, id, item) => agendarNaNuvem(db, lotsDir, dia, id, { item }),
    buscarStatusNuvem: (filtros) => buscarStatusNuvem(filtros),
    registrarAgendamentoNuvemLocal: (item, registro, agendadoPara) =>
      registrarAgendamentoNuvemLocal(db, item, registro, agendadoPara),
  })
  const server = createAppServer(port)
  server.on('error', (err) => {
    console.error(err.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`))
  return server
}

const runCli = createCliRunner({
  DECISIONS,
  acquireProductionLock,
  addDaysIso,
  addAgentQuestion,
  archiveOldAutomationChats,
  baixarReferenciaUrl,
  cancelarNaNuvem,
  captureEnvConversationId,
  changeState,
  cloudSchedulingEnabled,
  completeWeeklyDay,
  consultarCatalogo,
  db,
  days,
  enviosDir,
  getConfig,
  getItem,
  getProductionLock,
  getVideoCapability,
  insist,
  listItems,
  loadEnv,
  localDateTime,
  lotsDir,
  publicarNoInstagram,
  recordQa,
  registrarAgendamentoNuvemLocal,
  releaseProductionLock,
  renderBatch,
  renderReelFromManifest,
  resolveNextTargetDay,
  root,
  serve,
  testarConexoes,
  updateStationActivity,
})

if (require.main === module) {
  runCli().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
}

module.exports = {
  buildSnapshot,
  computeLotsSignature,
  createAppServer,
  db,
  enviosDir,
  lotsDir,
  resolveNextMissingDays,
  resolveNextTargetDay,
  serve,
}
