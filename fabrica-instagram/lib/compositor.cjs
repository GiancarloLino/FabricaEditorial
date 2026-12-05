const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const CHROME_CANDIDATES = [
  process.env.FABRICA_CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean)

function findBrowser() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate
  }
  throw new Error('Nenhum navegador Chromium (Chrome/Edge) encontrado para o compositor.')
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function imageToDataUri(filePath) {
  if (!filePath) return ''
  const resolved = path.resolve(filePath)
  if (!fs.existsSync(resolved)) throw new Error('Imagem base não encontrada: ' + resolved)
  const ext = path.extname(resolved).toLowerCase()
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
  const b64 = fs.readFileSync(resolved).toString('base64')
  return `data:${mime};base64,${b64}`
}

function buildSlideHtml(spec, width, height) {
  const layout = spec.layout || 'capa_editorial'
  const bgUri = spec.imagem ? imageToDataUri(spec.imagem) : ''
  const eyebrow = escapeHtml(spec.kicker || '')
  const title = escapeHtml(spec.titulo || '')
  const body = escapeHtml(spec.texto || '')
  const footer = escapeHtml(spec.rodape || '@vinhedovirtual · 18+ Beba com moderação')
  const badge = spec.slideNum && spec.totalSlides ? `${spec.slideNum}/${spec.totalSlides}` : ''
  const isStory = height > 1500
  const theme = spec.tema === 'escuro' ? 'dark' : 'light'

  let inner = ''
  if (layout === 'slide_comparativo') {
    const leftTitle = escapeHtml(spec.esquerdaTitulo || 'Opção A')
    const leftItems = (spec.esquerdaItens || []).map((i) => `<li>${escapeHtml(i)}</li>`).join('')
    const rightTitle = escapeHtml(spec.direitaTitulo || 'Opção B')
    const rightItems = (spec.direitaItens || []).map((i) => `<li>${escapeHtml(i)}</li>`).join('')
    inner = `
      <div class="paper-canvas">
        <div class="top-row">
          ${eyebrow ? `<span class="kicker">${eyebrow}</span>` : '<span></span>'}
          ${badge ? `<span class="pill">${badge}</span>` : ''}
        </div>
        <h1 class="serif-title">${title}</h1>
        ${body ? `<p class="lead">${body}</p>` : ''}
        <div class="compare-grid">
          <div class="compare-card">
            <h2>${leftTitle}</h2>
            <ul>${leftItems}</ul>
          </div>
          <div class="compare-card accent">
            <h2>${rightTitle}</h2>
            <ul>${rightItems}</ul>
          </div>
        </div>
        ${bgUri ? `<div class="thumb-strip"><img src="${bgUri}" alt=""></div>` : ''}
        <div class="bottom-row"><span class="brand-foot">${footer}</span><span class="swipe">Deslize →</span></div>
      </div>`
  } else if (layout === 'slide_dica') {
    const bullets = (spec.pontos || []).map((p) => `<li>${escapeHtml(p)}</li>`).join('')
    inner = `
      <div class="paper-canvas ${theme}">
        <div class="top-row">
          ${eyebrow ? `<span class="kicker">${eyebrow}</span>` : '<span></span>'}
          ${badge ? `<span class="pill">${badge}</span>` : ''}
        </div>
        ${bgUri ? `<div class="photo-frame"><img src="${bgUri}" alt=""></div>` : ''}
        <div class="editorial-block">
          <h1 class="serif-title">${title}</h1>
          ${body ? `<p class="lead">${body}</p>` : ''}
          ${bullets ? `<ul class="points">${bullets}</ul>` : ''}
        </div>
        <div class="bottom-row"><span class="brand-foot">${footer}</span>${badge ? '<span class="swipe">Deslize →</span>' : ''}</div>
      </div>`
  } else if (layout === 'story_conversa' || layout === 'story_contemplativo') {
    const posClass = spec.posicaoTexto === 'topo' ? 'zone-top' : 'zone-bottom'
    inner = `
      <div class="photo-full ${isStory ? 'story-safe' : ''}">
        ${bgUri ? `<img class="bg" src="${bgUri}" alt="">` : ''}
        <div class="scrim ${posClass}"></div>
        <div class="story-content ${posClass}">
          ${eyebrow ? `<div class="kicker-light">${eyebrow}</div>` : ''}
          <h1 class="hero-title">${title}</h1>
          ${body ? `<p class="hero-sub">${body}</p>` : ''}
        </div>
        <div class="story-foot">${footer}</div>
      </div>`
  } else {
    // capa_editorial | feed_editorial | slide_cta
    const textAtTop = spec.posicaoTexto === 'topo'
    inner = `
      <div class="photo-full">
        ${bgUri ? `<img class="bg" src="${bgUri}" alt="">` : ''}
        <div class="scrim ${textAtTop ? 'zone-top' : 'zone-bottom'}"></div>
        <div class="top-overlay">
          ${eyebrow ? `<span class="kicker-badge">${eyebrow}</span>` : '<span></span>'}
          ${badge ? `<span class="pill-dark">${badge}</span>` : ''}
        </div>
        <div class="hero-content ${textAtTop ? 'at-top' : 'at-bottom'}">
          <h1 class="hero-title">${title}</h1>
          ${body ? `<p class="hero-sub">${body}</p>` : ''}
          <div class="hero-foot">
            <span>${footer}</span>
            ${layout === 'capa_editorial' && badge ? '<span class="swipe-light">Deslize →</span>' : ''}
          </div>
        </div>
      </div>`
  }

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<style>
  :root {
    --bordo: #481724;
    --bordo-deep: #2a0c14;
    --creme: #f6f1e7;
    --papel: #fcf9f2;
    --tinta: #2b211e;
    --tinta-suave: #5c4b45;
    --dourado: #c89d54;
    --borda: #dfd3c3;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    background: var(--creme);
    color: var(--tinta);
    -webkit-font-smoothing: antialiased;
  }
  .photo-full {
    position: relative;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: var(--bordo-deep);
  }
  .photo-full .bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
  }
  .scrim { position: absolute; inset: 0; pointer-events: none; }
  .scrim.zone-bottom {
    background: linear-gradient(180deg, rgba(24,10,13,.16) 0%, rgba(24,10,13,0) 38%, rgba(24,10,13,.62) 74%, rgba(24,10,13,.88) 100%);
  }
  .scrim.zone-top {
    background: linear-gradient(180deg, rgba(24,10,13,.82) 0%, rgba(24,10,13,.45) 36%, rgba(24,10,13,0) 68%, rgba(24,10,13,.52) 100%);
  }
  .top-overlay {
    position: absolute;
    top: 56px; left: 64px; right: 64px;
    display: flex; align-items: center; justify-content: space-between;
    z-index: 2;
  }
  .kicker-badge {
    background: rgba(246,241,231,.92);
    color: var(--bordo);
    padding: 10px 22px;
    border-radius: 999px;
    font-size: 23px;
    font-weight: 700;
    letter-spacing: .12em;
    text-transform: uppercase;
  }
  .pill-dark {
    background: rgba(30,12,17,.75);
    color: var(--creme);
    border: 1.5px solid rgba(246,241,231,.35);
    padding: 9px 20px;
    border-radius: 999px;
    font-size: 23px;
    font-weight: 600;
  }
  .hero-content {
    position: absolute;
    left: 64px; right: 64px;
    z-index: 2;
    color: var(--creme);
  }
  .hero-content.at-bottom { bottom: 60px; }
  .hero-content.at-top { top: 150px; }
  .hero-title {
    font-family: Georgia, "Times New Roman", serif;
    font-weight: 400;
    font-size: ${isStory ? '72px' : '66px'};
    line-height: 1.08;
    letter-spacing: -0.015em;
    text-shadow: 0 3px 18px rgba(0,0,0,.35);
    margin-bottom: 18px;
  }
  .hero-sub {
    font-size: ${isStory ? '33px' : '31px'};
    line-height: 1.38;
    color: rgba(246,241,231,.94);
    max-width: 92%;
    margin-bottom: 26px;
  }
  .hero-foot {
    display: flex; justify-content: space-between; align-items: center;
    font-size: 21px;
    letter-spacing: .04em;
    color: rgba(246,241,231,.78);
    border-top: 1px solid rgba(246,241,231,.24);
    padding-top: 16px;
  }
  .swipe-light { font-weight: 700; color: var(--dourado); letter-spacing: .06em; text-transform: uppercase; }

  /* Paper layouts */
  .paper-canvas {
    width: ${width}px; height: ${height}px;
    background: var(--creme);
    padding: 64px;
    display: flex; flex-direction: column; justify-content: space-between;
    gap: 24px;
  }
  .paper-canvas.dark { background: var(--bordo); color: var(--creme); }
  .paper-canvas.dark .kicker { color: var(--dourado); }
  .paper-canvas.dark .lead { color: rgba(246,241,231,.88); }
  .paper-canvas.dark .pill { background: rgba(255,255,255,.12); color: var(--creme); border-color: rgba(255,255,255,.25); }
  .paper-canvas.dark .bottom-row { border-top-color: rgba(255,255,255,.18); color: rgba(246,241,231,.78); }
  .top-row { display: flex; justify-content: space-between; align-items: center; }
  .kicker {
    font-size: 22px; font-weight: 700; letter-spacing: .14em;
    text-transform: uppercase; color: var(--bordo);
  }
  .pill {
    font-size: 22px; font-weight: 600;
    padding: 8px 20px; border-radius: 999px;
    background: var(--papel); border: 1.5px solid var(--borda); color: var(--bordo);
  }
  .photo-frame {
    width: 100%; height: 470px; border-radius: 24px; overflow: hidden;
    border: 1.5px solid var(--borda);
  }
  .photo-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .serif-title {
    font-family: Georgia, "Times New Roman", serif;
    font-weight: 400; font-size: 54px; line-height: 1.12;
    margin-bottom: 14px;
  }
  .lead { font-size: 31px; line-height: 1.42; color: var(--tinta-suave); }
  .points { list-style: none; margin-top: 22px; display: flex; flex-direction: column; gap: 16px; }
  .points li {
    font-size: 29px; line-height: 1.38;
    padding-left: 34px; position: relative;
  }
  .points li::before {
    content: ""; position: absolute; left: 0; top: 14px;
    width: 14px; height: 14px; border-radius: 50%; background: var(--dourado);
  }
  .compare-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; flex: 1; align-items: stretch; }
  .compare-card {
    background: var(--papel); border: 1.5px solid var(--borda); border-radius: 22px;
    padding: 32px; display: flex; flex-direction: column; gap: 18px;
  }
  .compare-card.accent { background: var(--bordo); color: var(--creme); border-color: var(--bordo); }
  .compare-card h2 { font-family: Georgia, serif; font-weight: 400; font-size: 38px; color: var(--bordo); }
  .compare-card.accent h2 { color: var(--dourado); }
  .compare-card ul { list-style: none; display: flex; flex-direction: column; gap: 16px; font-size: 27px; line-height: 1.36; }
  .compare-card li { padding-bottom: 12px; border-bottom: 1px solid rgba(120,90,70,.18); }
  .compare-card.accent li { border-bottom-color: rgba(246,241,231,.16); }
  .thumb-strip { width: 100%; height: 220px; border-radius: 18px; overflow: hidden; border: 1.5px solid var(--borda); }
  .thumb-strip img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .bottom-row {
    display: flex; justify-content: space-between; align-items: center;
    padding-top: 18px; border-top: 1.5px solid var(--borda);
    font-size: 21px; color: var(--tinta-suave);
  }
  .swipe { font-weight: 700; color: var(--bordo); text-transform: uppercase; letter-spacing: .06em; }

  /* Story safe areas (top 250px, bottom 280px reserved) */
  .story-content { position: absolute; left: 72px; right: 72px; z-index: 2; color: var(--creme); }
  .story-content.zone-top { top: 270px; }
  .story-content.zone-bottom { bottom: 320px; }
  .kicker-light {
    font-size: 24px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase;
    color: var(--dourado); margin-bottom: 16px;
  }
  .story-foot {
    position: absolute; left: 72px; right: 72px; bottom: 130px; z-index: 2;
    font-size: 21px; color: rgba(246,241,231,.76); letter-spacing: .04em;
  }
</style>
</head>
<body>${inner}</body>
</html>`
}

function convertPngsToJpeg(pairs) {
  if (!pairs.length) return
  const payloadJson = JSON.stringify(pairs)
  const tempScript = path.join(os.tmpdir(), `vinhedo-jpg-${Date.now()}-${Math.random().toString(16).slice(2)}.ps1`)
  const ps = `
Add-Type -AssemblyName System.Drawing
$items = @'
${payloadJson}
'@ | ConvertFrom-Json
$encoder = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
$ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]92)
foreach ($it in $items) {
  $bmp = [System.Drawing.Bitmap]::new($it.src)
  try {
    $dir = Split-Path -Parent $it.dst
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $bmp.Save($it.dst, $encoder, $ep)
    Write-Output ($it.dst + "|" + $bmp.Width + "x" + $bmp.Height)
  } finally {
    $bmp.Dispose()
  }
}
`
  fs.writeFileSync(tempScript, ps, 'utf8')
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tempScript], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
    })
    return out.trim().split(/\r?\n/).filter(Boolean)
  } finally {
    fs.rmSync(tempScript, { force: true })
  }
}

function renderBatch(specs) {
  if (!Array.isArray(specs) || !specs.length) {
    throw new Error('Manifesto do compositor vazio.')
  }
  const browser = findBrowser()
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vinhedo-comp-'))
  const userDataDir = path.join(workDir, 'profile')
  fs.mkdirSync(userDataDir, { recursive: true })
  const pairs = []

  try {
    specs.forEach((spec, idx) => {
      const width = Number(spec.width) || (spec.formato === 'Story' ? 1080 : 1080)
      const height = Number(spec.height) || (spec.formato === 'Story' ? 1920 : 1350)
      const htmlPath = path.join(workDir, `slide-${idx}.html`)
      const pngPath = path.join(workDir, `slide-${idx}.png`)
      const dstPath = path.resolve(spec.saida)
      fs.mkdirSync(path.dirname(dstPath), { recursive: true })

      const html = buildSlideHtml(spec, width, height)
      fs.writeFileSync(htmlPath, html, 'utf8')

      const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/')
      execFileSync(
        browser,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-extensions',
          `--user-data-dir=${userDataDir}`,
          `--window-size=${width},${height}`,
          '--force-device-scale-factor=1',
          '--hide-scrollbars',
          '--virtual-time-budget=2500',
          `--screenshot=${pngPath}`,
          fileUrl,
        ],
        { windowsHide: true, timeout: 25000, stdio: 'pipe' }
      )

      if (!fs.existsSync(pngPath)) {
        throw new Error('Falha ao capturar slide ' + (idx + 1))
      }
      pairs.push({ src: pngPath, dst: dstPath, width, height })
    })

    const converted = convertPngsToJpeg(pairs)
    return pairs.map((p, i) => ({
      saida: p.dst,
      width: p.width,
      height: p.height,
      bytes: fs.statSync(p.dst).size,
      report: converted[i] || '',
    }))
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}

module.exports = {
  buildSlideHtml,
  findBrowser,
  renderBatch,
}
