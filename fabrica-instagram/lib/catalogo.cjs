const fs = require('node:fs')
const path = require('node:path')
const { obterResumoMetricas } = require('./metricas.cjs')

const DEFAULT_SUPABASE_URL = 'https://igrkjxxtoltdsrlphiel.supabase.co'
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlncmtqeHh0b2x0ZHNybHBoaWVsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQxODkxMTcsImV4cCI6MjA3OTc2NTExN30.qkUxdieWJxIxuGG-m2Z6krv-6ziQ2nsRa7F861-zyos'

const WEEKLY_MATRIX = [
  {
    diaSemana: 0,
    sigla: 'Dom',
    nome: 'Domingo',
    feedObrigatorio: false,
    pecas: [
      { id: 'A', formato: 'Story', horario: '11:30', papel: 'Story leve de almoço / conversa no Direct (sem preço)' },
      { id: 'B', formato: 'Story', horario: '18:30', papel: 'Story oferta 10% OFF (curta ou responda para garantir)' },
    ],
    objetivoAlgoritmo: 'Conversa de domingo + pedidos sem spam de feed',
  },
  {
    diaSemana: 1,
    sigla: 'Seg',
    nome: 'Segunda',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Carrossel', horario: '18:30', papel: 'Carrossel "Verdade sem filtro / Erro comum" (4–5 slides, sem preço)' },
      { id: 'B', formato: 'Story', horario: '12:00', papel: 'Story teaser de provocação/conversa no Direct' },
    ],
    objetivoAlgoritmo: 'Parar o scroll + salvamentos e envios no Direct',
  },
  {
    diaSemana: 2,
    sigla: 'Ter',
    nome: 'Terça',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Feed', horario: '18:30', papel: 'Feed curadoria de amigo ("Se você gosta de X, prova esse Y", sem preço)' },
      { id: 'B', formato: 'Story', horario: '12:30', papel: 'Story oferta 10% OFF (curta ou responda para garantir)' },
    ],
    objetivoAlgoritmo: 'Curiosidade + desejo pelo rótulo + venda no Story',
  },
  {
    diaSemana: 3,
    sigla: 'Qua',
    nome: 'Quarta',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Carrossel', horario: '18:30', papel: 'Carrossel "Comida real + Vinho real" (pizza, churrasco, massa, queijo — sem preço)' },
      { id: 'B', formato: 'Story', horario: '19:30', papel: 'Story oferta 10% OFF do vinho da mesa (curta ou responda para garantir)' },
    ],
    objetivoAlgoritmo: 'Desejo imediato + envios no Direct + conversão',
  },
  {
    diaSemana: 4,
    sigla: 'Qui',
    nome: 'Quinta',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Feed', horario: '18:30', papel: 'Feed opinião direta / provocação leve de mesa (sem preço)' },
      { id: 'B', formato: 'Story', horario: '12:30', papel: 'Story bate-papo rápido convidando a responder no Direct' },
    ],
    objetivoAlgoritmo: 'Comentários, alcance orgânico e retenção',
  },
  {
    diaSemana: 5,
    sigla: 'Sex',
    nome: 'Sexta',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Carrossel', horario: '17:30', papel: 'Carrossel "O que levar hoje: guia de fim de semana por ocasião" (sem preço)' },
      { id: 'B', formato: 'Story', horario: '19:00', papel: 'Story oferta de sexta 10% OFF (curta ou responda para garantir)' },
    ],
    objetivoAlgoritmo: 'Salvamentos + intenção de compra no pico de sexta',
  },
  {
    diaSemana: 6,
    sigla: 'Sáb',
    nome: 'Sábado',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Feed', horario: '11:30', papel: 'Feed cena viva pronta pra abrir (comida apetitosa / mão servindo / varanda — sem preço)' },
      { id: 'B', formato: 'Story', horario: '16:30', papel: 'Story oferta de sábado 10% OFF (curta ou responda para garantir)' },
    ],
    objetivoAlgoritmo: 'Desejo imediato + conversão no sábado',
  },
]

function calcularPrecoStory10Off(precoUnidade) {
  const n = Number(precoUnidade)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n * 0.9 * 100) / 100
}

function formatBrl(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return null
  return 'R$ ' + n.toFixed(2).replace('.', ',')
}

function slugifyWine(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function gradeSemanalParaData(diaISO) {
  const date = diaISO ? new Date(diaISO + 'T12:00:00-04:00') : new Date()
  const idx = Number.isNaN(date.getTime()) ? new Date().getDay() : date.getDay()
  return WEEKLY_MATRIX[idx]
}

function listarAcervoLocal(rootDir) {
  const garrafasDir = path.join(rootDir, 'acervo', 'garrafas')
  const cenariosDir = path.join(rootDir, 'acervo', 'cenarios')
  const garrafas = new Map()
  if (fs.existsSync(garrafasDir)) {
    for (const entry of fs.readdirSync(garrafasDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const dir = path.join(garrafasDir, entry.name)
      const files = fs.readdirSync(dir)
      const img = files.find((f) => /^referencia\.(png|jpe?g|webp)$/i.test(f))
      const fichaFile = files.find((f) => f === 'ficha.json')
      let ficha = null
      if (fichaFile) {
        try {
          ficha = JSON.parse(fs.readFileSync(path.join(dir, fichaFile), 'utf8'))
        } catch {}
      }
      garrafas.set(entry.name, {
        slug: entry.name,
        temFotoLocal: Boolean(img),
        caminhoFoto: img ? path.join(dir, img) : null,
        temFicha: Boolean(ficha),
        ficha,
      })
    }
  }
  const cenarios = fs.existsSync(cenariosDir)
    ? fs
        .readdirSync(cenariosDir)
        .filter((f) => /\.(png|jpe?g)$/i.test(f))
        .sort()
        .map((f) => ({ arquivo: f, caminho: path.join(cenariosDir, f) }))
    : []
  return { garrafas, cenarios }
}

async function fetchVinhosSupabase() {
  const url = (process.env.VINHEDO_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '')
  const key = process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY || process.env.VINHEDO_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY
  const endpoint = `${url}/rest/v1/vinhos?select=id,nome,estoque,ativo,tipo_vinho,uva,preco_unidade&ativo=eq.true&estoque=gt.0&order=nome.asc`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(endpoint, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    })
    if (!res.ok) {
      return { ok: false, fonte: 'supabase', erro: `HTTP ${res.status}`, vinhos: [] }
    }
    const data = await res.json()
    return { ok: true, fonte: 'supabase', vinhos: Array.isArray(data) ? data : [] }
  } catch (err) {
    return { ok: false, fonte: 'supabase', erro: err.message, vinhos: [] }
  } finally {
    clearTimeout(timer)
  }
}

async function consultarCatalogo(rootDir, db, diaAlvo = null) {
  const acervo = listarAcervoLocal(rootDir)
  const cachePath = path.join(rootDir, 'acervo', 'catalogo-cache.json')
  let supa = await fetchVinhosSupabase()

  if (supa.ok && supa.vinhos.length) {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true })
    fs.writeFileSync(
      cachePath,
      JSON.stringify({ atualizadoEm: new Date().toISOString(), vinhos: supa.vinhos }, null, 2),
      'utf8'
    )
  } else if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'))
      supa = {
        ok: false,
        fonte: 'cache',
        erro: supa.erro || 'Usando cache local',
        atualizadoEm: cached.atualizadoEm,
        vinhos: Array.isArray(cached.vinhos) ? cached.vinhos : [],
      }
    } catch {}
  }

  const recentes = db
    ? db
        .prepare("SELECT DISTINCT LOWER(TRIM(vinho)) AS v FROM historico_editorial WHERE vinho IS NOT NULL AND dia >= date('now','-7 days')")
        .all()
        .map((r) => r.v)
    : []
  const usadosSet = new Set(recentes)

  const vinhos = supa.vinhos
    .filter((v) => String(v.nome || '').trim().toLowerCase() !== 'teste')
    .map((v) => {
    const slug = slugifyWine(v.nome)
    const matchLocal = acervo.garrafas.get(slug) || null
    const precoStory10Off = calcularPrecoStory10Off(v.preco_unidade)
    return {
      id: v.id,
      nome: v.nome,
      slug,
      estoque: v.estoque,
      tipo_vinho: v.tipo_vinho || null,
      uva: v.uva || null,
      preco_unidade: v.preco_unidade || null,
      preco_unidade_brl: formatBrl(v.preco_unidade),
      preco_story_10off: precoStory10Off,
      preco_story_10off_brl: formatBrl(precoStory10Off),
      temFotoLocal: Boolean(matchLocal?.temFotoLocal),
      caminhoFoto: matchLocal?.caminhoFoto || null,
      temFichaGoogle: Boolean(matchLocal?.temFicha),
      usadoNosUltimos7Dias: usadosSet.has(String(v.nome || '').trim().toLowerCase()),
    }
  })

  const resumoMetricas = await obterResumoMetricas().catch(() => null)

  return {
    fonte: supa.fonte,
    supabaseOnline: supa.ok,
    erroSupabase: supa.ok ? null : supa.erro || null,
    totalVinhos: vinhos.length,
    comFotoLocal: vinhos.filter((v) => v.temFotoLocal).length,
    cenariosDisponiveis: acervo.cenarios,
    gradeHoje: gradeSemanalParaData(diaAlvo),
    gradeSemanal: WEEKLY_MATRIX,
    desempenhoRecente:
      resumoMetricas && resumoMetricas.totalPosts > 0
        ? {
            totalPosts: resumoMetricas.totalPosts,
            mediaLikes: resumoMetricas.mediaLikes,
            mediaComentarios: resumoMetricas.mediaComentarios,
            mediaAlcance: resumoMetricas.mediaAlcance,
            insightsDisponivel: resumoMetricas.insightsDisponivel,
            porFormato: resumoMetricas.porFormato,
            melhoresVinhos: resumoMetricas.melhoresVinhos,
            topPosts: resumoMetricas.topPosts,
          }
        : null,
    vinhos,
  }
}

module.exports = {
  DEFAULT_SUPABASE_URL,
  WEEKLY_MATRIX,
  calcularPrecoStory10Off,
  consultarCatalogo,
  fetchVinhosSupabase,
  formatBrl,
  gradeSemanalParaData,
  listarAcervoLocal,
  slugifyWine,
}
