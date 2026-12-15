const fs = require('node:fs')
const path = require('node:path')
const { DEFAULT_SUPABASE_URL } = require('./catalogo.cjs')
const { getVideoCapability } = require('./video.cjs')

function getIntegrationHealth() {
  const supabaseUrl = (process.env.VINHEDO_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim()
  const supabaseAnon = Boolean(process.env.VINHEDO_SUPABASE_ANON_KEY)
  const supabaseService = Boolean(process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY)
  const bucket = (process.env.VINHEDO_SUPABASE_STORAGE_BUCKET || 'instagram-fabrica').trim()
  const metaIgUserId = (process.env.META_IG_USER_ID || '').trim()
  const metaToken = (process.env.META_ACCESS_TOKEN || '').trim()
  const metaVersion = (process.env.META_GRAPH_VERSION || 'v26.0').trim()

  const metaPronta = Boolean(metaIgUserId && metaToken)
  const storagePronto = Boolean(supabaseUrl && supabaseService)

  return {
    adapter: 'meta-graph-api',
    supabase: {
      urlConfigurada: Boolean(supabaseUrl),
      anonConfigurada: supabaseAnon,
      serviceRoleConfigurada: supabaseService,
      bucket,
      storagePronto,
    },
    meta: {
      igUserIdConfigurado: Boolean(metaIgUserId),
      tokenConfigurado: Boolean(metaToken),
      graphVersion: metaVersion,
      prontaParaPublicar: metaPronta && storagePronto,
    },
    video: getVideoCapability(),
    pendencias: [
      ...(!supabaseService ? ['Preencher VINHEDO_SUPABASE_SERVICE_ROLE_KEY em fabrica-instagram/.env.local (Storage temporário para Meta)'] : []),
      ...(!metaIgUserId ? ['Preencher META_IG_USER_ID (ID da conta Instagram Business @vinhedovirtual)'] : []),
      ...(!metaToken ? ['Preencher META_ACCESS_TOKEN com permissão instagram_content_publish'] : []),
    ],
  }
}

function makeStageError(message, { stage = 'publicacao', safeToRetry = false, cause = null } = {}) {
  const err = new Error(message)
  err.stage = stage
  err.safeToRetry = Boolean(safeToRetry)
  if (cause) err.cause = cause
  return err
}

function isTransientHttpStatus(status) {
  return status === 408 || status === 429 || status >= 500
}

function describeFetchError(err, stage) {
  const code = err?.cause?.code || (err?.name === 'TimeoutError' ? 'TIMEOUT' : '')
  const causeMsg = !code && err?.cause?.message ? err.cause.message : ''
  const detail = [code, causeMsg].filter(Boolean).join(': ')
  return `${stage}: ${err?.message || 'erro de rede'}${detail ? ` (${detail})` : ''}`
}

async function fetchWithRetry(url, init = {}, opts = {}) {
  const {
    stage = 'requisição HTTP',
    safeToRetry = true,
    retries = 2,
    timeoutMs = 20000,
    backoffMs = [2000, 5000],
    fetchImpl = fetch,
  } = opts

  const maxRetries = safeToRetry ? Math.max(0, Number(retries) || 0) : 0
  const sleepAttempt = async (attempt) => {
    const waitMs = Array.isArray(backoffMs) && attempt < backoffMs.length ? Number(backoffMs[attempt]) : 5000
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs))
  }

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        ...init,
        signal: init.signal || AbortSignal.timeout(timeoutMs),
      })
      if (safeToRetry && isTransientHttpStatus(res.status) && attempt < maxRetries) {
        await res.text().catch(() => '')
        await sleepAttempt(attempt)
        continue
      }
      return res
    } catch (err) {
      if (safeToRetry && attempt < maxRetries) {
        await sleepAttempt(attempt)
        continue
      }
      throw makeStageError(describeFetchError(err, stage), {
        stage,
        safeToRetry,
        cause: err,
      })
    }
  }
}

async function uploadToSupabaseStorage(files, prefix) {
  const url = (process.env.VINHEDO_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '')
  const serviceKey = (process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const bucket = (process.env.VINHEDO_SUPABASE_STORAGE_BUCKET || 'instagram-fabrica').trim()
  if (!serviceKey) {
    throw new Error('VINHEDO_SUPABASE_SERVICE_ROLE_KEY não configurada para upload no Supabase Storage.')
  }

  const uploaded = []
  for (const filePath of files) {
    const ext = path.extname(filePath).toLowerCase()
    const mime = ext === '.mp4' ? 'video/mp4' : ext === '.png' ? 'image/png' : 'image/jpeg'
    const objectName = `${prefix}/${path.basename(filePath)}`
    const body = fs.readFileSync(filePath)
    const res = await fetchWithRetry(
      `${url}/storage/v1/object/${bucket}/${objectName}`,
      {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': mime,
          'x-upsert': 'true',
        },
        body,
      },
      { stage: `upload Storage (${path.basename(filePath)})`, safeToRetry: true, retries: 2, timeoutMs: 25000 }
    )
    if (!res.ok) {
      const msg = await res.text()
      throw makeStageError(`Falha ao subir ${path.basename(filePath)} no Storage (${res.status}): ${msg}`, {
        stage: 'upload',
        safeToRetry: isTransientHttpStatus(res.status),
      })
    }
    uploaded.push({
      objectName,
      publicUrl: `${url}/storage/v1/object/public/${bucket}/${objectName}`,
    })
  }
  return uploaded
}

async function cleanupSupabaseStorage(objectNames) {
  const url = (process.env.VINHEDO_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '')
  const serviceKey = (process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const bucket = (process.env.VINHEDO_SUPABASE_STORAGE_BUCKET || 'instagram-fabrica').trim()
  if (!serviceKey || !objectNames?.length) return
  try {
    await fetch(`${url}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: objectNames }),
      signal: AbortSignal.timeout(15000),
    })
  } catch {}
}

async function graphPost(endpoint, params, token, opts = {}) {
  const { stage = 'Meta Graph POST', safeToRetry = true, retries = 2, timeoutMs = 25000 } = opts
  const body = new URLSearchParams(params)
  body.set('access_token', token)
  const res = await fetchWithRetry(endpoint, { method: 'POST', body }, { stage, safeToRetry, retries, timeoutMs })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) {
    throw makeStageError(`Meta Graph API erro em ${stage} (${res.status}): ${data.error?.message || JSON.stringify(data)}`, {
      stage,
      safeToRetry: safeToRetry && (isTransientHttpStatus(res.status) || Boolean(data.error?.is_transient)),
    })
  }
  return data
}

async function graphGet(endpoint, token, opts = {}) {
  const { stage = 'Meta Graph GET', safeToRetry = true, retries = 2, timeoutMs = 15000 } = opts
  const sep = endpoint.includes('?') ? '&' : '?'
  const res = await fetchWithRetry(
    `${endpoint}${sep}access_token=${encodeURIComponent(token)}`,
    { method: 'GET' },
    { stage, safeToRetry, retries, timeoutMs }
  )
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) {
    throw makeStageError(`Meta Graph API GET erro em ${stage} (${res.status}): ${data.error?.message || JSON.stringify(data)}`, {
      stage,
      safeToRetry: safeToRetry && (isTransientHttpStatus(res.status) || Boolean(data.error?.is_transient)),
    })
  }
  return data
}

async function waitContainerFinished(baseUrl, containerId, token, maxAttempts = 15, delayMs = 2000) {
  let transientErrors = 0
  for (let i = 0; i < maxAttempts; i++) {
    let info
    try {
      info = await graphGet(`${baseUrl}/${containerId}?fields=status_code,status`, token, {
        stage: `status container ${containerId}`,
        safeToRetry: true,
        retries: 1,
        timeoutMs: 15000,
      })
    } catch (err) {
      if (err?.safeToRetry && transientErrors < 3) {
        transientErrors += 1
        await new Promise((r) => setTimeout(r, delayMs))
        continue
      }
      throw err
    }
    if (info.status_code === 'FINISHED' || info.status_code === 'PUBLISHED') return info
    if (info.status_code === 'ERROR' || info.status_code === 'EXPIRED') {
      throw makeStageError(`Container ${containerId} falhou na Meta: ${info.status_code} ${info.status || ''}`, {
        stage: 'container_status',
        safeToRetry: false,
      })
    }
    await new Promise((r) => setTimeout(r, delayMs))
  }
  throw makeStageError(`Timeout aguardando processamento do container ${containerId} na Meta.`, {
    stage: 'container_status',
    safeToRetry: true,
  })
}

function validateReservationFiles(reserva) {
  const files = reserva.midias?.length ? reserva.midias : reserva.midia ? [reserva.midia] : []
  if (!files.length) throw new Error('Nenhum arquivo de mídia na reserva.')
  for (const f of files) {
    if (!fs.existsSync(f)) throw new Error('Arquivo reservado ausente: ' + f)
    const buf = fs.readFileSync(f)
    if (buf.length < 100) throw new Error('Arquivo de mídia inválido/vazio: ' + f)
    if (/\.jpe?g$/i.test(f) && !(buf[0] === 0xff && buf[1] === 0xd8)) {
      throw new Error('Arquivo JPEG inválido (magic bytes): ' + f)
    }
    if (/\.mp4$/i.test(f) || reserva.formato === 'Reel') {
      if (buf.length > 100 * 1024 * 1024) {
        throw new Error('Arquivo MP4 excede o limite de 100 MB: ' + f)
      }
      if (!(buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp')) {
        throw new Error('Arquivo MP4 inválido (magic bytes): ' + f)
      }
    }
  }
  if (reserva.formato === 'Reel' && (files.length !== 1 || !/\.mp4$/i.test(files[0]))) {
    throw new Error('Reel no Instagram exige exatamente 1 arquivo .mp4.')
  }
  if (reserva.formato === 'Carrossel' && (files.length < 2 || files.length > 10)) {
    throw new Error('Carrossel no Instagram exige entre 2 e 10 slides.')
  }
  if (String(reserva.legenda || '').length > 2200) {
    throw new Error('Legenda excede 2.200 caracteres do Instagram.')
  }
  return files
}

async function publicarNoInstagram(reserva, { dryRun = false } = {}) {
  const files = validateReservationFiles(reserva)
  const health = getIntegrationHealth()
  const version = health.meta.graphVersion
  const igUserId = (process.env.META_IG_USER_ID || 'IG_USER_ID_PENDENTE').trim()
  const baseUrl = `https://graph.facebook.com/${version}`

  const simulatedUrls = files.map(
    (f) => `https://<supabase>.supabase.co/storage/v1/object/public/${health.supabase.bucket}/${reserva.versao}/${path.basename(f)}`
  )

  const plan =
    reserva.formato === 'Carrossel'
      ? {
          tipo: 'CAROUSEL',
          passos: [
            ...simulatedUrls.map((url, idx) => ({
              passo: `child_${idx + 1}`,
              endpoint: `${baseUrl}/${igUserId}/media`,
              payload: { image_url: url, is_carousel_item: 'true' },
            })),
            {
              passo: 'parent_carousel',
              endpoint: `${baseUrl}/${igUserId}/media`,
              payload: { media_type: 'CAROUSEL', children: '<child_ids>', caption: reserva.legenda },
            },
            {
              passo: 'publish',
              endpoint: `${baseUrl}/${igUserId}/media_publish`,
              payload: { creation_id: '<parent_id>' },
            },
          ],
        }
      : reserva.formato === 'Story'
      ? {
          tipo: 'STORIES',
          passos: [
            {
              passo: 'story_container',
              endpoint: `${baseUrl}/${igUserId}/media`,
              payload: { media_type: 'STORIES', image_url: simulatedUrls[0] },
            },
            {
              passo: 'publish',
              endpoint: `${baseUrl}/${igUserId}/media_publish`,
              payload: { creation_id: '<container_id>' },
            },
          ],
        }
      : reserva.formato === 'Reel'
      ? {
          tipo: 'REELS',
          passos: [
            {
              passo: 'reel_container',
              endpoint: `${baseUrl}/${igUserId}/media`,
              payload: {
                media_type: 'REELS',
                video_url: simulatedUrls[0],
                caption: reserva.legenda,
                share_to_feed: 'true',
              },
            },
            {
              passo: 'publish',
              endpoint: `${baseUrl}/${igUserId}/media_publish`,
              payload: { creation_id: '<container_id>' },
            },
          ],
        }
      : {
          tipo: 'IMAGE',
          passos: [
            {
              passo: 'feed_container',
              endpoint: `${baseUrl}/${igUserId}/media`,
              payload: { image_url: simulatedUrls[0], caption: reserva.legenda },
            },
            {
              passo: 'publish',
              endpoint: `${baseUrl}/${igUserId}/media_publish`,
              payload: { creation_id: '<container_id>' },
            },
          ],
        }

  if (dryRun) {
    return {
      dryRun: true,
      ok: true,
      adapter: health.adapter,
      arquivosValidados: files.length,
      prontoParaProducaoReal: health.meta.prontaParaPublicar,
      pendencias: health.pendencias,
      plan,
    }
  }

  if (!health.meta.prontaParaPublicar) {
    throw new Error('Credenciais pendentes para publicação real: ' + health.pendencias.join('; '))
  }

  const token = process.env.META_ACCESS_TOKEN.trim()
  const uploaded = await uploadToSupabaseStorage(files, `lotes/${reserva.versao}`)

  try {
    let creationId = ''
    if (reserva.formato === 'Carrossel') {
      const childIds = []
      for (const up of uploaded) {
        const child = await graphPost(`${baseUrl}/${igUserId}/media`, { image_url: up.publicUrl, is_carousel_item: 'true' }, token, {
          stage: 'carrossel_item',
          safeToRetry: true,
          retries: 2,
          timeoutMs: 25000,
        })
        await waitContainerFinished(baseUrl, child.id, token)
        childIds.push(child.id)
      }
      const parent = await graphPost(
        `${baseUrl}/${igUserId}/media`,
        { media_type: 'CAROUSEL', children: childIds.join(','), caption: reserva.legenda },
        token,
        { stage: 'carrossel_parent', safeToRetry: true, retries: 2, timeoutMs: 25000 }
      )
      await waitContainerFinished(baseUrl, parent.id, token)
      creationId = parent.id
    } else if (reserva.formato === 'Story') {
      const container = await graphPost(
        `${baseUrl}/${igUserId}/media`,
        { media_type: 'STORIES', image_url: uploaded[0].publicUrl },
        token,
        { stage: 'story_container', safeToRetry: true, retries: 2, timeoutMs: 25000 }
      )
      await waitContainerFinished(baseUrl, container.id, token)
      creationId = container.id
    } else if (reserva.formato === 'Reel') {
      const container = await graphPost(
        `${baseUrl}/${igUserId}/media`,
        {
          media_type: 'REELS',
          video_url: uploaded[0].publicUrl,
          caption: reserva.legenda,
          share_to_feed: 'true',
        },
        token,
        { stage: 'reel_container', safeToRetry: true, retries: 2, timeoutMs: 35000 }
      )
      await waitContainerFinished(baseUrl, container.id, token, 35, 3000)
      creationId = container.id
    } else {
      const container = await graphPost(
        `${baseUrl}/${igUserId}/media`,
        { image_url: uploaded[0].publicUrl, caption: reserva.legenda },
        token,
        { stage: 'feed_container', safeToRetry: true, retries: 2, timeoutMs: 25000 }
      )
      await waitContainerFinished(baseUrl, container.id, token)
      creationId = container.id
    }

    const published = await graphPost(`${baseUrl}/${igUserId}/media_publish`, { creation_id: creationId }, token, {
      stage: 'media_publish',
      safeToRetry: false,
      retries: 0,
      timeoutMs: 30000,
    })
    const mediaInfo = await graphGet(`${baseUrl}/${published.id}?fields=id,permalink`, token, {
      stage: 'permalink_get',
      safeToRetry: true,
      retries: 1,
      timeoutMs: 12000,
    }).catch(() => ({ id: published.id }))

    return {
      dryRun: false,
      ok: true,
      adapter: health.adapter,
      creationId,
      publicacaoId: String(mediaInfo.id || published.id),
      permalink: mediaInfo.permalink || '',
    }
  } finally {
    await cleanupSupabaseStorage(uploaded.map((u) => u.objectName))
  }
}

async function testarConexoes() {
  const health = getIntegrationHealth()
  const url = (process.env.VINHEDO_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '')
  const serviceKey = (process.env.VINHEDO_SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const bucket = health.supabase.bucket
  const version = health.meta.graphVersion
  const igUserId = (process.env.META_IG_USER_ID || '').trim()
  const metaToken = (process.env.META_ACCESS_TOKEN || '').trim()

  const supabase = { ok: false, bucket, public: false, mensagem: '' }
  if (!serviceKey) {
    supabase.mensagem = 'VINHEDO_SUPABASE_SERVICE_ROLE_KEY ausente em fabrica-instagram/.env.local.'
  } else {
    try {
      const res = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 404) {
        supabase.mensagem = `Bucket "${bucket}" não encontrado no Supabase Storage. Crie-o como Public.`
      } else if (!res.ok) {
        supabase.mensagem = `Supabase Storage HTTP ${res.status}: ${data.message || data.error || 'erro ao consultar bucket'}`
      } else if (!data.public) {
        supabase.mensagem = `Bucket "${bucket}" existe, mas precisa estar marcado como Public para a Meta ler as imagens.`
      } else {
        supabase.ok = true
        supabase.public = true
        supabase.mensagem = `Bucket público "${bucket}" pronto para upload temporário.`
      }
    } catch (err) {
      supabase.mensagem = `Falha de rede no Supabase Storage: ${err.message}`
    }
  }

  const meta = {
    ok: false,
    id: igUserId || null,
    username: null,
    name: null,
    followersCount: null,
    mediaCount: null,
    permissoes: [],
    temPublish: false,
    temInsights: false,
    avisos: [],
    mensagem: '',
  }
  if (!igUserId || !metaToken) {
    meta.mensagem = 'META_IG_USER_ID ou META_ACCESS_TOKEN ausentes em fabrica-instagram/.env.local.'
  } else {
    try {
      const info = await graphGet(
        `https://graph.facebook.com/${version}/${encodeURIComponent(igUserId)}?fields=id,username,name,followers_count,media_count`,
        metaToken
      )
      meta.ok = true
      meta.id = info.id || igUserId
      meta.username = info.username || ''
      meta.name = info.name || ''
      meta.followersCount = Number.isFinite(Number(info.followers_count)) ? Number(info.followers_count) : null
      meta.mediaCount = Number.isFinite(Number(info.media_count)) ? Number(info.media_count) : null
      try {
        const permRes = await graphGet(`https://graph.facebook.com/${version}/me/permissions`, metaToken, {
          stage: 'Meta permissions',
          retries: 1,
          timeoutMs: 12000,
        })
        const granted = (Array.isArray(permRes?.data) ? permRes.data : [])
          .filter((p) => p && p.status === 'granted' && p.permission)
          .map((p) => String(p.permission))
        meta.permissoes = [...new Set(granted)].sort()
        meta.temPublish = meta.permissoes.includes('instagram_content_publish')
        meta.temInsights = meta.permissoes.includes('instagram_manage_insights')
        if (meta.permissoes.length && !meta.temPublish) {
          meta.avisos.push('Token sem permissão instagram_content_publish (necessária para publicar).')
        }
        if (!meta.temInsights) {
          meta.avisos.push(
            'Permissão instagram_manage_insights não ativada neste token (curtidas e comentários funcionam normalmente; alcance e salvamentos requerem essa permissão).'
          )
        }
      } catch {}
      meta.mensagem = meta.username ? `Conectado à conta @${meta.username} (ID ${meta.id}).` : `Conectado ao ID ${meta.id}.`
    } catch (err) {
      meta.mensagem = err.message
      meta.avisos.push(`Token ou conexão Meta falhou: ${err.message}`)
    }
  }

  return {
    ok: supabase.ok && meta.ok,
    verificadoEm: new Date().toISOString(),
    supabase,
    meta,
    saude: health,
  }
}

module.exports = {
  cleanupSupabaseStorage,
  fetchWithRetry,
  getIntegrationHealth,
  makeStageError,
  publicarNoInstagram,
  testarConexoes,
  uploadToSupabaseStorage,
  validateReservationFiles,
}
