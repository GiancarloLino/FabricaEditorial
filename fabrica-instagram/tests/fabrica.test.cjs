const { describe, it, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vinhedo-fabrica-test-'))
const tempDb = path.join(tempRoot, 'fabrica.sqlite')
process.env.FABRICA_DB_PATH = tempDb

const { openDb, getConfig, setConfig } = require('../lib/db.cjs')
const {
  readAgentDocs,
  writeAgentDoc,
  updateStationActivity,
  getStationsState,
  getRecentLogs,
} = require('../lib/agentes.cjs')
const { getItem, changeState, recordQa, listItems } = require('../lib/lotes.cjs')
const { renderBatch } = require('../lib/compositor.cjs')
const { getIntegrationHealth, publicarNoInstagram, testarConexoes } = require('../lib/publicador.cjs')
const { acompanhar } = require('../despacho.cjs')
const { gradeSemanalParaData, slugifyWine } = require('../lib/catalogo.cjs')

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
})
