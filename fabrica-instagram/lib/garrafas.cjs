const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { slugifyWine } = require('./catalogo.cjs')

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/
const REF_FILES = ['referencia.png', 'referencia.jpg', 'referencia.jpeg', 'referencia.webp']

function assertSlug(slug) {
  const clean = String(slug || '').trim().toLowerCase()
  if (!SLUG_RE.test(clean)) throw new Error('Slug de garrafa inválido.')
  return clean
}

function garrafaDir(rootDir, slug) {
  const safe = assertSlug(slug)
  const base = path.resolve(rootDir, 'acervo', 'garrafas')
  const target = path.resolve(base, safe)
  if (!target.startsWith(base + path.sep)) throw new Error('Caminho de garrafa inválido.')
  return target
}

function findReferenceImage(rootDir, slug) {
  try {
    const dir = garrafaDir(rootDir, slug)
    if (!fs.existsSync(dir)) return null
    for (const name of REF_FILES) {
      const full = path.join(dir, name)
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        return full
      }
    }
    return null
  } catch {
    return null
  }
}

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

function inspectDimensionsWin(filePath) {
  try {
    const escaped = filePath.replace(/'/g, "''")
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -AssemblyName System.Drawing; $img=[System.Drawing.Image]::FromFile('${escaped}'); try { Write-Output ($img.Width.ToString()+'x'+$img.Height.ToString()) } finally { $img.Dispose() }`,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 }
    ).trim()
    const m = /^(\d+)x(\d+)$/.exec(out)
    return m ? { width: Number(m[1]), height: Number(m[2]) } : null
  } catch {
    return null
  }
}

function writeFicha(dir, slug, info = {}) {
  const fichaPath = path.join(dir, 'ficha.json')
  let current = {}
  if (fs.existsSync(fichaPath)) {
    try {
      current = JSON.parse(fs.readFileSync(fichaPath, 'utf8'))
    } catch {}
  }
  const fontes = Array.isArray(current.fontes) ? [...current.fontes] : []
  if (info.fonteUrl && !fontes.includes(info.fonteUrl)) fontes.unshift(info.fonteUrl)
  if (info.fonte && !fontes.includes(info.fonte)) fontes.unshift(info.fonte)

  const merged = {
    ...current,
    nome: info.nome || current.nome || slug,
    slug,
    ...(info.produtor ? { produtor: info.produtor } : {}),
    ...(info.pais ? { pais: info.pais } : {}),
    ...(info.regiao ? { regiao: info.regiao } : {}),
    ...(info.tipo ? { tipo: info.tipo } : {}),
    ...(info.uva ? { uva: info.uva } : {}),
    ...(info.visualRotulo ? { visual_rotulo: info.visualRotulo } : {}),
    ...(info.width && info.height ? { dimensoes: `${info.width}x${info.height}` } : {}),
    fontes,
    atualizadoEm: new Date().toISOString().slice(0, 10),
  }
  fs.writeFileSync(fichaPath, JSON.stringify(merged, null, 2), 'utf8')
  return merged
}

function cleanOtherRefs(dir, keepName) {
  for (const name of REF_FILES) {
    if (name === keepName) continue
    const p = path.join(dir, name)
    if (fs.existsSync(p)) fs.rmSync(p, { force: true })
  }
}

async function baixarReferenciaUrl(rootDir, opts = {}) {
  const slug = assertSlug(opts.slug || slugifyWine(opts.nome))
  const rawUrl = String(opts.url || '').trim()
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('URL da imagem inválida.')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('A URL da referência precisa usar HTTPS.')
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  let buf
  try {
    const res = await fetch(parsed.href, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/png,image/jpeg,*/*;q=0.8',
      },
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`Falha ao baixar imagem oficial (HTTP ${res.status}).`)
    const arr = await res.arrayBuffer()
    buf = Buffer.from(arr)
  } finally {
    clearTimeout(timer)
  }

  if (buf.length > 10 * 1024 * 1024) throw new Error('Imagem excede o limite de 10 MB.')
  const kind = detectImageType(buf)
  if (!kind) throw new Error('O arquivo baixado não é uma imagem PNG, JPEG ou WebP válida.')

  const dir = garrafaDir(rootDir, slug)
  fs.mkdirSync(dir, { recursive: true })
  const fileName = `referencia.${kind}`
  const destPath = path.join(dir, fileName)
  fs.writeFileSync(destPath, buf)
  cleanOtherRefs(dir, fileName)

  const dims = kind === 'png' || kind === 'jpg' ? inspectDimensionsWin(destPath) : null
  if (dims && dims.height < 250) {
    fs.rmSync(destPath, { force: true })
    throw new Error(`Imagem muito pequena (${dims.width}x${dims.height}); mínimo 250px de altura para preservar o rótulo.`)
  }

  const ficha = writeFicha(dir, slug, {
    nome: opts.nome,
    fonte: opts.fonte,
    fonteUrl: parsed.href,
    produtor: opts.produtor,
    uva: opts.uva,
    pais: opts.pais,
    regiao: opts.regiao,
    visualRotulo: opts.visualRotulo,
    width: dims?.width,
    height: dims?.height,
  })

  return {
    ok: true,
    slug,
    arquivo: destPath,
    formato: kind,
    bytes: buf.length,
    dimensoes: dims,
    ficha,
  }
}

function salvarReferenciaUpload(rootDir, opts = {}) {
  const slug = assertSlug(opts.slug || slugifyWine(opts.nome))
  const raw = String(opts.dataUrl || '').trim()
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(raw)
  if (!match) {
    throw new Error('Envie uma imagem PNG, JPEG ou WebP válida em base64.')
  }
  const buf = Buffer.from(match[2], 'base64')
  if (buf.length < 200 || buf.length > 8 * 1024 * 1024) {
    throw new Error('Tamanho da imagem inválido (máximo 8 MB).')
  }
  const kind = detectImageType(buf)
  if (!kind) throw new Error('Arquivo inválido (magic bytes não correspondem a PNG/JPEG/WebP).')

  const dir = garrafaDir(rootDir, slug)
  fs.mkdirSync(dir, { recursive: true })
  const fileName = `referencia.${kind}`
  const destPath = path.join(dir, fileName)
  fs.writeFileSync(destPath, buf)
  cleanOtherRefs(dir, fileName)

  const dims = kind === 'png' || kind === 'jpg' ? inspectDimensionsWin(destPath) : null
  const ficha = writeFicha(dir, slug, {
    nome: opts.nome,
    fonte: opts.fonte || 'Upload do proprietário no painel',
    width: dims?.width,
    height: dims?.height,
  })

  return {
    ok: true,
    slug,
    arquivo: destPath,
    formato: kind,
    bytes: buf.length,
    dimensoes: dims,
    ficha,
  }
}

function listarGarrafasComPreview(rootDir, vinhosCatalogo = []) {
  const baseDir = path.join(rootDir, 'acervo', 'garrafas')
  const seen = new Set()
  const items = []

  for (const v of vinhosCatalogo) {
    const slug = v.slug || slugifyWine(v.nome)
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    const refPath = findReferenceImage(rootDir, slug)
    const fichaPath = path.join(baseDir, slug, 'ficha.json')
    let ficha = null
    if (fs.existsSync(fichaPath)) {
      try {
        ficha = JSON.parse(fs.readFileSync(fichaPath, 'utf8'))
      } catch {}
    }
    items.push({
      id: v.id || slug,
      slug,
      nome: v.nome,
      estoque: v.estoque ?? null,
      tipo_vinho: v.tipo_vinho || ficha?.tipo || null,
      uva: v.uva || ficha?.uva || null,
      temFotoLocal: Boolean(refPath),
      previewUrl: refPath ? `/acervo/garrafas/${slug}?v=${Math.floor(fs.statSync(refPath).mtimeMs)}` : null,
      fontes: ficha?.fontes || [],
      atualizadoEm: ficha?.atualizadoEm || null,
    })
  }

  if (fs.existsSync(baseDir)) {
    for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || seen.has(entry.name)) continue
      const refPath = findReferenceImage(rootDir, entry.name)
      const fichaPath = path.join(baseDir, entry.name, 'ficha.json')
      let ficha = null
      if (fs.existsSync(fichaPath)) {
        try {
          ficha = JSON.parse(fs.readFileSync(fichaPath, 'utf8'))
        } catch {}
      }
      if (!refPath && !ficha) continue
      seen.add(entry.name)
      items.push({
        id: entry.name,
        slug: entry.name,
        nome: ficha?.nome || entry.name,
        estoque: null,
        tipo_vinho: ficha?.tipo || null,
        uva: ficha?.uva || null,
        temFotoLocal: Boolean(refPath),
        previewUrl: refPath ? `/acervo/garrafas/${entry.name}?v=${Math.floor(fs.statSync(refPath).mtimeMs)}` : null,
        fontes: ficha?.fontes || [],
        atualizadoEm: ficha?.atualizadoEm || null,
      })
    }
  }

  items.sort((a, b) => Number(b.temFotoLocal) - Number(a.temFotoLocal) || a.nome.localeCompare(b.nome, 'pt-BR'))
  return items
}

module.exports = {
  assertSlug,
  baixarReferenciaUrl,
  detectImageType,
  findReferenceImage,
  garrafaDir,
  listarGarrafasComPreview,
  salvarReferenciaUpload,
}
