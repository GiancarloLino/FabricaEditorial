const fs = require('node:fs')
const path = require('node:path')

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
      { id: 'A', formato: 'Story', horario: '11:30', papel: 'Story leve de domingo / bastidor ou conversa no Direct' },
      { id: 'B', formato: 'Story', horario: '18:30', papel: 'Story de fechamento suave da semana' },
    ],
    objetivoAlgoritmo: 'Manter conta aquecida sem spam de feed',
  },
  {
    diaSemana: 1,
    sigla: 'Seg',
    nome: 'Segunda',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Carrossel', horario: '18:30', papel: 'Carrossel educativo (5–6 slides): dúvida prática de iniciante' },
      { id: 'B', formato: 'Story', horario: '12:00', papel: 'Story teaser da dúvida do dia' },
    ],
    objetivoAlgoritmo: 'Salvamentos + Envios no Direct (alcançar não seguidores)',
  },
  {
    diaSemana: 2,
    sigla: 'Ter',
    nome: 'Terça',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Feed', horario: '18:30', papel: 'Feed imagem única editorial: história/origem de 1 rótulo real' },
      { id: 'B', formato: 'Story', horario: '12:30', papel: 'Story detalhe contemplativo do rótulo ou cenário' },
    ],
    objetivoAlgoritmo: 'Desejo pelo produto + identidade de marca',
  },
  {
    diaSemana: 3,
    sigla: 'Qua',
    nome: 'Quarta',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Carrossel', horario: '18:30', papel: 'Carrossel harmonização/ocasião (5 slides): calor brasileiro e mesa real' },
      { id: 'B', formato: 'Story', horario: '19:30', papel: 'Story com chamada para o link da bio (WhatsApp)' },
    ],
    objetivoAlgoritmo: 'Envios no Direct + intenção de compra',
  },
  {
    diaSemana: 4,
    sigla: 'Qui',
    nome: 'Quinta',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Feed', horario: '18:30', papel: 'Feed mito vs. verdade ou dica visual direta em 3 segundos' },
      { id: 'B', formato: 'Story', horario: '12:30', papel: 'Story de conversa convidando a responder no Direct' },
    ],
    objetivoAlgoritmo: 'Curtidas por alcance + tempo de leitura',
  },
  {
    diaSemana: 5,
    sigla: 'Sex',
    nome: 'Sexta',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Carrossel', horario: '17:30', papel: 'Carrossel "Escolha do fim de semana" (4–5 slides): comparativo de rótulos em estoque' },
      { id: 'B', formato: 'Story', horario: '19:00', papel: 'Story de pedido para o fim de semana (link na bio)' },
    ],
    objetivoAlgoritmo: 'Conversão e vendas no pico do fim de semana',
  },
  {
    diaSemana: 6,
    sigla: 'Sáb',
    nome: 'Sábado',
    feedObrigatorio: true,
    pecas: [
      { id: 'A', formato: 'Feed', horario: '11:30', papel: 'Feed acolhedor de mesa/varanda pronto para abrir no fim de semana (envio Brasil)' },
      { id: 'B', formato: 'Story', horario: '16:30', papel: 'Story de pedido para o fim de semana (envio Brasil e entrega local)' },
    ],
    objetivoAlgoritmo: 'Conversão imediata de sábado',
  },
]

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
    return {
      id: v.id,
      nome: v.nome,
      slug,
      estoque: v.estoque,
      tipo_vinho: v.tipo_vinho || null,
      uva: v.uva || null,
      preco_unidade: v.preco_unidade || null,
      temFotoLocal: Boolean(matchLocal?.temFotoLocal),
      caminhoFoto: matchLocal?.caminhoFoto || null,
      temFichaGoogle: Boolean(matchLocal?.temFicha),
      usadoNosUltimos7Dias: usadosSet.has(String(v.nome || '').trim().toLowerCase()),
    }
  })

  return {
    fonte: supa.fonte,
    supabaseOnline: supa.ok,
    erroSupabase: supa.ok ? null : supa.erro || null,
    totalVinhos: vinhos.length,
    comFotoLocal: vinhos.filter((v) => v.temFotoLocal).length,
    cenariosDisponiveis: acervo.cenarios,
    gradeHoje: gradeSemanalParaData(diaAlvo),
    gradeSemanal: WEEKLY_MATRIX,
    vinhos,
  }
}

module.exports = {
  DEFAULT_SUPABASE_URL,
  WEEKLY_MATRIX,
  consultarCatalogo,
  fetchVinhosSupabase,
  gradeSemanalParaData,
  listarAcervoLocal,
  slugifyWine,
}
