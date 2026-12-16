const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { renderBatch } = require('./compositor.cjs')

const MAX_REEL_DURATION = 20
const MIN_REEL_DURATION = 12
const FFMPEG_CACHE_TTL_MS = 60000

let cachedFfmpeg = { key: null, value: null, expiresAt: 0 }

function findFfmpeg() {
  const envPath = String(process.env.FABRICA_FFMPEG_PATH || '').trim()
  const now = Date.now()
  if (cachedFfmpeg.key === envPath && cachedFfmpeg.expiresAt > now) {
    return cachedFfmpeg.value
  }

  let found = null
  if (envPath && fs.existsSync(envPath)) {
    found = envPath
  }

  if (!found) {
    try {
      const out = execFileSync('where.exe', ['ffmpeg'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 4000,
      })
      const first = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && fs.existsSync(l))
      if (first) found = first
    } catch {}
  }

  if (!found) {
    const candidates = [
      'C:\\ffmpeg\\bin\\ffmpeg.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
    ].filter(Boolean)

    for (const c of candidates) {
      if (fs.existsSync(c)) {
        found = c
        break
      }
    }
  }

  if (!found && process.env.LOCALAPPDATA) {
    try {
      const wingetPkgRoot = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages')
      if (fs.existsSync(wingetPkgRoot)) {
        const pkgDirs = fs
          .readdirSync(wingetPkgRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory() && d.name.toLowerCase().startsWith('gyan.ffmpeg'))
        for (const pkg of pkgDirs) {
          const pkgPath = path.join(wingetPkgRoot, pkg.name)
          const direct = path.join(pkgPath, 'ffmpeg.exe')
          const directBin = path.join(pkgPath, 'bin', 'ffmpeg.exe')
          if (fs.existsSync(direct)) {
            found = direct
            break
          }
          if (fs.existsSync(directBin)) {
            found = directBin
            break
          }
          const subDirs = fs.readdirSync(pkgPath, { withFileTypes: true }).filter((s) => s.isDirectory())
          for (const sub of subDirs) {
            const subBin = path.join(pkgPath, sub.name, 'bin', 'ffmpeg.exe')
            const subDirect = path.join(pkgPath, sub.name, 'ffmpeg.exe')
            if (fs.existsSync(subBin)) {
              found = subBin
              break
            }
            if (fs.existsSync(subDirect)) {
              found = subDirect
              break
            }
          }
          if (found) break
        }
      }
    } catch {}
  }

  cachedFfmpeg = { key: envPath, value: found, expiresAt: now + FFMPEG_CACHE_TTL_MS }
  return found
}

function getVideoCapability() {
  const ffmpegPath = findFfmpeg()
  const ffmpegDisponivel = Boolean(ffmpegPath)
  return {
    ffmpegDisponivel,
    ffmpegPath,
    prontoParaReels: ffmpegDisponivel,
    recomendacao: ffmpegDisponivel
      ? 'FFmpeg disponível para compor Reels MP4 (1080x1920).'
      : 'FFmpeg não instalado localmente. Para gerar MP4 de Reels neste computador, execute: winget install Gyan.FFmpeg',
  }
}

function validateReelManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Manifesto do Reel inválido.')
  }
  const saida = String(manifest.saida || '').trim()
  if (!saida || !/\.mp4$/i.test(saida)) {
    throw new Error('O manifesto do Reel precisa informar "saida" terminando em .mp4.')
  }

  const largura = Number.isFinite(Number(manifest.largura)) ? Math.round(Number(manifest.largura)) : 1080
  const altura = Number.isFinite(Number(manifest.altura)) ? Math.round(Number(manifest.altura)) : 1920
  const fps = Number.isFinite(Number(manifest.fps)) ? Math.round(Number(manifest.fps)) : 30

  if (largura < 540 || altura < 960 || largura > 2160 || altura > 3840) {
    throw new Error('Dimensões do Reel fora do padrão vertical permitido (recomendado 1080x1920).')
  }
  if (fps < 24 || fps > 60) {
    throw new Error('FPS do Reel deve estar entre 24 e 60.')
  }

  const rawCenas = Array.isArray(manifest.cenas) ? manifest.cenas : []
  if (rawCenas.length < 2 || rawCenas.length > 6) {
    throw new Error('Reel deve ter entre 2 e 6 cenas.')
  }

  let totalDuracao = 0
  const cenas = rawCenas.map((cena, idx) => {
    if (!cena || typeof cena !== 'object') {
      throw new Error(`Cena ${idx + 1} inválida no manifesto do Reel.`)
    }
    const duracaoSeg = cena.duracaoSeg !== undefined ? Number(cena.duracaoSeg) : 4
    if (!Number.isFinite(duracaoSeg) || duracaoSeg < 2 || duracaoSeg > 8) {
      throw new Error(`Duração da cena ${idx + 1} deve ficar entre 2s e 8s.`)
    }
    const imagem = cena.imagem ? String(cena.imagem).trim() : ''
    const slide = cena.slide && typeof cena.slide === 'object' ? cena.slide : null
    if (!imagem && !slide) {
      throw new Error(`Cena ${idx + 1} precisa informar "imagem" ou "slide".`)
    }
    totalDuracao += duracaoSeg
    return {
      imagem,
      slide,
      duracaoSeg,
      movimento: String(cena.movimento || (idx % 2 === 0 ? 'zoom_in' : 'zoom_out')).trim(),
    }
  })

  if (totalDuracao < MIN_REEL_DURATION || totalDuracao > MAX_REEL_DURATION) {
    throw new Error(`Duração total do Reel (${totalDuracao}s) deve ficar entre ${MIN_REEL_DURATION}s e ${MAX_REEL_DURATION}s.`)
  }

  return {
    saida,
    largura,
    altura,
    fps,
    totalDuracao,
    cenas,
  }
}

function renderReelFromManifest(manifest, opts = {}) {
  const norm = validateReelManifest(manifest)
  const ffmpeg = opts.ffmpegPath || findFfmpeg()
  if (!ffmpeg) {
    throw new Error(
      'FFmpeg não encontrado para renderizar Reels MP4. Instale com: winget install Gyan.FFmpeg e reinicie o terminal.'
    )
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vinhedo-reel-'))
  try {
    const resolvedImages = []
    for (let i = 0; i < norm.cenas.length; i++) {
      const cena = norm.cenas[i]
      if (cena.slide) {
        const frameOut = path.join(tempDir, `scene-${i + 1}.jpg`)
        renderBatch([
          {
            ...cena.slide,
            formato: 'Story',
            saida: frameOut,
          },
        ])
        resolvedImages.push(frameOut)
      } else {
        const absImg = path.resolve(cena.imagem)
        if (!fs.existsSync(absImg)) {
          throw new Error(`Imagem da cena ${i + 1} não encontrada: ${absImg}`)
        }
        resolvedImages.push(absImg)
      }
    }

    const args = ['-y']
    for (let i = 0; i < resolvedImages.length; i++) {
      args.push('-i', resolvedImages[i])
    }
    args.push('-f', 'lavfi', '-t', String(norm.totalDuracao), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100')

    const filterParts = []
    const concatInputs = []
    for (let i = 0; i < norm.cenas.length; i++) {
      const dur = norm.cenas[i].duracaoSeg
      const frames = Math.max(1, Math.round(dur * norm.fps))
      const zoomExpr =
        norm.cenas[i].movimento === 'zoom_out'
          ? `if(lte(on,1),1.05,max(zoom-0.0004,1.0))`
          : `min(zoom+0.0004,1.05)`
      const fades = []
      if (i > 0) fades.push('fade=t=in:st=0:d=0.25')
      if (i < norm.cenas.length - 1) fades.push(`fade=t=out:st=${Math.max(0.5, dur - 0.25).toFixed(2)}:d=0.25`)
      const fadeStr = fades.length ? `,${fades.join(',')}` : ''
      filterParts.push(
        `[${i}:v]scale=${norm.largura}:${norm.altura}:force_original_aspect_ratio=increase,crop=${norm.largura}:${norm.altura},` +
          `zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${norm.largura}x${norm.altura}:fps=${norm.fps}` +
          `${fadeStr},setsar=1,format=yuv420p[v${i}]`
      )
      concatInputs.push(`[v${i}]`)
    }
    filterParts.push(`${concatInputs.join('')}concat=n=${norm.cenas.length}:v=1:a=0[vout]`)

    const outPath = path.resolve(norm.saida)
    fs.mkdirSync(path.dirname(outPath), { recursive: true })

    args.push(
      '-filter_complex',
      filterParts.join(';'),
      '-map',
      '[vout]',
      '-map',
      `${norm.cenas.length}:a`,
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      outPath
    )

    execFileSync(ffmpeg, args, { windowsHide: true, timeout: 180000 })
    const stat = fs.statSync(outPath)
    return {
      ok: true,
      saida: outPath,
      largura: norm.largura,
      altura: norm.altura,
      fps: norm.fps,
      duracaoSeg: norm.totalDuracao,
      cenas: norm.cenas.length,
      bytes: stat.size,
    }
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true })
    } catch {}
  }
}

module.exports = {
  MAX_REEL_DURATION,
  MIN_REEL_DURATION,
  findFfmpeg,
  getVideoCapability,
  renderReelFromManifest,
  validateReelManifest,
}
