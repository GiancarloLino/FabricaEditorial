const DEFAULT_GRAPH_VERSION = 'v26.0'

let cachedAccount = null

function getCloudConfig(env = process.env) {
  const url = String((env && env.VINHEDO_SUPABASE_URL) || '')
    .trim()
    .replace(/\/+$/, '')
  const serviceKey = String((env && env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY) || '').trim()
  const disabled = String((env && env.FABRICA_DISABLE_CLOUD) || '') === '1'
  return {
    url,
    serviceKey,
    enabled: !disabled && url.startsWith('https://') && Boolean(serviceKey),
  }
}

function normalizePermalink(raw) {
  return String(raw || '').trim().replace(/\/+$/, '').split('?')[0]
}

function inferFormatFromMediaType(mediaType) {
  const upper = String(mediaType || '').toUpperCase()
  if (upper === 'CAROUSEL_ALBUM') return 'Carrossel'
  if (upper === 'VIDEO' || upper === 'REELS') return 'Reel'
  return 'Feed'
}

function extractShortTitle(caption, fallback = 'Post Instagram') {
  const first = String(caption || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean)
  if (!first) return fallback
  return first.length > 90 ? `${first.slice(0, 87)}...` : first
}

function scorePost(row) {
  const likes = Number(row?.like_count || 0)
  const comments = Number(row?.comments_count || 0)
  const saved = Number(row?.saved || 0)
  const shares = Number(row?.shares || 0)
  return likes + comments * 3 + saved * 4 + shares * 4
}

/**
 * Resume métricas reais coletadas do Instagram em médias, ranking de posts, formatos e vinhos.
 */
function resumirMetricas(rows = [], conta = null) {
  const list = Array.isArray(rows) ? rows : []
  const totalPosts = list.length

  if (totalPosts === 0) {
    return {
      totalPosts: 0,
      insightsDisponivel: false,
      mediaLikes: 0,
      mediaComentarios: 0,
      mediaAlcance: null,
      topPosts: [],
      porFormato: [],
      melhoresVinhos: [],
      ultimaColetaEm: null,
      conta: conta || null,
    }
  }

  let sumLikes = 0
  let sumComments = 0
  let sumReach = 0
  let reachCount = 0
  let insightsDisponivel = false
  let ultimaColetaEm = null

  const byFormat = new Map()
  const byWine = new Map()

  const scored = list.map((r) => {
    const likes = Number(r?.like_count || 0)
    const comments = Number(r?.comments_count || 0)
    const reach = r?.reach !== null && r?.reach !== undefined ? Number(r.reach) : null
    const saved = r?.saved !== null && r?.saved !== undefined ? Number(r.saved) : null
    const shares = r?.shares !== null && r?.shares !== undefined ? Number(r.shares) : null
    const score = scorePost(r)

    sumLikes += likes
    sumComments += comments
    if (Number.isFinite(reach)) {
      sumReach += reach
      reachCount += 1
    }
    if (r?.insights_disponivel) insightsDisponivel = true

    const col = r?.coletado_em || r?.atualizado_em || null
    if (col && (!ultimaColetaEm || String(col) > String(ultimaColetaEm))) {
      ultimaColetaEm = col
    }

    const formato = String(r?.formato || inferFormatFromMediaType(r?.media_type))
    const fmtAcc = byFormat.get(formato) || { formato, posts: 0, likes: 0, comments: 0, reach: 0, reachCount: 0, score: 0 }
    fmtAcc.posts += 1
    fmtAcc.likes += likes
    fmtAcc.comments += comments
    fmtAcc.score += score
    if (Number.isFinite(reach)) {
      fmtAcc.reach += reach
      fmtAcc.reachCount += 1
    }
    byFormat.set(formato, fmtAcc)

    const vinho = String(r?.vinho || '').trim()
    if (vinho) {
      const wineAcc = byWine.get(vinho) || { vinho, posts: 0, likes: 0, comments: 0, score: 0 }
      wineAcc.posts += 1
      wineAcc.likes += likes
      wineAcc.comments += comments
      wineAcc.score += score
      byWine.set(vinho, wineAcc)
    }

    return {
      publicacao_id: r.publicacao_id,
      dia: r.dia || null,
      peca_id: r.peca_id || null,
      formato,
      vinho,
      titulo: r.titulo || formato,
      permalink: r.permalink || null,
      publicado_em: r.publicado_em || null,
      media_type: r.media_type || null,
      like_count: likes,
      comments_count: comments,
      reach,
      saved,
      shares,
      score,
    }
  })

  const topPosts = [...scored]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return String(b.publicado_em || '').localeCompare(String(a.publicado_em || ''))
    })
    .slice(0, 5)

  const porFormato = [...byFormat.values()]
    .map((f) => ({
      formato: f.formato,
      posts: f.posts,
      mediaLikes: Number((f.likes / f.posts).toFixed(1)),
      mediaComentarios: Number((f.comments / f.posts).toFixed(1)),
      mediaAlcance: f.reachCount ? Math.round(f.reach / f.reachCount) : null,
      scoreMedio: Number((f.score / f.posts).toFixed(1)),
    }))
    .sort((a, b) => b.scoreMedio - a.scoreMedio)

  const melhoresVinhos = [...byWine.values()]
    .map((w) => ({
      vinho: w.vinho,
      posts: w.posts,
      mediaLikes: Number((w.likes / w.posts).toFixed(1)),
      mediaComentarios: Number((w.comments / w.posts).toFixed(1)),
      scoreMedio: Number((w.score / w.posts).toFixed(1)),
    }))
    .sort((a, b) => b.scoreMedio - a.scoreMedio)
    .slice(0, 5)

  return {
    totalPosts,
    insightsDisponivel,
    mediaLikes: Number((sumLikes / totalPosts).toFixed(1)),
    mediaComentarios: Number((sumComments / totalPosts).toFixed(1)),
    mediaAlcance: reachCount ? Math.round(sumReach / reachCount) : null,
    topPosts,
    porFormato,
    melhoresVinhos,
    ultimaColetaEm,
    conta: conta || null,
  }
}

async function fetchAccountMeta(env = process.env, fetchImpl = fetch) {
  const igId = String((env && env.META_IG_USER_ID) || '').trim()
  const token = String((env && env.META_ACCESS_TOKEN) || '').trim()
  const ver = String((env && env.META_GRAPH_VERSION) || DEFAULT_GRAPH_VERSION).trim()
  if (!igId || !token) return null

  const res = await fetchImpl(
    `https://graph.facebook.com/${ver}/${encodeURIComponent(igId)}?fields=id,username,followers_count,media_count&access_token=${encodeURIComponent(token)}`,
    { method: 'GET', signal: AbortSignal.timeout(8000) }
  )
  const data = await res.json().catch(() => null)
  if (!res.ok || !data || data.error) return null
  return {
    id: data.id || igId,
    username: data.username || 'vinhedovirtual',
    followers_count: Number.isFinite(Number(data.followers_count)) ? Number(data.followers_count) : null,
    media_count: Number.isFinite(Number(data.media_count)) ? Number(data.media_count) : null,
  }
}

async function supabaseRest(cfg, pathAndQuery, init = {}, fetchImpl = fetch) {
  const headers = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers || {}),
  }
  const res = await fetchImpl(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers,
    signal: init.signal || AbortSignal.timeout(12000),
  })
  const text = await res.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  if (!res.ok) {
    throw new Error(`Supabase métricas HTTP ${res.status}: ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`)
  }
  return parsed
}

/**
 * Consulta métricas consolidadas no Supabase para exibição no painel e retroalimentação da 01-pauta.
 */
async function obterResumoMetricas(opts = {}) {
  const env = opts.env || process.env
  const cfg = getCloudConfig(env)
  if (!cfg.enabled) {
    return {
      ok: false,
      habilitado: false,
      ...resumirMetricas([], null),
    }
  }

  const fetchImpl = opts.fetchImpl || fetch
  const rows = await supabaseRest(
    cfg,
    'fabrica_metricas_publicacoes?select=publicacao_id,dia,peca_id,formato,vinho,titulo,permalink,publicado_em,media_type,like_count,comments_count,reach,saved,shares,views,insights_disponivel,coletado_em,atualizado_em&order=publicado_em.desc&limit=30',
    { method: 'GET' },
    fetchImpl
  )

  let conta = cachedAccount?.data || null
  if (opts.includeAccount && (!cachedAccount || Date.now() - cachedAccount.ts > 300000)) {
    const fresh = await fetchAccountMeta(env, fetchImpl).catch(() => null)
    if (fresh) {
      cachedAccount = { ts: Date.now(), data: fresh }
      conta = fresh
    }
  }

  return {
    ok: true,
    habilitado: true,
    ...resumirMetricas(Array.isArray(rows) ? rows : [], conta),
  }
}

/**
 * Sincroniza métricas recentes direto da Meta Graph API para `fabrica_metricas_publicacoes`.
 */
async function sincronizarMetricasAgora(opts = {}) {
  const env = opts.env || process.env
  const cfg = getCloudConfig(env)
  if (!cfg.enabled) {
    throw new Error('Supabase não configurado para gravar métricas.')
  }

  const igId = String(env.META_IG_USER_ID || '').trim()
  const token = String(env.META_ACCESS_TOKEN || '').trim()
  const ver = String(env.META_GRAPH_VERSION || DEFAULT_GRAPH_VERSION).trim()
  if (!igId || !token) {
    throw new Error('META_IG_USER_ID ou META_ACCESS_TOKEN ausentes.')
  }

  const fetchImpl = opts.fetchImpl || fetch
  const conta = await fetchAccountMeta(env, fetchImpl)
  if (conta) {
    cachedAccount = { ts: Date.now(), data: conta }
  }

  const mediaRes = await fetchImpl(
    `https://graph.facebook.com/${ver}/${encodeURIComponent(igId)}/media?fields=id,caption,media_type,timestamp,permalink,like_count,comments_count&limit=25&access_token=${encodeURIComponent(token)}`,
    { method: 'GET', signal: AbortSignal.timeout(15000) }
  )
  const mediaJson = await mediaRes.json().catch(() => ({}))
  if (!mediaRes.ok || mediaJson.error) {
    throw new Error(`Falha ao consultar mídias Meta: ${mediaJson.error?.message || `HTTP ${mediaRes.status}`}`)
  }

  const publishedRows = await supabaseRest(
    cfg,
    'fabrica_publicacoes_agendadas?select=dia,peca_id,formato,vinho,titulo,publicacao_id,permalink&estado=eq.publicado&order=publicado_em.desc&limit=100',
    { method: 'GET' },
    fetchImpl
  )

  const byPubId = new Map()
  const byPermalink = new Map()
  for (const row of Array.isArray(publishedRows) ? publishedRows : []) {
    if (row.publicacao_id) byPubId.set(String(row.publicacao_id), row)
    const norm = normalizePermalink(row.permalink)
    if (norm) byPermalink.set(norm, row)
  }

  let insightsSupported = true
  const nowIso = new Date().toISOString()
  const upsertRows = []

  for (const m of Array.isArray(mediaJson.data) ? mediaJson.data : []) {
    const matched = byPubId.get(m.id) || byPermalink.get(normalizePermalink(m.permalink)) || null
    const formato = matched?.formato || inferFormatFromMediaType(m.media_type)
    let reach = null
    let saved = null
    let shares = null
    let insightsDisponivel = false

    if (insightsSupported) {
      try {
        const insRes = await fetchImpl(
          `https://graph.facebook.com/${ver}/${encodeURIComponent(m.id)}/insights?metric=reach,saved,shares&access_token=${encodeURIComponent(token)}`,
          { method: 'GET', signal: AbortSignal.timeout(10000) }
        )
        const insJson = await insRes.json().catch(() => ({}))
        if (insRes.ok && Array.isArray(insJson.data)) {
          insightsDisponivel = true
          for (const metric of insJson.data) {
            const val = Number(metric?.values?.[0]?.value)
            if (!Number.isFinite(val)) continue
            if (metric.name === 'reach') reach = val
            if (metric.name === 'saved') saved = val
            if (metric.name === 'shares') shares = val
          }
        } else if (insJson?.error?.code === 10) {
          insightsSupported = false
        }
      } catch {}
    }

    upsertRows.push({
      publicacao_id: m.id,
      dia: matched?.dia || null,
      peca_id: matched?.peca_id || null,
      formato,
      vinho: matched?.vinho || '',
      titulo: matched?.titulo || extractShortTitle(m.caption, formato),
      permalink: m.permalink || matched?.permalink || null,
      publicado_em: m.timestamp || null,
      media_type: m.media_type || null,
      like_count: Number(m.like_count || 0),
      comments_count: Number(m.comments_count || 0),
      reach,
      saved,
      shares,
      insights_disponivel: insightsDisponivel,
      coletado_em: nowIso,
    })
  }

  if (upsertRows.length > 0) {
    await supabaseRest(
      cfg,
      'fabrica_metricas_publicacoes?on_conflict=publicacao_id',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(upsertRows),
      },
      fetchImpl
    )
  }

  const resumo = await obterResumoMetricas({ ...opts, env, includeAccount: false })
  resumo.conta = conta || resumo.conta
  return {
    ok: true,
    coletadoEm: nowIso,
    sincronizados: upsertRows.length,
    insightsSupported,
    conta,
    resumo,
  }
}

module.exports = {
  obterResumoMetricas,
  resumirMetricas,
  sincronizarMetricasAgora,
}
