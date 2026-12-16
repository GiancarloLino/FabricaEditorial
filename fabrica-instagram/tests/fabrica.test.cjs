const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vinhedo-fabrica-test-'))
const tempDb = path.join(tempRoot, 'fabrica.sqlite')
process.env.FABRICA_DB_PATH = tempDb
process.env.FABRICA_DISABLE_CLOUD = '1'

const {
  openDb,
  getConfig,
  setConfig,
  acquireProductionLock,
  releaseProductionLock,
  getProductionLock,
  enqueueWeeklyDays,
  getWeeklyQueue,
  claimNextWeeklyDay,
  completeWeeklyDay,
  cancelWeeklyQueue,
} = require('../lib/db.cjs')
const {
  readAgentDocs,
  writeAgentDoc,
  updateStationActivity,
  getStationsState,
  getRecentLogs,
  addAgentQuestion,
  getStationMessages,
} = require('../lib/agentes.cjs')
const { getItem, changeState, recordQa, listItems, updatePieceFields, days } = require('../lib/lotes.cjs')
const { renderBatch, buildSlideHtml } = require('../lib/compositor.cjs')
const { getVideoCapability, validateReelManifest } = require('../lib/video.cjs')
const { parseFlags, help: cliHelp } = require('../lib/cli.cjs')
const { execFileSync } = require('node:child_process')
const { fetchWithRetry, getIntegrationHealth, makeStageError, publicarNoInstagram, testarConexoes } = require('../lib/publicador.cjs')
const { salvarReferenciaUpload, findReferenceImage, listarGarrafasComPreview } = require('../lib/garrafas.cjs')
const { acompanhar, archiveOldAutomationChats } = require('../despacho.cjs')
const { calcularPrecoStory10Off, formatBrl, gradeSemanalParaData, slugifyWine } = require('../lib/catalogo.cjs')
const {
  obterResumoMetricas,
  resumirMetricas,
} = require('../lib/metricas.cjs')
const {
  agendarNaNuvem,
  atualizarAgendamentoNaNuvem,
  cancelarNaNuvem,
  cloudSchedulingEnabled,
  listarAlertasNuvem,
  marcarAlertaLidoNaNuvem,
  registrarAgendamentoNuvemLocal,
  toCampoGrandeIso,
} = require('../lib/nuvem.cjs')

const fabricaRoot = path.resolve(__dirname, '..')

describe('Fábrica Editorial Vinhedo Virtual — Testes Automatizados', () => {
  const db = openDb(fabricaRoot)
  const testLotsDir = path.join(tempRoot, 'lotes')
  const testEnviosDir = path.join(tempRoot, 'envios')

  before(() => {
    fs.mkdirSync(testLotsDir, { recursive: true })
    fs.mkdirSync(testEnviosDir, { recursive: true })
  })

  after(() => {
    try { db.close() } catch {}
    try {
      const painel = require.cache[require.resolve('../painel.cjs')]
      if (painel?.exports?.db) painel.exports.db.close()
    } catch {}
    try { fs.rmSync(tempRoot, { recursive: true, force: true }) } catch {}
  })

  it('inicializa as 5 estações (com 03-video em standby) e config padrão', () => {
    const stations = getStationsState(db)
    assert.equal(stations.length, 5)
    const video = stations.find((s) => s.id === '03-video')
    assert.equal(video.status, 'standby')
    assert.equal(video.ativo, false)

    const cfg = getConfig(db)
    assert.equal(cfg.modo_operacao, 'homologacao')
    assert.equal(cfg.pausada, 'false')

    const updated = setConfig(db, 'modo_operacao', 'autopilot')
    assert.equal(updated.modo_operacao, 'autopilot')
    setConfig(db, 'modo_operacao', 'homologacao')
  })

  it('lê PROMPT/SKILL/APRENDIZADOS dos agentes e bloqueia path traversal', () => {
    const docs = readAgentDocs(fabricaRoot, '01-pauta')
    assert.ok(docs.prompt.length > 40)
    assert.ok(docs.skill.length > 40)
    assert.ok(docs.aprendizados.length > 20)

    assert.throws(() => readAgentDocs(fabricaRoot, '../etc'), /Estação desconhecida/)
    assert.throws(() => writeAgentDoc(fabricaRoot, '01-pauta', 'invalido', 'x'), /Tipo de documento inválido/)
  })

  it('registra telemetria de estação e grava log em execucoes_log', () => {
    const st = updateStationActivity(db, '01-pauta', {
      status: 'trabalhando',
      tarefa: 'Consultando estoque no Supabase',
      diaAtual: '2099-12-05',
      pecaAtual: 'A',
      progresso: 45,
    })
    assert.equal(st.progresso, 45)
    const logs = getRecentLogs(db, '01-pauta', 5)
    assert.ok(logs.some((l) => l.mensagem.includes('Supabase')))
  })

  it('compõe JPEG real 1080x1350 (Carrossel) e 1080x1920 (Story) via compositor.cjs', () => {
    const baseImg = path.join(fabricaRoot, 'acervo', 'cenarios', '04-varanda-luz-neutra.png')
    assert.ok(fs.existsSync(baseImg), 'Cenário base deve existir no acervo')

    const slide1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    const slide2 = path.join(tempRoot, 'out', 'A-slide-02.jpg')
    const story = path.join(tempRoot, 'out', 'B-story.jpg')

    const rendered = renderBatch([
      {
        saida: slide1,
        formato: 'Carrossel',
        layout: 'capa_editorial',
        imagem: baseImg,
        kicker: 'Guia prático',
        titulo: 'Vinho seco não é vinho ácido',
        texto: 'Entenda em 30 segundos como escolher sem errar.',
        slideNum: 1,
        totalSlides: 2,
      },
      {
        saida: slide2,
        formato: 'Carrossel',
        layout: 'slide_comparativo',
        kicker: 'Comparativo',
        titulo: 'Seco vs. Suave na taça',
        esquerdaTitulo: 'Vinho Seco',
        esquerdaItens: ['Quase zero açúcar residual', 'Combina com comida'],
        direitaTitulo: 'Vinho Suave',
        direitaItens: ['Adocicado perceptível', 'Paladar mais macio'],
        slideNum: 2,
        totalSlides: 2,
      },
      {
        saida: story,
        formato: 'Story',
        layout: 'story_contemplativo',
        imagem: baseImg,
        kicker: 'Hoje em Campo Grande',
        titulo: 'Taça pronta para o fim de tarde',
        texto: 'Chame no WhatsApp para escolher o seu.',
      },
    ])

    assert.equal(rendered.length, 3)
    for (const r of rendered) {
      const buf = fs.readFileSync(r.saida)
      assert.equal(buf[0], 0xff)
      assert.equal(buf[1], 0xd8)
      assert.ok(buf.length > 10000)
    }
    assert.match(rendered[0].report, /1080x1350/)
    assert.match(rendered[2].report, /1080x1920/)
  })

  it('carrega Carrossel multi-slide, calcula hash determinístico, registra QA, reserva e simula dry-run da Meta', async () => {
    const day = '2099-12-06'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })

    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    const s2 = path.join(tempRoot, 'out', 'A-slide-02.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-slide-01.jpg'))
    fs.copyFileSync(s2, path.join(dayDir, 'A-slide-02.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Legenda teste de carrossel @vinhedovirtual\n18+ Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({
        conta: '@vinhedovirtual',
        pecas: {
          A: {
            formato: 'Carrossel',
            hora: '18:30',
            titulo: 'Guia prático de vinhos',
            vinho: 'Alamos Chardonnay',
            slides: ['A-slide-01.jpg', 'A-slide-02.jpg'],
          },
        },
      }),
      'utf8'
    )

    const item1 = getItem(db, testLotsDir, day, 'A')
    assert.equal(item1.formato, 'Carrossel')
    assert.equal(item1.totalSlides, 2)

    // Alterar slide 2 muda o hash de versão
    fs.appendFileSync(path.join(dayDir, 'A-slide-02.jpg'), Buffer.from([0x00]))
    const item2 = getItem(db, testLotsDir, day, 'A')
    assert.notEqual(item1.versao, item2.versao)

    // Restaura slide 2 válido
    fs.copyFileSync(s2, path.join(dayDir, 'A-slide-02.jpg'))
    const itemValid = getItem(db, testLotsDir, day, 'A')

    const qa = recordQa(db, testLotsDir, day, 'A', itemValid.versao, 'aprovado', 'Ortografia e contraste conferidos.')
    assert.equal(qa.qaStatus, 'aprovado')
    const itemWithQa = getItem(db, testLotsDir, day, 'A')
    assert.equal(itemWithQa.estado, 'pendente')
    assert.equal(itemWithQa.qaStatus, 'aprovado')

    const dec = changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', itemValid.versao, '')
    assert.equal(dec.estado, 'aprovado')

    const res = changeState(db, testLotsDir, testEnviosDir, 'reservar', day, 'A', itemValid.versao, 'agendar')
    assert.equal(res.estado, 'reservado')
    assert.equal(res.midias.length, 2)
    assert.ok(fs.existsSync(res.midias[0]))
    assert.ok(fs.existsSync(res.midias[1]))

    const dry = await publicarNoInstagram(res, { dryRun: true })
    assert.equal(dry.ok, true)
    assert.equal(dry.dryRun, true)
    assert.equal(dry.plan.tipo, 'CAROUSEL')
    assert.equal(dry.plan.passos.length, 4) // 2 children + parent + publish

    const listed = listItems(db, testLotsDir, day)
    assert.equal(listed.length, 1)
    assert.equal(listed[0].qaStatus, 'aprovado')
  })

  it('mapeia grade semanal variada e slug de vinhos corretamente', () => {
    assert.equal(slugifyWine('Luigi Bosca Insignia Chardonnay'), 'luigi-bosca-insignia-chardonnay')
    const seg = gradeSemanalParaData('2026-12-07') // Segunda
    assert.equal(seg.sigla, 'Seg')
    assert.equal(seg.pecas[0].formato, 'Carrossel')
    const ter = gradeSemanalParaData('2026-12-08') // Terça
    assert.equal(ter.pecas[0].formato, 'Feed')
  })

  it('servidor HTTP responde /, /api/estado, SSE /api/eventos e bloqueia Host inválido', async () => {
    const { createAppServer } = require('../painel.cjs')
    const server = createAppServer(0)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()

    try {
      const home = await fetch(`http://127.0.0.1:${port}/`)
      assert.equal(home.status, 200)
      const html = await home.text()
      assert.ok(html.includes('Fábrica editorial'))

      const estadoRes = await fetch(`http://127.0.0.1:${port}/api/estado`)
      assert.equal(estadoRes.status, 200)
      const estado = await estadoRes.json()
      assert.ok(estado.token)
      assert.equal(estado.estacoes.length, 5)

      // Host inválido retorna 403
      const badHost = await new Promise((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port, path: '/', headers: { Host: 'evil.local' } },
          (res) => resolve(res.statusCode)
        )
        req.on('error', reject)
        req.end()
      })
      assert.equal(badHost, 403)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('agendador segura peça aprovada futura e publica automaticamente quando chega o horário', async () => {
    const day = '2099-12-10'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Legenda agendada.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '11:30', titulo: 'Post agendado' } } }),
      'utf8'
    )

    const item = getItem(db, testLotsDir, day, 'A')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', item.versao, '')

    let fakeClock = ['2099-12-09', '21:00']
    let publishCalls = 0
    const handle = acompanhar(db, (d, id) => getItem(db, testLotsDir, d, id), {
      rootDir: fabricaRoot,
      intervalMs: 600000,
      nowClock: () => fakeClock,
      listItems: () => listItems(db, testLotsDir),
      changeState: (act, d, id, ver, val) => changeState(db, testLotsDir, testEnviosDir, act, d, id, ver, val),
      publicar: async () => {
        publishCalls += 1
        return { ok: true, publicacaoId: '1799999999999', permalink: 'https://www.instagram.com/p/TESTE123/' }
      },
    })
    clearInterval(handle.timer)

    await handle.verificar()
    assert.equal(publishCalls, 0)
    assert.equal(getItem(db, testLotsDir, day, 'A').estado, 'aprovado')

    fakeClock = ['2099-12-10', '11:30']
    await handle.verificar()
    assert.equal(publishCalls, 1)
    const afterPub = getItem(db, testLotsDir, day, 'A')
    assert.equal(afterPub.estado, 'publicado')
    assert.equal(afterPub.permalink, 'https://www.instagram.com/p/TESTE123/')
  })

  it('testarConexoes retorna diagnóstico limpo quando credenciais estão ausentes', async () => {
    const prevSvc = process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY
    const prevIg = process.env.META_IG_USER_ID
    const prevTok = process.env.META_ACCESS_TOKEN
    delete process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY
    delete process.env.META_IG_USER_ID
    delete process.env.META_ACCESS_TOKEN

    try {
      const diag = await testarConexoes()
      assert.equal(diag.ok, false)
      assert.equal(diag.supabase.ok, false)
      assert.equal(diag.meta.ok, false)
      assert.match(diag.supabase.mensagem, /SERVICE_ROLE/)
      assert.match(diag.meta.mensagem, /META_IG_USER_ID/)
    } finally {
      if (prevSvc !== undefined) process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY = prevSvc
      if (prevIg !== undefined) process.env.META_IG_USER_ID = prevIg
      if (prevTok !== undefined) process.env.META_ACCESS_TOKEN = prevTok
    }
  })

  it('monitor SQLite emite SSE sync cross-process automaticamente ao alterar estação', async () => {
    const painel = require('../painel.cjs')
    const server = painel.createAppServer(0, { watchIntervalMs: 120 })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()

    const ctrl = new AbortController()
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/eventos`, { signal: ctrl.signal })
      assert.equal(res.status, 200)
      const reader = res.body.getReader()
      const dec = new TextDecoder()

      // Lê evento init
      let buffer = ''
      while (!buffer.includes('\n\n')) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += dec.decode(chunk.value, { stream: true })
      }
      assert.ok(buffer.includes('"tipo":"init"'))

      // Simula processo externo escrevendo direto no mesmo SQLite (sem passar pelo bus do servidor)
      const extDb = openDb(fabricaRoot)
      try {
        extDb
          .prepare('INSERT OR REPLACE INTO atividade_agentes (estacao, status, tarefa, pecaAtual, diaAtual, progresso, atualizadoEm) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run('02-fotografia-carrossel', 'trabalhando', 'Progresso externo 77%', 'A', '2099-12-11', 77, new Date().toISOString())
      } finally {
        extDb.close()
      }

      const deadline = Date.now() + 2500
      let syncEvent = ''
      while (Date.now() < deadline && !syncEvent.includes('"tipo":"sync"')) {
        const chunk = await reader.read()
        if (chunk.done) break
        syncEvent += dec.decode(chunk.value, { stream: true })
      }
      assert.ok(syncEvent.includes('"tipo":"sync"'), 'Deve emitir evento sync automaticamente')
      assert.ok(syncEvent.includes('Progresso externo 77%'))
    } finally {
      ctrl.abort()
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('trava producao_lock bloqueia disparo concorrente (409) e escolhe próximo dia alvo', async () => {
    const painel = require('../painel.cjs')
    const nextDay = painel.resolveNextTargetDay(['2099-12-01', '21:00'])
    assert.equal(nextDay, '2099-12-02')

    releaseProductionLock(painel.db)
    const server = painel.createAppServer(0, {
      disparar: async () => ({ modo: 'mock', conversationId: 'conv-123' }),
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()

    try {
      const estado = await (await fetch(`http://127.0.0.1:${port}/api/estado`)).json()
      const first = await fetch(`http://127.0.0.1:${port}/api/executar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
        body: JSON.stringify({ token: estado.token, acao: 'produzir-lote' }),
      })
      assert.equal(first.status, 200)
      assert.ok(getProductionLock(painel.db))

      const second = await fetch(`http://127.0.0.1:${port}/api/executar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
        body: JSON.stringify({ token: estado.token, acao: 'produzir-lote' }),
      })
      assert.equal(second.status, 409)
    } finally {
      releaseProductionLock(painel.db)
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('perguntas e respostas no bonequinho atualizam mensagens_agentes e reativam estação', async () => {
    const painel = require('../painel.cjs')
    const q = addAgentQuestion(painel.db, '01-pauta', {
      mensagem: 'Qual vinho prefere para domingo?',
      dia: '2099-12-12',
      pecaId: 'A',
    })
    assert.equal(q.status, 'aberta')
    const before = getStationsState(painel.db).find((s) => s.id === '01-pauta')
    assert.equal(before.perguntasAbertas, 1)

    let dispatchedPrompt = ''
    const server = painel.createAppServer(0, {
      enviarResposta: async (opts) => {
        dispatchedPrompt = opts.mensagem
        return { modo: 'send-message', conversationId: 'conv-unica' }
      },
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()

    try {
      const estado = await (await fetch(`http://127.0.0.1:${port}/api/estado`)).json()
      const res = await fetch(`http://127.0.0.1:${port}/api/agentes/01-pauta/responder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
        body: JSON.stringify({ token: estado.token, mensagem: 'Use La Linda Rosé', questionId: q.id }),
      })
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.ok, true)
      assert.equal(dispatchedPrompt, 'Use La Linda Rosé')

      const after = getStationsState(painel.db).find((s) => s.id === '01-pauta')
      assert.equal(after.perguntasAbertas, 0)
      assert.equal(after.status, 'trabalhando')
      const msgs = getStationMessages(painel.db, '01-pauta', 10)
      assert.ok(msgs.some((m) => m.autor === 'usuario' && m.mensagem === 'Use La Linda Rosé'))
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('lib/garrafas.cjs valida upload PNG/JPEG, grava ficha e bloqueia slug/arquivo inválido', () => {
    const fakeAcervoRoot = path.join(tempRoot, 'acervo-test')
    const pngBase64 = fs.readFileSync(path.join(fabricaRoot, 'estudio.png')).subarray(0, 2048).toString('base64')
    const saved = salvarReferenciaUpload(fakeAcervoRoot, {
      slug: 'vinho-teste',
      nome: 'Vinho Teste',
      dataUrl: `data:image/png;base64,${pngBase64}`,
    })
    assert.equal(saved.ok, true)
    assert.ok(findReferenceImage(fakeAcervoRoot, 'vinho-teste'))

    const list = listarGarrafasComPreview(fakeAcervoRoot, [{ id: '1', nome: 'Vinho Teste', estoque: 5 }])
    assert.equal(list[0].temFotoLocal, true)
    assert.match(list[0].previewUrl, /^\/acervo\/garrafas\/vinho-teste/)

    assert.throws(
      () => salvarReferenciaUpload(fakeAcervoRoot, { slug: '../hack', dataUrl: `data:image/png;base64,${pngBase64}` }),
      /Slug de garrafa inválido/
    )
    assert.throws(
      () => salvarReferenciaUpload(fakeAcervoRoot, { slug: 'vinho-teste', dataUrl: 'data:image/png;base64,AAAA' }),
      /Tamanho da imagem inválido|Arquivo inválido/
    )
  })

  it('auto-encerra perguntas abertas ao concluir ou avançar de dia e via POST /api/agentes/:id/resolver', async () => {
    const painel = require('../painel.cjs')
    addAgentQuestion(painel.db, '02-fotografia-carrossel', {
      mensagem: 'Pergunta antiga de ontem',
      dia: '2099-12-10',
      pecaId: 'A',
    })
    assert.equal(getStationsState(painel.db).find((s) => s.id === '02-fotografia-carrossel').perguntasAbertas, 1)

    // Avançar para um dia mais novo deve encerrar a pergunta do dia anterior
    updateStationActivity(painel.db, '02-fotografia-carrossel', {
      status: 'trabalhando',
      tarefa: 'Produzindo lote novo',
      diaAtual: '2099-12-11',
      progresso: 40,
    })
    assert.equal(getStationsState(painel.db).find((s) => s.id === '02-fotografia-carrossel').perguntasAbertas, 0)

    // Nova pergunta encerrada ao atingir ocioso 100%
    addAgentQuestion(painel.db, '02-fotografia-carrossel', {
      mensagem: 'Pergunta do lote atual',
      dia: '2099-12-11',
      pecaId: 'A',
    })
    updateStationActivity(painel.db, '02-fotografia-carrossel', {
      status: 'ocioso',
      tarefa: 'Lote concluído',
      diaAtual: '2099-12-11',
      progresso: 100,
    })
    assert.equal(getStationsState(painel.db).find((s) => s.id === '02-fotografia-carrossel').perguntasAbertas, 0)

    // Encerramento manual via POST /api/agentes/:id/resolver
    addAgentQuestion(painel.db, '02-fotografia-carrossel', {
      mensagem: 'Pergunta para dispensar manualmente',
      dia: '2099-12-11',
      pecaId: 'B',
    })
    const server = painel.createAppServer(0)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    try {
      const estado = await (await fetch(`http://127.0.0.1:${port}/api/estado`)).json()
      const res = await fetch(`http://127.0.0.1:${port}/api/agentes/02-fotografia-carrossel/resolver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
        body: JSON.stringify({ token: estado.token }),
      })
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.ok, true)
      assert.equal(data.resolvidas, 1)
      const st = getStationsState(painel.db).find((s) => s.id === '02-fotografia-carrossel')
      assert.equal(st.perguntasAbertas, 0)
      assert.equal(st.status, 'ocioso')
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('prioriza lote ativo com pendências no snapshot e preserva dia escolhido no SSE sync', async () => {
    const painel = require('../painel.cjs')
    const d1 = '2099-12-20'
    const d2 = '2099-12-21'
    const dir1 = path.join(painel.lotsDir, d1)
    const dir2 = path.join(painel.lotsDir, d2)

    try {
      fs.mkdirSync(dir1, { recursive: true })
      fs.mkdirSync(dir2, { recursive: true })
      fs.writeFileSync(path.join(dir1, 'A-feed.jpg'), Buffer.from('jpeg-1'))
      fs.writeFileSync(path.join(dir1, 'A-legenda.txt'), 'Legenda 1')
      fs.writeFileSync(
        path.join(dir1, 'lote.json'),
        JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'Peca 1' } } })
      )
      fs.writeFileSync(path.join(dir2, 'A-feed.jpg'), Buffer.from('jpeg-2'))
      fs.writeFileSync(path.join(dir2, 'A-legenda.txt'), 'Legenda 2')
      fs.writeFileSync(
        path.join(dir2, 'lote.json'),
        JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'Peca 2' } } })
      )

      const item1 = getItem(painel.db, painel.lotsDir, d1, 'A')
      changeState(painel.db, painel.lotsDir, painel.enviosDir, 'aprovado', d1, 'A', item1.versao)

      const snapDefault = painel.buildSnapshot(null, false)
      const sum1 = snapDefault.lote.resumoDiasAtivos.find((r) => r.dia === d1)
      const sum2 = snapDefault.lote.resumoDiasAtivos.find((r) => r.dia === d2)
      assert.ok(sum1 && sum1.pendentes === 0 && sum1.aprovadas === 1)
      assert.ok(sum2 && sum2.pendentes === 1)
      assert.ok(snapDefault.lote.pendentesTotal >= 1)

      const firstActivePending = snapDefault.lote.resumoDiasAtivos.find((r) => r.pendentes > 0)
      assert.equal(snapDefault.lote.diaAtual, firstActivePending.dia)

      // Conectar SSE focado em d1 (mesmo já aprovado) e validar que sync mantém d1
      const server = painel.createAppServer(0, { watchIntervalMs: 80 })
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      const { port } = server.address()
      const ctrl = new AbortController()
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/eventos?dia=${d1}`, { signal: ctrl.signal })
        const reader = res.body.getReader()
        const dec = new TextDecoder()

        let initBuf = ''
        while (!initBuf.includes('\n\n')) {
          const chunk = await reader.read()
          if (chunk.done) break
          initBuf += dec.decode(chunk.value, { stream: true })
        }
        assert.ok(initBuf.includes(`"diaAtual":"${d1}"`))

        const extDb = openDb(fabricaRoot)
        try {
          extDb
            .prepare('INSERT OR REPLACE INTO atividade_agentes (estacao, status, tarefa, pecaAtual, diaAtual, progresso, atualizadoEm) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run('01-pauta', 'trabalhando', 'Sync preservando dia', 'A', d1, 33, new Date().toISOString())
        } finally {
          extDb.close()
        }

        const deadline = Date.now() + 2500
        let syncBuf = ''
        while (Date.now() < deadline && !syncBuf.includes('"tipo":"sync"')) {
          const chunk = await reader.read()
          if (chunk.done) break
          syncBuf += dec.decode(chunk.value, { stream: true })
        }
        assert.ok(syncBuf.includes('"tipo":"sync"'))
        assert.ok(syncBuf.includes(`"diaAtual":"${d1}"`), 'SSE sync deve preservar o dia selecionado pelo cliente')
      } finally {
        ctrl.abort()
        await new Promise((resolve) => server.close(resolve))
      }
    } finally {
      fs.rmSync(dir1, { recursive: true, force: true })
      fs.rmSync(dir2, { recursive: true, force: true })
    }
  })

  it('calcula 10% OFF nos Stories com precisão e renderiza capa_impacto, slide_lista e story_oferta', () => {
    assert.equal(calcularPrecoStory10Off(78), 70.2)
    assert.equal(formatBrl(70.2), 'R$ 70,20')
    assert.equal(calcularPrecoStory10Off(179.9), 161.91)
    assert.equal(formatBrl(179.9), 'R$ 179,90')
    assert.equal(formatBrl(161.91), 'R$ 161,91')
    assert.equal(calcularPrecoStory10Off(0), null)
    assert.equal(formatBrl('abc'), null)

    const outDir = path.join(tempRoot, 'out-v3')
    const baseImg = path.join(fabricaRoot, 'acervo', 'cenarios', '02-aparador-calicanto-base.png')
    const rendered = renderBatch([
      {
        saida: path.join(outDir, 'impacto.jpg'),
        formato: 'Feed',
        layout: 'capa_impacto',
        imagem: baseImg,
        titulo: 'Vai fazer carne hoje?',
        texto: 'Esquece o óbvio na hora de escolher.',
      },
      {
        saida: path.join(outDir, 'lista.jpg'),
        formato: 'Carrossel',
        layout: 'slide_lista',
        titulo: '3 escolhas sem erro',
        slideNum: 2,
        totalSlides: 4,
        itens: [
          { titulo: 'Churrasco', descricao: 'Tinto encorpado com acidez viva', destaque: 'Top 1' },
          { titulo: 'Pizza', descricao: 'Leve e frutado sem pesar' },
        ],
      },
      {
        saida: path.join(outDir, 'oferta.jpg'),
        formato: 'Story',
        layout: 'story_oferta',
        imagem: baseImg,
        selo: '10% OFF NO STORY',
        titulo: 'Angélica Zapata',
        texto: 'O tinto pra hoje.',
        precoDe: 'R$ 179,90',
        precoPor: 'R$ 161,91',
        cta: 'Curta ou responda este Story e garanta os 10% OFF',
      },
    ])

    assert.equal(rendered.length, 3)
    assert.equal(rendered[0].width, 1080)
    assert.equal(rendered[0].height, 1350)
    assert.equal(rendered[1].width, 1080)
    assert.equal(rendered[1].height, 1350)
    assert.equal(rendered[2].width, 1080)
    assert.equal(rendered[2].height, 1920)
    for (const r of rendered) {
      const hdr = fs.readFileSync(r.saida).subarray(0, 3)
      assert.deepEqual([...hdr], [0xff, 0xd8, 0xff])
    }
  })

  it('archiveOldAutomationChats mantém conversa mais nova/ativa e arquiva antigas ociosas', async () => {
    const archivedCalls = []
    const conversations = [
      { id: 'conv-old-idle', metadata: { createTime: '2026-12-06T00:00:00Z' }, state: { runState: 'RUN_STATE_IDLE', updateTime: '2026-12-06T00:20:00Z' } },
      { id: 'conv-newest', metadata: { createTime: '2026-12-12T18:00:00Z' }, state: { runState: 'RUN_STATE_IDLE', updateTime: '2026-12-12T18:06:00Z' } },
      { id: 'conv-running', metadata: { createTime: '2026-12-10T00:00:00Z' }, state: { runState: 'RUN_STATE_RUNNING', updateTime: '2026-12-10T00:05:00Z' } },
    ]
    const mockServer = http.createServer(async (req, res) => {
      const chunks = []
      for await (const ch of req) chunks.push(ch)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      res.writeHead(200, { 'Content-Type': 'application/json' })
      if (req.url === '/product.v1.ConversationService/ListConversations') {
        assert.equal(body.projectId, 'proj-123')
        res.end(JSON.stringify({ conversations }))
        return
      }
      if (req.url === '/product.v1.ConversationService/UpdateConversation') {
        archivedCalls.push(body)
        res.end(JSON.stringify({ conversation: { id: body.conversationId } }))
        return
      }
      res.end('{}')
    })
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve))
    const { port } = mockServer.address()
    try {
      const res = await archiveOldAutomationChats({
        lsAddress: `127.0.0.1:${port}`,
        csrf: 'test-csrf',
        projectId: 'proj-123',
      })
      assert.equal(res.ok, true)
      assert.equal(res.mantida, 'conv-newest')
      assert.deepEqual(res.arquivadas, ['conv-old-idle'])
      assert.equal(archivedCalls.length, 1)
      assert.deepEqual(archivedCalls[0], { conversationId: 'conv-old-idle', annotations: { archived: true } })
    } finally {
      await new Promise((resolve) => mockServer.close(resolve))
    }
  })

  it('toCampoGrandeIso e agendarNaNuvem / cancelarNaNuvem funcionam com idempotência e cleanup', async () => {
    assert.equal(toCampoGrandeIso('2026-12-14', '18:30'), '2026-12-14T18:30:00-04:00')
    assert.throws(() => toCampoGrandeIso('14-12-2026', '18:30'))
    assert.throws(() => toCampoGrandeIso('2026-12-14', '25:99'))
    assert.equal(cloudSchedulingEnabled({ FABRICA_DISABLE_CLOUD: '1', VINHEDO_SUPABASE_URL: 'https://x.supabase.co', VINHEDO_SUPABASE_SERVICE_ROLE_KEY: 'svc' }), false)
    assert.equal(cloudSchedulingEnabled({ VINHEDO_SUPABASE_URL: 'https://x.supabase.co', VINHEDO_SUPABASE_SERVICE_ROLE_KEY: 'svc' }), true)

    const day = '2099-12-11'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Legenda nuvem.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'Post Nuvem' } } }),
      'utf8'
    )

    const item = getItem(db, testLotsDir, day, 'A')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', item.versao, '')

    const fakeEnv = {
      VINHEDO_SUPABASE_URL: 'https://mock.supabase.co',
      VINHEDO_SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role',
    }
    const store = []
    let uploads = 0
    const cleaned = []

    const mockFetch = async (url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase()
      const parsedUrl = new URL(url)
      if (method === 'GET') {
        const diaParam = parsedUrl.searchParams.get('dia')
        const pecaParam = parsedUrl.searchParams.get('peca_id')
        const filtered = store.filter((r) => {
          if (diaParam && `eq.${r.dia}` !== diaParam) return false
          if (pecaParam && `eq.${r.peca_id}` !== pecaParam) return false
          return true
        })
        return new Response(JSON.stringify(filtered), { status: 200 })
      }
      if (method === 'POST') {
        const payload = JSON.parse(init.body)
        const row = { id: `uuid-${store.length + 1}`, ...payload }
        store.push(row)
        return new Response(JSON.stringify([row]), { status: 201 })
      }
      if (method === 'PATCH') {
        const patch = JSON.parse(init.body)
        const diaParam = parsedUrl.searchParams.get('dia')
        const pecaParam = parsedUrl.searchParams.get('peca_id')
        const estadoParam = parsedUrl.searchParams.get('estado')
        const updated = []
        for (const r of store) {
          if (diaParam && `eq.${r.dia}` !== diaParam) continue
          if (pecaParam && `eq.${r.peca_id}` !== pecaParam) continue
          if (estadoParam && `eq.${r.estado}` !== estadoParam) continue
          Object.assign(r, patch)
          updated.push(r)
        }
        return new Response(JSON.stringify(updated), { status: 200 })
      }
      return new Response('[]', { status: 200 })
    }

    const uploadFn = async (files, prefix) => {
      uploads += 1
      return files.map((f, idx) => ({
        objectName: `${prefix}/slide-${idx + 1}.jpg`,
        publicUrl: `https://mock.supabase.co/storage/v1/object/public/instagram-fabrica/${prefix}/slide-${idx + 1}.jpg`,
      }))
    }
    const cleanupFn = async (names) => {
      cleaned.push(...names)
    }

    const first = await agendarNaNuvem(db, testLotsDir, day, 'A', { env: fakeEnv, fetchImpl: mockFetch, uploadFn, cleanupFn })
    assert.equal(first.scheduled, true)
    assert.equal(uploads, 1)
    assert.equal(store.length, 1)
    assert.equal(store[0].agendado_para, '2099-12-11T18:30:00-04:00')

    const localAfter = getItem(db, testLotsDir, day, 'A')
    assert.equal(localAfter.estado, 'aprovado')
    assert.ok(String(localAfter.registroAgendamento || '').startsWith('Nuvem Supabase'))

    const second = await agendarNaNuvem(db, testLotsDir, day, 'A', { env: fakeEnv, fetchImpl: mockFetch, uploadFn, cleanupFn })
    assert.equal(second.alreadyScheduled, true)
    assert.equal(uploads, 1)

    const cancelRes = await cancelarNaNuvem(day, 'A', 'Ajuste solicitado', { env: fakeEnv, fetchImpl: mockFetch, cleanupFn })
    assert.equal(cancelRes.cancelled, 1)
    assert.equal(store[0].estado, 'cancelada')
    assert.equal(cleaned.length, 1)

    store[0].estado = 'publicando'
    await assert.rejects(
      () => cancelarNaNuvem(day, 'A', 'Tentativa concorrente', { env: fakeEnv, fetchImpl: mockFetch, cleanupFn }),
      /publicada na nuvem/i
    )
  })

  it('acompanhar sincroniza peça aprovada com a nuvem, evita duplicar localmente e concilia comprovante', async () => {
    const day = '2099-12-12'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Legenda nuvem sync.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '19:00', titulo: 'Sync Nuvem' } } }),
      'utf8'
    )

    const pastDay = '2099-12-09'
    const pastDayDir = path.join(testLotsDir, pastDay)
    fs.mkdirSync(pastDayDir, { recursive: true })
    fs.copyFileSync(s1, path.join(pastDayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(pastDayDir, 'A-legenda.txt'), 'Legenda passada.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(pastDayDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '10:00', titulo: 'Post Passado' } } }),
      'utf8'
    )
    const pastItem = getItem(db, testLotsDir, pastDay, 'A')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', pastDay, 'A', pastItem.versao, '')

    const item = getItem(db, testLotsDir, day, 'A')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', item.versao, '')

    const cloudDb = []
    let fakeClock = ['2099-12-12', '18:55']
    let localPublishCalls = 0
    const handle = acompanhar(db, (d, id) => getItem(db, testLotsDir, d, id), {
      rootDir: fabricaRoot,
      lotsDir: testLotsDir,
      intervalMs: 600000,
      nowClock: () => fakeClock,
      listItems: () => listItems(db, testLotsDir),
      changeState: (act, d, id, ver, val) => changeState(db, testLotsDir, testEnviosDir, act, d, id, ver, val),
      cloudEnabled: () => true,
      buscarStatusNuvem: async () => cloudDb,
      agendarNaNuvem: async (d, id, targetItem) => {
        cloudDb.push({
          dia: d,
          peca_id: id,
          versao: targetItem.versao,
          estado: 'agendada',
          agendado_para: toCampoGrandeIso(d, targetItem.hora),
        })
        const reg = `Nuvem Supabase · ${targetItem.hora} CG`
        registrarAgendamentoNuvemLocal(db, targetItem, reg, targetItem.hora)
        return { ok: true, scheduled: true, registro: reg, agendadoPara: targetItem.hora }
      },
      registrarAgendamentoNuvemLocal: (it, reg, para) => registrarAgendamentoNuvemLocal(db, it, reg, para),
      publicar: async () => {
        localPublishCalls += 1
        return { ok: true, publicacaoId: '999', permalink: 'https://www.instagram.com/p/LOCAL/' }
      },
    })
    clearInterval(handle.timer)

    await handle.verificar()
    assert.equal(localPublishCalls, 0)
    assert.equal(cloudDb.some((r) => r.dia === pastDay), false)
    const afterSync = getItem(db, testLotsDir, day, 'A')
    assert.equal(afterSync.estado, 'aprovado')
    assert.equal(afterSync.registroAgendamento, 'Nuvem Supabase · 19:00 CG')

    fakeClock = ['2099-12-12', '19:00']
    await handle.verificar()
    assert.equal(localPublishCalls, 0)

    const targetCloud = cloudDb.find((r) => r.dia === day && r.peca_id === 'A')
    assert.ok(targetCloud)
    targetCloud.estado = 'publicado'
    targetCloud.publicacao_id = '1800000000001'
    targetCloud.permalink = 'https://www.instagram.com/p/NUVEM_OK/'

    await handle.verificar()
    assert.equal(localPublishCalls, 0)
    const afterReceipt = getItem(db, testLotsDir, day, 'A')
    assert.equal(afterReceipt.estado, 'publicado')
    assert.equal(afterReceipt.permalink, 'https://www.instagram.com/p/NUVEM_OK/')
  })

  it('fetchWithRetry retenta falha transitória, detalha cause.code e bloqueia retry em media_publish', async () => {
    let calls = 0
    const okRes = await fetchWithRetry(
      'https://example.test/ok',
      { method: 'POST' },
      {
        stage: 'upload Storage',
        safeToRetry: true,
        retries: 2,
        backoffMs: [0, 0],
        fetchImpl: async () => {
          calls += 1
          if (calls < 3) {
            const err = new TypeError('fetch failed')
            err.cause = { code: 'ECONNRESET' }
            throw err
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 })
        },
      }
    )
    assert.equal(okRes.status, 200)
    assert.equal(calls, 3)

    let exhaustedCalls = 0
    await assert.rejects(
      () =>
        fetchWithRetry(
          'https://example.test/fail',
          { method: 'POST' },
          {
            stage: 'container',
            safeToRetry: true,
            retries: 1,
            backoffMs: [0],
            fetchImpl: async () => {
              exhaustedCalls += 1
              const err = new TypeError('fetch failed')
              err.cause = { code: 'ENOTFOUND' }
              throw err
            },
          }
        ),
      (err) => err.safeToRetry === true && /container: fetch failed \(ENOTFOUND\)/.test(err.message)
    )
    assert.equal(exhaustedCalls, 2)

    let publishCalls = 0
    await assert.rejects(
      () =>
        fetchWithRetry(
          'https://example.test/publish',
          { method: 'POST' },
          {
            stage: 'media_publish',
            safeToRetry: false,
            retries: 2,
            backoffMs: [0, 0],
            fetchImpl: async () => {
              publishCalls += 1
              const err = new TypeError('fetch failed')
              err.cause = { code: 'ETIMEDOUT' }
              throw err
            },
          }
        ),
      (err) => err.safeToRetry === false && /media_publish: fetch failed \(ETIMEDOUT\)/.test(err.message)
    )
    assert.equal(publishCalls, 1)
  })

  it('acompanhar reabre e retenta em erro safeToRetry=true, mas trava em incerto se erro vier de media_publish', async () => {
    const day = '2099-12-13'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Legenda retry seguro.\n18+ · Beba com moderação.', 'utf8')
    fs.copyFileSync(s1, path.join(dayDir, 'B-story.jpg'))
    fs.writeFileSync(path.join(dayDir, 'B-legenda.txt'), 'Legenda media_publish.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({
        conta: '@vinhedovirtual',
        pecas: {
          A: { formato: 'Feed', hora: '12:00', titulo: 'Retry Seguro' },
          B: { formato: 'Story', hora: '13:00', titulo: 'Sem Retry Publish' },
        },
      }),
      'utf8'
    )

    const itemA = getItem(db, testLotsDir, day, 'A')
    const itemB = getItem(db, testLotsDir, day, 'B')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', itemA.versao, '')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'B', itemB.versao, '')

    let attemptsA = 0
    let attemptsB = 0
    const handle = acompanhar(db, (d, id) => getItem(db, testLotsDir, d, id), {
      rootDir: fabricaRoot,
      lotsDir: testLotsDir,
      intervalMs: 600000,
      retryBackoffSec: 0,
      nowClock: () => [day, '13:05'],
      listItems: () => listItems(db, testLotsDir).filter((i) => i.dia === day),
      changeState: (act, d, id, ver, val) => changeState(db, testLotsDir, testEnviosDir, act, d, id, ver, val),
      cloudEnabled: () => false,
      publicar: async (reserva) => {
        if (reserva.id === 'A') {
          attemptsA += 1
          if (attemptsA === 1) {
            throw makeStageError('upload Storage: fetch failed (ECONNRESET)', { stage: 'upload', safeToRetry: true })
          }
          return { ok: true, publicacaoId: '1800000000010', permalink: 'https://www.instagram.com/p/RETRY_OK/' }
        }
        attemptsB += 1
        throw makeStageError('media_publish: fetch failed (ETIMEDOUT)', { stage: 'media_publish', safeToRetry: false })
      },
    })
    clearInterval(handle.timer)

    await handle.verificar()
    assert.equal(attemptsA, 1)
    assert.equal(getItem(db, testLotsDir, day, 'A').estado, 'aprovado')
    assert.equal(attemptsB, 1)
    assert.equal(getItem(db, testLotsDir, day, 'B').estado, 'incerto')

    await handle.verificar()
    assert.equal(attemptsA, 2)
    assert.equal(getItem(db, testLotsDir, day, 'A').estado, 'publicado')
    assert.equal(getItem(db, testLotsDir, day, 'A').permalink, 'https://www.instagram.com/p/RETRY_OK/')
    assert.equal(attemptsB, 1)
  })

  it('changeState recupera peça em incerto (confirmar e descartar expirada) e nuvem erro converte para incerto', async () => {
    const expiredDay = '2020-02-02'
    const expDir = path.join(testLotsDir, expiredDay)
    fs.mkdirSync(expDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(expDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(expDir, 'A-legenda.txt'), 'Recuperar.\n18+ · Beba com moderação.', 'utf8')
    fs.copyFileSync(s1, path.join(expDir, 'B-story.jpg'))
    fs.writeFileSync(path.join(expDir, 'B-legenda.txt'), 'Descartar.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(expDir, 'lote.json'),
      JSON.stringify({
        conta: '@vinhedovirtual',
        pecas: {
          A: { formato: 'Feed', hora: '10:00', titulo: 'Recuperar Expirada' },
          B: { formato: 'Story', hora: '11:00', titulo: 'Descartar Expirada' },
        },
      }),
      'utf8'
    )

    const expA = getItem(db, testLotsDir, expiredDay, 'A')
    const expB = getItem(db, testLotsDir, expiredDay, 'B')
    db.prepare("INSERT OR REPLACE INTO fila (dia,id,versao,estado,motivo,comprovante) VALUES (?,?,?,?,?,?)").run(
      expiredDay,
      'A',
      expA.versao,
      'incerto',
      'Falha antiga',
      ''
    )
    db.prepare("INSERT OR REPLACE INTO fila (dia,id,versao,estado,motivo,comprovante) VALUES (?,?,?,?,?,?)").run(
      expiredDay,
      'B',
      expB.versao,
      'incerto',
      'Falha antiga',
      ''
    )

    const reserva = changeState(db, testLotsDir, testEnviosDir, 'reservar', expiredDay, 'A', expA.versao, 'agora')
    assert.equal(reserva.estado, 'reservado')
    changeState(db, testLotsDir, testEnviosDir, 'confirmar', expiredDay, 'A', expA.versao, 'https://www.instagram.com/p/RECUP/')
    assert.equal(getItem(db, testLotsDir, expiredDay, 'A').estado, 'publicado')

    changeState(db, testLotsDir, testEnviosDir, 'descartado', expiredDay, 'B', expB.versao, 'Descartada após conferência')
    assert.equal(getItem(db, testLotsDir, expiredDay, 'B').estado, 'descartado')

    const cloudDay = '2099-12-14'
    const cDir = path.join(testLotsDir, cloudDay)
    fs.mkdirSync(cDir, { recursive: true })
    fs.copyFileSync(s1, path.join(cDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(cDir, 'A-legenda.txt'), 'Nuvem erro.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(cDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'Erro Nuvem' } } }),
      'utf8'
    )
    const cA = getItem(db, testLotsDir, cloudDay, 'A')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', cloudDay, 'A', cA.versao, '')

    const handle = acompanhar(db, (d, id) => getItem(db, testLotsDir, d, id), {
      rootDir: fabricaRoot,
      lotsDir: testLotsDir,
      intervalMs: 600000,
      nowClock: () => [cloudDay, '19:00'],
      listItems: () => listItems(db, testLotsDir).filter((i) => i.dia === cloudDay),
      changeState: (act, d, id, ver, val) => changeState(db, testLotsDir, testEnviosDir, act, d, id, ver, val),
      cloudEnabled: () => true,
      buscarStatusNuvem: async () => [{ dia: cloudDay, peca_id: 'A', versao: cA.versao, estado: 'erro', ultimo_erro: 'Meta 500 persistente' }],
      agendarNaNuvem: async () => {
        throw new Error('Não deve tentar reagendar')
      },
      registrarAgendamentoNuvemLocal: (it, reg, para) => registrarAgendamentoNuvemLocal(db, it, reg, para),
      publicar: async () => {
        throw new Error('Não deve publicar localmente após erro da nuvem')
      },
    })
    clearInterval(handle.timer)

    await handle.verificar()
    const afterCloudErr = getItem(db, testLotsDir, cloudDay, 'A')
    assert.equal(afterCloudErr.estado, 'incerto')
    assert.match(afterCloudErr.motivo, /Meta 500 persistente/)
  })

  it('updatePieceFields edita horário e legenda, recalcula versão e preserva QA e estado aprovado', () => {
    const day = '2099-12-26'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Legenda original.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'Inline Edit' } } }),
      'utf8'
    )

    const initial = getItem(db, testLotsDir, day, 'A')
    recordQa(db, testLotsDir, day, 'A', initial.versao, 'aprovado', 'QA visual validado')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', initial.versao, '')
    registrarAgendamentoNuvemLocal(db, initial, 'Nuvem Supabase · 18:30 CG', '18:30')

    const edited = updatePieceFields(db, testLotsDir, day, 'A', initial.versao, {
      hora: '19:45',
      legenda: 'Legenda editada no painel.\n18+ · Beba com moderação.',
    })
    assert.equal(edited.changed, true)
    assert.notEqual(edited.item.versao, initial.versao)
    assert.equal(edited.item.hora, '19:45')
    assert.equal(edited.item.legenda, 'Legenda editada no painel.\n18+ · Beba com moderação.')
    assert.equal(edited.item.estado, 'aprovado')
    assert.equal(edited.item.qaStatus, 'aprovado')
    assert.equal(edited.item.qaNotas, 'QA visual validado')
    assert.equal(edited.item.registroAgendamento, 'Nuvem Supabase · 19:45 CG')

    const unchanged = updatePieceFields(db, testLotsDir, day, 'A', edited.item.versao, {
      hora: '19:45',
      legenda: 'Legenda editada no painel.\n18+ · Beba com moderação.',
    })
    assert.equal(unchanged.changed, false)

    assert.throws(
      () => updatePieceFields(db, testLotsDir, day, 'A', edited.item.versao, { hora: '25:99' }),
      /Horário inválido/i
    )

    const expDay = '2020-03-03'
    const expDir = path.join(testLotsDir, expDay)
    fs.mkdirSync(expDir, { recursive: true })
    fs.copyFileSync(s1, path.join(expDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(expDir, 'A-legenda.txt'), 'Expirada.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(expDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '10:00', titulo: 'Passada' } } }),
      'utf8'
    )
    const expItem = getItem(db, testLotsDir, expDay, 'A')
    assert.throws(
      () => updatePieceFields(db, testLotsDir, expDay, 'A', expItem.versao, { hora: '11:00' }),
      /horário já passou/i
    )
  })

  it('atualizarAgendamentoNaNuvem faz PATCH sem reenviar imagens e bloqueia se estado for publicando', async () => {
    const day = '2099-12-27'
    const dayDir = path.join(testLotsDir, day)
    fs.mkdirSync(dayDir, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')
    fs.copyFileSync(s1, path.join(dayDir, 'A-feed.jpg'))
    fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Original nuvem.\n18+ · Beba com moderação.', 'utf8')
    fs.writeFileSync(
      path.join(dayDir, 'lote.json'),
      JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:00', titulo: 'Patch Nuvem' } } }),
      'utf8'
    )

    const before = getItem(db, testLotsDir, day, 'A')
    changeState(db, testLotsDir, testEnviosDir, 'aprovado', day, 'A', before.versao, '')

    const fakeEnv = {
      VINHEDO_SUPABASE_URL: 'https://mock.supabase.co',
      VINHEDO_SUPABASE_SERVICE_ROLE_KEY: 'mock-svc',
    }
    const cloudRows = [
      {
        id: 'row-patch-1',
        dia: day,
        peca_id: 'A',
        versao: before.versao,
        estado: 'agendada',
        agendado_para: toCampoGrandeIso(day, '18:00'),
        legenda: before.legenda,
      },
    ]
    let uploadCalls = 0
    let patchCalls = 0

    const mockFetch = async (url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase()
      if (method === 'GET') {
        return new Response(JSON.stringify(cloudRows), { status: 200 })
      }
      if (method === 'PATCH') {
        patchCalls += 1
        const body = JSON.parse(init.body)
        Object.assign(cloudRows[0], body)
        return new Response(JSON.stringify([cloudRows[0]]), { status: 200 })
      }
      return new Response('[]', { status: 200 })
    }

    const edited = updatePieceFields(db, testLotsDir, day, 'A', before.versao, {
      hora: '20:15',
      legenda: 'Legenda sincronizada sem reupload.\n18+ · Beba com moderação.',
    })
    const res = await atualizarAgendamentoNaNuvem(db, testLotsDir, day, 'A', edited.item, {
      env: fakeEnv,
      fetchImpl: mockFetch,
      uploadFn: async () => {
        uploadCalls += 1
        return []
      },
    })
    assert.equal(res.updated, true)
    assert.equal(uploadCalls, 0)
    assert.equal(patchCalls, 1)
    assert.equal(cloudRows[0].versao, edited.item.versao)
    assert.equal(cloudRows[0].agendado_para, '2099-12-27T20:15:00-04:00')
    assert.equal(cloudRows[0].legenda, 'Legenda sincronizada sem reupload.\n18+ · Beba com moderação.')

    cloudRows[0].estado = 'publicando'
    await assert.rejects(
      () => atualizarAgendamentoNaNuvem(db, testLotsDir, day, 'A', edited.item, { env: fakeEnv, fetchImpl: mockFetch }),
      /sendo publicada na nuvem/i
    )
  })

  it('POST /api/pecas/editar valida CSRF, recusa versão desatualizada e persiste alteração via HTTP', async () => {
    const painel = require('../painel.cjs')
    const day = '2099-12-28'
    const dayDir = path.join(painel.lotsDir, day)
    const server = painel.createAppServer(0)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()

    try {
      fs.mkdirSync(dayDir, { recursive: true })
      fs.copyFileSync(path.join(tempRoot, 'out', 'A-slide-01.jpg'), path.join(dayDir, 'A-feed.jpg'))
      fs.writeFileSync(path.join(dayDir, 'A-legenda.txt'), 'Antes HTTP.\n18+ · Beba com moderação.', 'utf8')
      fs.writeFileSync(
        path.join(dayDir, 'lote.json'),
        JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'HTTP Edit' } } }),
        'utf8'
      )
      const initial = getItem(painel.db, painel.lotsDir, day, 'A')

      const estRes = await fetch(`http://127.0.0.1:${port}/api/estado?dia=${day}`)
      const est = await estRes.json()

      const postHeaders = { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }

      const badCsrf = await fetch(`http://127.0.0.1:${port}/api/pecas/editar`, {
        method: 'POST',
        headers: postHeaders,
        body: JSON.stringify({ token: 'invalido', dia: day, id: 'A', versao: initial.versao, hora: '19:00' }),
      })
      assert.equal(badCsrf.status, 400)
      const badJson = await badCsrf.json()
      assert.match(badJson.error, /Token de segurança inválido/i)

      const okRes = await fetch(`http://127.0.0.1:${port}/api/pecas/editar`, {
        method: 'POST',
        headers: postHeaders,
        body: JSON.stringify({
          token: est.token,
          dia: day,
          id: 'A',
          versao: initial.versao,
          hora: '19:00',
          legenda: 'Depois HTTP.\n18+ · Beba com moderação.',
        }),
      })
      assert.equal(okRes.status, 200)
      const okJson = await okRes.json()
      assert.equal(okJson.ok, true)
      assert.equal(okJson.changed, true)
      assert.equal(okJson.item.hora, '19:00')
      assert.equal(okJson.item.legenda, 'Depois HTTP.\n18+ · Beba com moderação.')

      const staleRes = await fetch(`http://127.0.0.1:${port}/api/pecas/editar`, {
        method: 'POST',
        headers: postHeaders,
        body: JSON.stringify({ token: est.token, dia: day, id: 'A', versao: initial.versao, hora: '20:00' }),
      })
      assert.equal(staleRes.status, 400)
      const staleJson = await staleRes.json()
      assert.match(staleJson.error, /versão inválida/i)
    } finally {
      await new Promise((resolve) => server.close(resolve))
      try { fs.rmSync(dayDir, { recursive: true, force: true }) } catch {}
      try {
        painel.db.prepare('DELETE FROM fila WHERE dia=?').run(day)
        painel.db.prepare('DELETE FROM acompanhamento WHERE dia=?').run(day)
      } catch {}
    }
  })

  it('listarAlertasNuvem e marcarAlertaLidoNaNuvem gerenciam alertas e GET /api/alertas responde', async () => {
    const fakeEnv = {
      VINHEDO_SUPABASE_URL: 'https://mock.supabase.co',
      VINHEDO_SUPABASE_SERVICE_ROLE_KEY: 'mock-svc',
    }
    const alerts = [
      { id: 'al-1', tipo: 'erro_publicacao', severidade: 'critico', titulo: 'Erro X', mensagem: 'Detalhe', lido: false },
    ]
    const mockFetch = async (url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase()
      if (method === 'GET') {
        return new Response(JSON.stringify(alerts.filter((a) => !a.lido)), { status: 200 })
      }
      if (method === 'PATCH') {
        const body = JSON.parse(init.body)
        alerts[0].lido = body.lido
        return new Response(JSON.stringify([alerts[0]]), { status: 200 })
      }
      return new Response('[]', { status: 200 })
    }

    const list1 = await listarAlertasNuvem({ env: fakeEnv, fetchImpl: mockFetch })
    assert.equal(list1.length, 1)
    assert.equal(list1[0].id, 'al-1')

    await marcarAlertaLidoNaNuvem('al-1', { env: fakeEnv, fetchImpl: mockFetch })
    const list2 = await listarAlertasNuvem({ env: fakeEnv, fetchImpl: mockFetch })
    assert.equal(list2.length, 0)

    const painel = require('../painel.cjs')
    const server = painel.createAppServer(0)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/alertas`)
      assert.equal(res.status, 200)
      const json = await res.json()
      assert.equal(json.ok, true)
      assert.ok(Array.isArray(json.alertas))
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('testarConexoes extrai permissoes, followersCount e avisa se instagram_manage_insights faltar', async () => {
    const keys = ['VINHEDO_SUPABASE_URL', 'VINHEDO_SUPABASE_SERVICE_ROLE_KEY', 'META_IG_USER_ID', 'META_ACCESS_TOKEN']
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
    const origFetch = globalThis.fetch

    process.env.VINHEDO_SUPABASE_URL = 'https://mock.supabase.co'
    process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY = 'mock-svc'
    process.env.META_IG_USER_ID = '17841470644310895'
    process.env.META_ACCESS_TOKEN = 'mock-meta-token'

    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('/storage/v1/bucket/')) {
        return new Response(JSON.stringify({ id: 'instagram-fabrica', public: true }), { status: 200 })
      }
      if (u.includes('/me/permissions')) {
        return new Response(
          JSON.stringify({
            data: [
              { permission: 'instagram_basic', status: 'granted' },
              { permission: 'instagram_content_publish', status: 'granted' },
            ],
          }),
          { status: 200 }
        )
      }
      if (u.includes('graph.facebook.com')) {
        return new Response(
          JSON.stringify({ id: '17841470644310895', username: 'vinhedovirtual', followers_count: 1338, media_count: 91 }),
          { status: 200 }
        )
      }
      return new Response('{}', { status: 404 })
    }

    try {
      const out = await testarConexoes()
      assert.equal(out.ok, true)
      assert.equal(out.meta.followersCount, 1338)
      assert.equal(out.meta.mediaCount, 91)
      assert.equal(out.meta.temPublish, true)
      assert.equal(out.meta.temInsights, false)
      assert.deepEqual(out.meta.permissoes, ['instagram_basic', 'instagram_content_publish'])
      assert.ok(out.meta.avisos.some((a) => /instagram_manage_insights/i.test(a)))
    } finally {
      globalThis.fetch = origFetch
      for (const k of keys) {
        if (prev[k] === undefined) delete process.env[k]
        else process.env[k] = prev[k]
      }
    }
  })

  it('resumirMetricas ranqueia topPosts/formatos/vinhos e GET /api/metricas responde', async () => {
    const empty = resumirMetricas([])
    assert.equal(empty.totalPosts, 0)
    assert.equal(empty.mediaLikes, 0)
    assert.equal(empty.mediaComentarios, 0)

    const summary = resumirMetricas(
      [
        {
          publicacao_id: 'm1',
          formato: 'Carrossel',
          vinho: 'SAPO DE OTRO POZO',
          titulo: '4 erros',
          permalink: 'https://www.instagram.com/p/M1/',
          publicado_em: '2026-12-14T22:30:00Z',
          like_count: 20,
          comments_count: 5,
          reach: 450,
          saved: 8,
          shares: 2,
          insights_disponivel: true,
        },
        {
          publicacao_id: 'm2',
          formato: 'Feed',
          vinho: 'LA LINDA ROSÉ',
          titulo: 'Curadoria',
          permalink: 'https://www.instagram.com/p/M2/',
          publicado_em: '2026-12-13T22:30:00Z',
          like_count: 10,
          comments_count: 1,
          insights_disponivel: false,
        },
      ],
      { username: 'vinhedovirtual', followers_count: 1338, media_count: 91 }
    )

    assert.equal(summary.totalPosts, 2)
    assert.equal(summary.insightsDisponivel, true)
    assert.equal(summary.mediaLikes, 15)
    assert.equal(summary.mediaComentarios, 3)
    assert.equal(summary.mediaAlcance, 450)
    assert.equal(summary.topPosts[0].publicacao_id, 'm1')
    assert.equal(summary.porFormato[0].formato, 'Carrossel')
    assert.equal(summary.melhoresVinhos[0].vinho, 'SAPO DE OTRO POZO')

    const mockRes = await obterResumoMetricas({
      env: { VINHEDO_SUPABASE_URL: 'https://mock.supabase.co', VINHEDO_SUPABASE_SERVICE_ROLE_KEY: 'mock-svc' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify([{ publicacao_id: 'm1', formato: 'Feed', vinho: 'ALAMOS MALBEC', like_count: 12, comments_count: 2 }]),
          { status: 200 }
        ),
    })
    assert.equal(mockRes.ok, true)
    assert.equal(mockRes.totalPosts, 1)
    assert.equal(mockRes.melhoresVinhos[0].vinho, 'ALAMOS MALBEC')

    const painel = require('../painel.cjs')
    const server = painel.createAppServer(0)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/metricas`)
      assert.equal(res.status, 200)
      const json = await res.json()
      assert.ok(Array.isArray(json.topPosts))
      assert.ok(Array.isArray(json.porFormato))
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('fila_producao_semanal gerencia enfileiramento, claim, conclusão e cancelamento no SQLite', () => {
    try {
      const q1 = enqueueWeeklyDays(db, ['2099-01-10', '2099-01-11', '2099-01-10'])
      assert.equal(q1.ativa, true)
      assert.equal(q1.total, 2)
      assert.equal(q1.pendentes, 2)

      const claimed = claimNextWeeklyDay(db)
      assert.equal(claimed.dia, '2099-01-10')
      assert.equal(claimed.status, 'em_andamento')

      completeWeeklyDay(db, '2099-01-10', 'concluido')
      const mid = getWeeklyQueue(db)
      assert.equal(mid.concluidos, 1)
      assert.equal(mid.pendentes, 1)

      const canceled = cancelWeeklyQueue(db)
      assert.equal(canceled.cancelados, 1)
      assert.equal(canceled.fila.pendentes, 0)
      assert.equal(canceled.fila.ativa, false)

      assert.throws(() => enqueueWeeklyDays(db, ['data-invalida']), /Data inválida/)
    } finally {
      db.prepare('DELETE FROM fila_producao_semanal').run()
    }
  })

  it('resolveNextMissingDays pula dias completos/na fila e POST /api/produzir-semana + /cancelar operam via HTTP', async () => {
    const painel = require('../painel.cjs')
    const dispatched = []
    const server = painel.createAppServer(0, {
      disparar: async (opts) => {
        dispatched.push(opts)
        return { modo: 'mock', conversationId: 'conv-week-1', model: 'flash' }
      },
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()

    try {
      const missing3 = painel.resolveNextMissingDays(3, ['2099-02-01', '10:00'])
      assert.equal(missing3.length, 3)
      assert.deepEqual(missing3, ['2099-02-01', '2099-02-02', '2099-02-03'])

      const afterCutoff = painel.resolveNextMissingDays(2, ['2099-02-01', '19:00'])
      assert.deepEqual(afterCutoff, ['2099-02-02', '2099-02-03'])

      const estRes = await fetch(`http://127.0.0.1:${port}/api/estado`)
      const est = await estRes.json()
      const postHeaders = { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }

      const startRes = await fetch(`http://127.0.0.1:${port}/api/produzir-semana`, {
        method: 'POST',
        headers: postHeaders,
        body: JSON.stringify({ token: est.token, listaDias: ['2099-03-01', '2099-03-02', '2099-03-03'] }),
      })
      assert.equal(startRes.status, 200)
      const startJson = await startRes.json()
      assert.equal(startJson.ok, true)
      assert.deepEqual(startJson.diasAdicionados, ['2099-03-01', '2099-03-02', '2099-03-03'])
      assert.equal(startJson.fila.emAndamento, 1)
      assert.equal(startJson.fila.pendentes, 2)
      assert.equal(dispatched.length, 1)
      assert.equal(dispatched[0].payload.dia, '2099-03-01')

      const dupMissing = painel.resolveNextMissingDays(2, ['2099-03-01', '10:00'])
      assert.equal(dupMissing.includes('2099-03-01'), false)
      assert.equal(dupMissing.includes('2099-03-02'), false)

      const cancelRes = await fetch(`http://127.0.0.1:${port}/api/produzir-semana/cancelar`, {
        method: 'POST',
        headers: postHeaders,
        body: JSON.stringify({ token: est.token }),
      })
      assert.equal(cancelRes.status, 200)
      const cancelJson = await cancelRes.json()
      assert.equal(cancelJson.ok, true)
      assert.equal(cancelJson.cancelados, 2)
      assert.equal(cancelJson.fila.pendentes, 0)
    } finally {
      await new Promise((resolve) => server.close(resolve))
      try {
        releaseProductionLock(painel.db)
        painel.db.prepare('DELETE FROM fila_producao_semanal').run()
      } catch {}
    }
  })

  it('acompanhar avança fila semanal sequencialmente quando dia anterior completa >= 2 peças e lock é liberado', async () => {
    const day1 = '2099-04-01'
    const day2 = '2099-04-02'
    const dir1 = path.join(testLotsDir, day1)
    fs.mkdirSync(dir1, { recursive: true })
    const s1 = path.join(tempRoot, 'out', 'A-slide-01.jpg')

    try {
      enqueueWeeklyDays(db, [day1, day2])
      claimNextWeeklyDay(db)
      acquireProductionLock(db, { dia: day1, origem: 'fila-semanal', ttlSec: 900 })

      const sent = []
      const handle = acompanhar(db, (d, id) => getItem(db, testLotsDir, d, id), {
        rootDir: fabricaRoot,
        lotsDir: testLotsDir,
        intervalMs: 600000,
        nowClock: () => ['2099-03-20', '10:00'],
        listItems: () => [],
        listItemsForDay: (d) => (days(testLotsDir).includes(d) ? listItems(db, testLotsDir, d) : []),
        changeState: (act, d, id, ver, val) => changeState(db, testLotsDir, testEnviosDir, act, d, id, ver, val),
        cloudEnabled: () => false,
        enviar: async (tipo, titulo, payload) => {
          sent.push({ tipo, titulo, payload })
          return { modo: 'mock' }
        },
      })
      clearInterval(handle.timer)

      // Enquanto lock está ativo e day1 incompleto, day2 não dispara
      await handle.verificar()
      assert.equal(sent.length, 0)

      // Completa 2 peças de day1 e libera lock
      fs.copyFileSync(s1, path.join(dir1, 'A-feed.jpg'))
      fs.writeFileSync(path.join(dir1, 'A-legenda.txt'), 'Peça A.\n18+ · Beba com moderação.', 'utf8')
      fs.copyFileSync(s1, path.join(dir1, 'B-story.jpg'))
      fs.writeFileSync(path.join(dir1, 'B-legenda.txt'), 'Peça B.\n18+ · Beba com moderação.', 'utf8')
      fs.writeFileSync(
        path.join(dir1, 'lote.json'),
        JSON.stringify({ conta: '@vinhedovirtual', pecas: { A: { formato: 'Feed', hora: '18:30', titulo: 'P1' }, B: { formato: 'Story', hora: '12:30', titulo: 'P2' } } }),
        'utf8'
      )
      releaseProductionLock(db)

      await handle.verificar()
      assert.equal(sent.length, 1)
      assert.equal(sent[0].payload.dia, day2)
      const qAfter = getWeeklyQueue(db)
      const row1 = qAfter.dias.find((r) => r.dia === day1)
      const row2 = qAfter.dias.find((r) => r.dia === day2)
      assert.equal(row1.status, 'concluido')
      assert.equal(row2.status, 'em_andamento')
      assert.equal(getProductionLock(db)?.dia, day2)
    } finally {
      releaseProductionLock(db)
      db.prepare('DELETE FROM fila_producao_semanal').run()
    }
  })

  it('publicarNoInstagram suporta Reel MP4 válido em dry-run e rejeita MP4 corrompido', async () => {
    const validMp4 = path.join(tempRoot, 'reel-ok.mp4')
    const header = Buffer.alloc(256, 0)
    header.writeUInt32BE(24, 0)
    header.write('ftypisom', 4, 'ascii')
    fs.writeFileSync(validMp4, header)

    const badMp4 = path.join(tempRoot, 'reel-bad.mp4')
    fs.writeFileSync(badMp4, Buffer.alloc(256, 0x41))

    const dry = await publicarNoInstagram(
      {
        id: 'B',
        dia: '2099-05-01',
        versao: 'ver-reel-1',
        formato: 'Reel',
        legenda: 'Reel de degustação.\n18+ · Beba com moderação.',
        midias: [validMp4],
        midia: validMp4,
      },
      { dryRun: true }
    )
    assert.equal(dry.ok, true)
    assert.equal(dry.dryRun, true)
    assert.equal(dry.plan.tipo, 'REELS')
    assert.equal(dry.plan.passos[0].passo, 'reel_container')
    assert.equal(dry.plan.passos[0].payload.media_type, 'REELS')
    assert.equal(dry.plan.passos[0].payload.share_to_feed, 'true')

    await assert.rejects(
      () =>
        publicarNoInstagram(
          {
            id: 'B',
            dia: '2099-05-01',
            versao: 'ver-reel-2',
            formato: 'Reel',
            legenda: 'Inválido.\n18+ · Beba com moderação.',
            midias: [badMp4],
            midia: badMp4,
          },
          { dryRun: true }
        ),
      /MP4 inválido/i
    )
  })

  it('lib/video.cjs valida manifesto de 12-20s e getVideoCapability retorna estrutura', () => {
    const cap = getVideoCapability()
    assert.equal(typeof cap.ffmpegDisponivel, 'boolean')
    assert.equal(typeof cap.prontoParaReels, 'boolean')
    assert.ok(typeof cap.recomendacao === 'string' && cap.recomendacao.length > 10)

    const valid = validateReelManifest({
      saida: path.join(tempRoot, 'out', 'B-reel.mp4'),
      cenas: [
        { imagem: 'cena1.jpg', duracaoSeg: 5 },
        { imagem: 'cena2.jpg', duracaoSeg: 5 },
        { imagem: 'cena3.jpg', duracaoSeg: 5 },
      ],
    })
    assert.equal(valid.totalDuracao, 15)
    assert.equal(valid.largura, 1080)
    assert.equal(valid.altura, 1920)

    assert.throws(
      () =>
        validateReelManifest({
          saida: path.join(tempRoot, 'curto.mp4'),
          cenas: [
            { imagem: 'c1.jpg', duracaoSeg: 4 },
            { imagem: 'c2.jpg', duracaoSeg: 4 },
          ],
        }),
      /12s e 20s/i
    )
    assert.throws(
      () =>
        validateReelManifest({
          saida: path.join(tempRoot, 'longo.mp4'),
          cenas: [
            { imagem: 'c1.jpg', duracaoSeg: 8 },
            { imagem: 'c2.jpg', duracaoSeg: 8 },
            { imagem: 'c3.jpg', duracaoSeg: 8 },
          ],
        }),
      /12s e 20s/i
    )
  })

  it('toggle video_fase2 atualiza 03-video em getStationsState e CLI (lib/cli.cjs) responde ajuda e video-status', () => {
    try {
      setConfig(db, 'video_fase2', 'true')
      const activeStations = getStationsState(db)
      const videoOn = activeStations.find((s) => s.id === '03-video')
      assert.equal(videoOn.ativo, true)
      assert.equal(videoOn.status, 'ocioso')

      setConfig(db, 'video_fase2', 'false')
      const offStations = getStationsState(db)
      const videoOff = offStations.find((s) => s.id === '03-video')
      assert.equal(videoOff.ativo, false)
      assert.equal(videoOff.status, 'standby')

      assert.equal(parseFlags(['estacao', '03-video', '--progresso=50']).flags.progresso, '50')
      assert.match(cliHelp, /compor-reel/)

      const ajudaOut = execFileSync(process.execPath, ['painel.cjs', 'ajuda'], {
        cwd: fabricaRoot,
        encoding: 'utf8',
        env: { ...process.env, FABRICA_DB_PATH: tempDb },
      })
      assert.match(ajudaOut, /video-status/)

      const statusOut = execFileSync(process.execPath, ['painel.cjs', 'video-status'], {
        cwd: fabricaRoot,
        encoding: 'utf8',
        env: { ...process.env, FABRICA_DB_PATH: tempDb },
      })
      const parsed = JSON.parse(statusOut)
      assert.equal(parsed.video_fase2, false)
      assert.equal(typeof parsed.ffmpegDisponivel, 'boolean')
    } finally {
      setConfig(db, 'video_fase2', 'false')
    }
  })

  it('compositor v2 gera novos layouts de retenção, proximoGancho, ctaDestaque e suprime Deslize no último slide', () => {
    const baseImg = path.join(fabricaRoot, 'acervo', 'cenarios', '02-aparador-calicanto-base.png')
    const htmlCena = buildSlideHtml(
      {
        layout: 'slide_cena_impacto',
        imagem: baseImg,
        kicker: 'Na taça',
        numero: '02',
        titulo: 'Gelo no tinto não salva',
        texto: 'Só 15 minutos na porta da geladeira já mudam tudo.',
        slideNum: 2,
        totalSlides: 5,
        proximoGancho: 'O segredo tá no 4 →',
      },
      1080,
      1350
    )
    assert.match(htmlCena, /scene-tag/)
    assert.match(htmlCena, /scene-num/)
    assert.match(htmlCena, /zone-bottom-strong/)
    assert.match(htmlCena, /O segredo tá no 4 →/)
    assert.doesNotMatch(htmlCena, /Deslize →/)

    const htmlMito = buildSlideHtml(
      {
        layout: 'slide_mito_verdade',
        imagem: baseImg,
        kicker: 'Mito comum',
        titulo: 'Tinto não se bebe quente',
        mitoLabel: 'Erro clássico',
        mito: 'Abrir a 26 °C e achar que o vinho é pesado demais.',
        verdadeLabel: 'Na prática',
        verdade: 'Refrescar 15 min deixa a fruta viva e a taça macia.',
        slideNum: 2,
        totalSlides: 5,
        proximoGancho: 'A prova tá no 3 →',
      },
      1080,
      1350
    )
    assert.match(htmlMito, /mv-stack/)
    assert.match(htmlMito, /is-mito/)
    assert.match(htmlMito, /is-verdade/)
    assert.match(htmlMito, /mv-photo/)
    assert.match(htmlMito, /A prova tá no 3 →/)

    const htmlRev = buildSlideHtml(
      {
        layout: 'slide_revelacao',
        imagem: baseImg,
        selo: 'A VIRADA',
        titulo: 'O segredo nunca foi o preço',
        destaque: 'Cabernet Franc com frescor direto da taça',
        texto: 'Carne na brasa agradece na primeira garfada.',
        slideNum: 4,
        totalSlides: 5,
        proximoGancho: 'Me diz no próximo →',
      },
      1080,
      1350
    )
    assert.match(htmlRev, /reveal-selo/)
    assert.match(htmlRev, /reveal-highlight/)
    assert.match(htmlRev, /zone-reveal/)
    assert.match(htmlRev, /Me diz no próximo →/)

    const htmlCtaFinal = buildSlideHtml(
      {
        layout: 'slide_cta',
        imagem: baseImg,
        kicker: 'Sua vez',
        titulo: 'Qual abre no seu fim de semana?',
        texto: 'Responde abaixo que eu te ajudo a escolher sem erro.',
        ctaDestaque: 'Comente QUERO no post',
        slideNum: 5,
        totalSlides: 5,
      },
      1080,
      1350
    )
    assert.match(htmlCtaFinal, /cta-pill/)
    assert.match(htmlCtaFinal, /Comente QUERO no post/)
    assert.doesNotMatch(htmlCtaFinal, /Deslize →/)

    const htmlCompFinal = buildSlideHtml(
      {
        layout: 'slide_comparativo',
        titulo: 'Comparativo direto',
        esquerdaTitulo: 'Quente',
        esquerdaItens: ['Álcool sobressai'],
        direitaTitulo: 'No ponto',
        direitaItens: ['Fruta fresca'],
        slideNum: 5,
        totalSlides: 5,
      },
      1080,
      1350
    )
    assert.doesNotMatch(htmlCompFinal, /Deslize →/)

    const outDir = path.join(tempRoot, 'out-carrossel-v2')
    const rendered = renderBatch([
      {
        saida: path.join(outDir, '01-cena.jpg'),
        formato: 'Carrossel',
        layout: 'slide_cena_impacto',
        imagem: baseImg,
        kicker: 'Cena viva',
        numero: '03',
        titulo: 'Churrasco pede taça viva',
        texto: 'Temperatura certa acorda a garrafa.',
        slideNum: 3,
        totalSlides: 5,
        proximoGancho: 'A virada tá no 4 →',
      },
      {
        saida: path.join(outDir, '02-mito.jpg'),
        formato: 'Carrossel',
        layout: 'slide_mito_verdade',
        imagem: baseImg,
        kicker: 'Erro comum',
        titulo: 'Temperatura muda tudo',
        mito: 'Deixar a garrafa no calor antes de abrir.',
        verdade: '15 min na geladeira antes da brasa.',
        slideNum: 2,
        totalSlides: 5,
        proximoGancho: 'Olha a carne no 3 →',
      },
      {
        saida: path.join(outDir, '03-revelacao.jpg'),
        formato: 'Carrossel',
        layout: 'slide_revelacao',
        imagem: baseImg,
        selo: 'A VIRADA',
        titulo: 'O rótulo certo pro ponto da carne',
        destaque: 'Sem pesar depois do primeiro corte',
        slideNum: 4,
        totalSlides: 5,
        proximoGancho: 'Qual você escolhe? →',
      },
      {
        saida: path.join(outDir, '04-cta.jpg'),
        formato: 'Carrossel',
        layout: 'slide_cta',
        imagem: baseImg,
        kicker: 'Na mesa',
        titulo: 'Você esfria o tinto antes?',
        ctaDestaque: 'Responde SIM ou NÃO',
        slideNum: 5,
        totalSlides: 5,
      },
    ])

    assert.equal(rendered.length, 4)
    for (const r of rendered) {
      assert.equal(r.width, 1080)
      assert.equal(r.height, 1350)
      const hdr = fs.readFileSync(r.saida).subarray(0, 3)
      assert.deepEqual([...hdr], [0xff, 0xd8, 0xff])
    }
  })
})
