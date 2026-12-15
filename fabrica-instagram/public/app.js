(() => {
  'use strict'

  const STATUS_LABELS = {
    ocioso: 'Ocioso',
    trabalhando: 'Trabalhando',
    revisando: 'Revisando',
    publicando: 'Publicando',
    aguardando: 'Aguardando',
    standby: 'Fase 2 · Standby',
    erro: 'Erro',
  }

  const PIECE_LABELS = {
    pendente: 'Aguardando aprovação',
    aprovado: 'Aprovada',
    ajuste: 'Ajuste solicitado',
    descartado: 'Descartada',
    reservado: 'Envio reservado',
    agendada: 'Agendada na Meta',
    incerto: 'Conferir na Meta',
    publicado: 'Publicada',
  }

  const QA_LABELS = {
    aprovado: 'QA Aprovado',
    reprovado: 'QA Reprovado',
    pendente: 'QA Pendente',
  }

  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

  const FALLBACK_MATRIX = [
    { diaSemana: 1, sigla: 'Seg', nome: 'Segunda', pecas: [{ id: 'A', formato: 'Carrossel', horario: '18:30', papel: 'Carrossel "Verdade sem filtro / Erro comum" (4–5 slides, sem preço)' }, { id: 'B', formato: 'Story', horario: '12:00', papel: 'Story teaser de provocação/conversa no Direct' }], objetivoAlgoritmo: 'Parar o scroll + salvamentos e envios no Direct' },
    { diaSemana: 2, sigla: 'Ter', nome: 'Terça', pecas: [{ id: 'A', formato: 'Feed', horario: '18:30', papel: 'Feed curadoria de amigo ("Se você gosta de X, prova esse Y", sem preço)' }, { id: 'B', formato: 'Story', horario: '12:30', papel: 'Story oferta 10% OFF (curta ou responda para garantir)' }], objetivoAlgoritmo: 'Curiosidade + desejo pelo rótulo + venda no Story' },
    { diaSemana: 3, sigla: 'Qua', nome: 'Quarta', pecas: [{ id: 'A', formato: 'Carrossel', horario: '18:30', papel: 'Carrossel "Comida real + Vinho real" (pizza, churrasco, massa, queijo — sem preço)' }, { id: 'B', formato: 'Story', horario: '19:30', papel: 'Story oferta 10% OFF do vinho da mesa (curta ou responda para garantir)' }], objetivoAlgoritmo: 'Desejo imediato + envios no Direct + conversão' },
    { diaSemana: 4, sigla: 'Qui', nome: 'Quinta', pecas: [{ id: 'A', formato: 'Feed', horario: '18:30', papel: 'Feed opinião direta / provocação leve de mesa (sem preço)' }, { id: 'B', formato: 'Story', horario: '12:30', papel: 'Story bate-papo rápido convidando a responder no Direct' }], objetivoAlgoritmo: 'Comentários, alcance orgânico e retenção' },
    { diaSemana: 5, sigla: 'Sex', nome: 'Sexta', pecas: [{ id: 'A', formato: 'Carrossel', horario: '17:30', papel: 'Carrossel "O que levar hoje: guia de fim de semana por ocasião" (sem preço)' }, { id: 'B', formato: 'Story', horario: '19:00', papel: 'Story oferta de sexta 10% OFF (curta ou responda para garantir)' }], objetivoAlgoritmo: 'Salvamentos + intenção de compra no pico de sexta' },
    { diaSemana: 6, sigla: 'Sáb', nome: 'Sábado', pecas: [{ id: 'A', formato: 'Feed', horario: '11:30', papel: 'Feed cena viva pronta pra abrir (comida apetitosa / mão servindo / varanda — sem preço)' }, { id: 'B', formato: 'Story', horario: '16:30', papel: 'Story oferta de sábado 10% OFF (curta ou responda para garantir)' }], objetivoAlgoritmo: 'Desejo imediato + conversão no sábado' },
    { diaSemana: 0, sigla: 'Dom', nome: 'Domingo', pecas: [{ id: 'A', formato: 'Story', horario: '11:30', papel: 'Story leve de almoço / conversa no Direct (sem preço)' }, { id: 'B', formato: 'Story', horario: '18:30', papel: 'Story oferta 10% OFF (curta ou responda para garantir)' }], objetivoAlgoritmo: 'Conversa de domingo + pedidos sem spam de feed' },
  ]

  function parseBoot() {
    const el = document.getElementById('fabrica-boot')
    if (!el) return { token: '', snapshot: {}, notice: '' }
    try {
      return JSON.parse(el.textContent || '{}')
    } catch {
      return { token: '', snapshot: {}, notice: '' }
    }
  }

  const boot = parseBoot()

  const state = {
    token: boot.token || '',
    snapshot: boot.snapshot || {},
    catalog: null,
    selectedWeekDay: boot.snapshot?.gradeLote?.diaSemana ?? boot.snapshot?.gradeHoje?.diaSemana ?? 1,
    weekDayManuallySelected: false,
    activeStationId: null,
    drawerTab: 'logs',
    drawerData: null,
    drawerLoading: false,
    drawerError: '',
    docDrafts: new Map(),
    docDirty: new Map(),
    docSaveNotice: '',
    conversaDrafts: new Map(),
    acervoOpen: false,
    acervoLoading: false,
    acervoError: '',
    acervoData: null,
    acervoSearch: '',
    acervoFilter: 'all',
    acervoUrlDrafts: new Map(),
    pieceNotes: new Map(),
    pieceEdits: new Map(),
    carouselSlide: new Map(),
    dryRunPlans: new Map(),
    healthOpen: false,
    healthTest: null,
    healthTesting: false,
    alertas: [],
    webhookConfigurado: false,
    metrics: null,
    metricsLoading: false,
    sseStatus: navigator.onLine === false ? 'offline' : 'connecting',
    eventSource: null,
    reconnectTimer: null,
    refreshTimer: null,
    confirmAction: null,
  }

  // ---------------- Helpers ----------------
  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function safeHex(color, fallback) {
    return /^#[0-9a-f]{3,6}$/i.test(String(color || '').trim()) ? String(color).trim() : fallback
  }

  function safeHref(raw) {
    if (typeof raw !== 'string' || !raw.startsWith('https://')) return ''
    try {
      const u = new URL(raw)
      return u.protocol === 'https:' ? u.href : ''
    } catch {
      return ''
    }
  }

  function formatTimeShort(iso) {
    if (!iso) return ''
    try {
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16)
      return new Intl.DateTimeFormat('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(d)
    } catch {
      return String(iso)
    }
  }

  function showToast(message, tone = 'info') {
    const region = document.getElementById('toast-region')
    if (!region || !message) return
    const item = document.createElement('div')
    item.className = `toast ${tone === 'success' ? 'is-success' : tone === 'error' ? 'is-error' : ''}`
    item.textContent = message
    region.appendChild(item)
    setTimeout(() => {
      item.remove()
    }, 4200)
  }

  function showBanner(message, tone = 'error') {
    const banner = document.getElementById('global-banner')
    if (!banner) return
    if (!message) {
      banner.hidden = true
      banner.innerHTML = ''
      return
    }
    banner.hidden = false
    banner.className = `global-banner ${tone === 'success' ? 'is-success' : tone === 'warning' ? 'is-warning' : 'is-error'}`
    banner.innerHTML = `<span>${esc(message)}</span><button type="button" class="btn btn-ghost btn-sm" id="btn-dismiss-banner">Fechar</button>`
    const closeBtn = document.getElementById('btn-dismiss-banner')
    if (closeBtn) closeBtn.addEventListener('click', () => showBanner(''))
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    })
    let data = null
    try {
      data = await res.json()
    } catch {
      data = null
    }
    if (!res.ok || (data && data.ok === false)) {
      const err = new Error(data?.error || `Falha na solicitação (${res.status}). Tente novamente.`)
      err.status = res.status
      err.data = data
      throw err
    }
    return data
  }

  function apiPost(url, payload = {}) {
    return apiJson(url, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'))
      reader.readAsDataURL(file)
    })
  }

  function setBusy(btn, busy, busyText) {
    if (!btn) return
    if (!btn.dataset.origText) btn.dataset.origText = btn.textContent.trim()
    btn.disabled = busy
    btn.classList.toggle('is-busy', busy)
    const labelEl = btn.querySelector('.btn-label') || btn
    labelEl.textContent = busy ? (busyText || 'Processando...') : btn.dataset.origText
  }

  function openConfirm({ title, description, confirmLabel = 'Confirmar', onConfirm }) {
    const backdrop = document.getElementById('confirm-backdrop')
    const titleEl = document.getElementById('confirm-title')
    const descEl = document.getElementById('confirm-desc')
    const okBtn = document.getElementById('btn-confirm-ok')
    if (!backdrop || !titleEl || !descEl || !okBtn) return
    titleEl.textContent = title
    descEl.textContent = description
    okBtn.textContent = confirmLabel
    state.confirmAction = onConfirm
    backdrop.hidden = false
    okBtn.focus()
  }

  function closeConfirm() {
    const backdrop = document.getElementById('confirm-backdrop')
    if (backdrop) backdrop.hidden = true
    state.confirmAction = null
  }

  function mixHex(hex, targetHex, ratio) {
    const parse = (h) => {
      const clean = String(h || '').replace('#', '')
      const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean
      if (!/^[0-9a-f]{6}$/i.test(full)) return [128, 96, 80]
      return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
    }
    const [r1, g1, b1] = parse(hex)
    const [r2, g2, b2] = parse(targetHex)
    const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)))
    const toHex = (n) => clamp(n).toString(16).padStart(2, '0')
    return `#${toHex(r1 + (r2 - r1) * ratio)}${toHex(g1 + (g2 - g1) * ratio)}${toHex(b1 + (b2 - b1) * ratio)}`
  }

  function isTomorrowIso(hojeStr, targetStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hojeStr || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(targetStr || ''))) {
      return false
    }
    const nextDay = new Date(Date.parse(`${hojeStr}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
    return targetStr === nextDay
  }

  // ---------------- Painterly Wine-Studio Bench Characters ----------------
  function buildWorkerSvg(station) {
    const b = station.bancada || {}
    const uid = esc(station.id || 'worker').replace(/[^a-z0-9_-]/gi, '')
    const skin = safeHex(b.corPele, '#ddaa7f')
    const skinHi = mixHex(skin, '#fff3df', 0.34)
    const skinLo = mixHex(skin, '#6a3824', 0.24)
    const hair = safeHex(b.corCabelo, '#4b3026')
    const hairHi = mixHex(hair, '#c99768', 0.26)
    const hairLo = mixHex(hair, '#1f120e', 0.38)
    const outline = '#362018'

    const sharedDefs = `
      <linearGradient id="skin-${uid}" x1="22%" y1="10%" x2="82%" y2="92%">
        <stop offset="0%" stop-color="${skinHi}"/>
        <stop offset="58%" stop-color="${skin}"/>
        <stop offset="100%" stop-color="${skinLo}"/>
      </linearGradient>
      <linearGradient id="hair-${uid}" x1="20%" y1="8%" x2="84%" y2="95%">
        <stop offset="0%" stop-color="${hairHi}"/>
        <stop offset="52%" stop-color="${hair}"/>
        <stop offset="100%" stop-color="${hairLo}"/>
      </linearGradient>
      <linearGradient id="pants-${uid}" x1="18%" y1="0%" x2="84%" y2="100%">
        <stop offset="0%" stop-color="#473532"/>
        <stop offset="100%" stop-color="#2b1e1b"/>
      </linearGradient>
      <radialGradient id="lamp-${uid}" cx="36%" cy="22%" r="65%">
        <stop offset="0%" stop-color="rgba(255, 224, 163, 0.36)"/>
        <stop offset="100%" stop-color="rgba(255, 224, 163, 0)"/>
      </radialGradient>
    `

    const floorShadow = `<ellipse cx="48" cy="121" rx="25" ry="4.8" fill="rgba(36, 20, 14, 0.34)"/>`
    const legsAndBoots = `
      <path d="M36 86 C35 98, 35 107, 36 114 L44 114 C45 104, 46 95, 48 89 C50 95, 51 104, 52 114 L60 114 C61 107, 61 98, 60 86 Z"
            fill="url(#pants-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M34 113 C33 117, 34 120, 39 120 C43 120, 45 119, 45 115 L44 113 Z"
            fill="#4d2c1e" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M51 113 L51 115 C51 119, 53 120, 58 120 C62 120, 63 117, 62 113 Z"
            fill="#4d2c1e" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
    `

    if (station.id === '01-pauta') {
      return `<svg class="worker-svg" viewBox="0 0 96 128" aria-hidden="true">
        <defs>
          ${sharedDefs}
          <linearGradient id="shirt-${uid}" x1="18%" y1="0%" x2="86%" y2="100%">
            <stop offset="0%" stop-color="#fbf3e4"/>
            <stop offset="100%" stop-color="#dfd0b6"/>
          </linearGradient>
          <linearGradient id="vest-${uid}" x1="20%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stop-color="#cb6e49"/>
            <stop offset="60%" stop-color="#a84e30"/>
            <stop offset="100%" stop-color="#7c331c"/>
          </linearGradient>
        </defs>
        ${floorShadow}
        ${legsAndBoots}
        <!-- Cream shirt sleeves & torso -->
        <path d="M29 58 C23 64, 21 75, 25 83 L33 81 C32 74, 33 68, 36 63 Z"
              fill="url(#shirt-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M67 58 C73 64, 75 74, 71 82 L63 80 C64 73, 63 67, 60 63 Z"
              fill="url(#shirt-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M33 52 C38 48, 58 48, 63 52 C66 64, 65 78, 63 89 C55 91, 41 91, 33 89 C31 78, 30 64, 33 52 Z"
              fill="url(#shirt-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Terracotta waistcoat -->
        <path d="M35 51 L43 53 L48 64 L53 53 L61 51 C63 63, 63 77, 61 88 C55 90, 41 90, 35 88 C33 77, 33 63, 35 51 Z"
              fill="url(#vest-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M48 64 L48 89" stroke="${outline}" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="44.5" cy="70" r="1.4" fill="#e5be73"/>
        <circle cx="44.5" cy="79" r="1.4" fill="#e5be73"/>
        <!-- Neck & Head -->
        <path d="M43 44 L43 52 C46 54, 50 54, 53 52 L53 44 Z" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M32 32 C31 20, 39 14, 48 14 C57 14, 65 20, 64 32 C64 41, 57 47, 48 47 C39 47, 32 41, 32 32 Z"
              fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2"/>
        <!-- Natural wavy hair -->
        <path d="M31 31 C29 20, 36 11, 48 11 C60 11, 67 19, 65 31 C63 24, 58 20, 52 21 C47 22, 41 19, 36 23 C33 25, 32 28, 31 31 Z"
              fill="url(#hair-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M39 16 C44 13, 52 13, 57 16" fill="none" stroke="${hairHi}" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>
        <!-- Cheek warmth & friendly face -->
        <ellipse cx="38" cy="37" rx="3.2" ry="1.8" fill="rgba(205, 112, 88, 0.28)"/>
        <ellipse cx="58" cy="37" rx="3.2" ry="1.8" fill="rgba(205, 112, 88, 0.28)"/>
        <path d="M39 27 Q42 25.2 44.5 27" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M51.5 27 Q54 25.2 57 27" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <ellipse cx="42" cy="32" rx="2.1" ry="2.5" fill="#2a1711"/>
        <circle cx="41.3" cy="31" r="0.85" fill="#fff7ec"/>
        <ellipse cx="54" cy="32" rx="2.1" ry="2.5" fill="#2a1711"/>
        <circle cx="53.3" cy="31" r="0.85" fill="#fff7ec"/>
        <!-- Round editorial glasses -->
        <circle cx="42" cy="32" r="4.6" fill="rgba(255, 248, 232, 0.14)" stroke="#5b3a24" stroke-width="1.7"/>
        <circle cx="54" cy="32" r="4.6" fill="rgba(255, 248, 232, 0.14)" stroke="#5b3a24" stroke-width="1.7"/>
        <path d="M46.6 32 Q48 31 49.4 32" fill="none" stroke="#5b3a24" stroke-width="1.6"/>
        <path d="M44.5 40 Q48 42.6 51.5 40" fill="none" stroke="${outline}" stroke-width="1.7" stroke-linecap="round"/>
        <!-- Editorial notebook & fountain pen -->
        <g class="worker-prop-notebook">
          <path d="M24 75 L44 71 C46 71, 47 72, 47 74 L46 88 C46 90, 45 91, 43 91 L24 93 C22 93, 21 92, 21 90 L22 77 C22 76, 23 75, 24 75 Z"
                fill="#732537" stroke="${outline}" stroke-width="2" stroke-linejoin="round"/>
          <path d="M26 76 L43 73 L43 88 L26 90 Z" fill="#fbf2e2" stroke="${outline}" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M29 79 L40 77.5 M29 83 L39 81.5" stroke="#b99c80" stroke-width="1.3" stroke-linecap="round"/>
          <circle cx="26" cy="82" r="3.4" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
        </g>
        <g class="worker-prop-pen">
          <circle cx="67" cy="81" r="3.6" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
          <path d="M68 79 L52 70 L50 72 L66 82 Z" fill="#7c273b" stroke="${outline}" stroke-width="1.7" stroke-linejoin="round"/>
          <path d="M52 70 L48 69 L50 72 Z" fill="#e2ba6a" stroke="${outline}" stroke-width="1.3" stroke-linejoin="round"/>
        </g>
        <ellipse cx="44" cy="36" rx="26" ry="30" fill="url(#lamp-${uid})" pointer-events="none"/>
      </svg>`
    }

    if (station.id === '02-fotografia-carrossel') {
      return `<svg class="worker-svg" viewBox="0 0 96 128" aria-hidden="true">
        <defs>
          ${sharedDefs}
          <linearGradient id="olive-${uid}" x1="15%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stop-color="#879a6f"/>
            <stop offset="55%" stop-color="#647751"/>
            <stop offset="100%" stop-color="#455437"/>
          </linearGradient>
          <radialGradient id="lens-${uid}" cx="38%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#9bd0d8"/>
            <stop offset="45%" stop-color="#2c4452"/>
            <stop offset="100%" stop-color="#171e24"/>
          </radialGradient>
        </defs>
        ${floorShadow}
        ${legsAndBoots}
        <!-- Olive rolled-sleeve shirt -->
        <path d="M32 52 C38 48, 57 48, 63 52 C66 64, 65 78, 63 89 C55 91, 41 91, 33 89 C31 78, 30 64, 32 52 Z"
              fill="url(#olive-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Rolled sleeves & warm forearms -->
        <path d="M32 55 C26 59, 23 66, 23 71 L30 72 C31 68, 32 64, 35 61 Z"
              fill="url(#olive-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M23 71 C21 76, 24 80, 30 79 L35 76" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M63 55 C69 59, 72 66, 71 72 L64 72 C64 68, 63 64, 60 61 Z"
              fill="url(#olive-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M70 72 C71 77, 67 80, 61 79 L56 76" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linecap="round"/>
        <!-- Tan leather strap -->
        <path d="M38 51 C42 64, 49 71, 57 76" fill="none" stroke="#965d35" stroke-width="3.6" stroke-linecap="round"/>
        <path d="M38 51 C42 64, 49 71, 57 76" fill="none" stroke="${outline}" stroke-width="1.4" stroke-dasharray="1 28" stroke-linecap="round"/>
        <!-- Neck & Head -->
        <path d="M43 44 L43 52 C46 54, 50 54, 53 52 L53 44 Z" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M32 31 C32 20, 39 14, 48 14 C57 14, 64 20, 64 31 C64 41, 57 46, 48 46 C39 46, 32 41, 32 31 Z"
              fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2"/>
        <!-- Natural tousled hair -->
        <path d="M31 30 C30 18, 37 11, 48 11 C58 11, 66 18, 64 29 C61 23, 56 20, 50 20 C45 20, 41 18, 36 22 C33 24, 32 27, 31 30 Z"
              fill="url(#hair-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M40 15 C45 13, 53 13, 58 16" fill="none" stroke="${hairHi}" stroke-width="1.6" stroke-linecap="round" opacity="0.6"/>
        <!-- Friendly eyes & smile -->
        <ellipse cx="38" cy="36" rx="3" ry="1.7" fill="rgba(195, 102, 78, 0.25)"/>
        <ellipse cx="57" cy="36" rx="3" ry="1.7" fill="rgba(195, 102, 78, 0.25)"/>
        <path d="M38.5 26.5 Q41.5 24.8 44 26.5" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M51 26.5 Q53.5 24.8 56.5 26.5" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <ellipse cx="41.5" cy="31.5" rx="2.1" ry="2.5" fill="#2a1711"/>
        <circle cx="40.8" cy="30.5" r="0.85" fill="#fff7ec"/>
        <ellipse cx="53.5" cy="31.5" rx="2.1" ry="2.5" fill="#2a1711"/>
        <circle cx="52.8" cy="30.5" r="0.85" fill="#fff7ec"/>
        <path d="M44 39.5 Q47.5 42 51 39.5" fill="none" stroke="${outline}" stroke-width="1.7" stroke-linecap="round"/>
        <!-- Detailed DSLR Camera -->
        <g class="worker-prop-camera">
          <path d="M34 65 L40 65 L42 61 L51 61 L53 65 L59 65 C61 65, 62 66, 62 68 L62 81 C62 83, 61 84, 59 84 L34 84 C32 84, 31 83, 31 81 L31 68 C31 66, 32 65, 34 65 Z"
                fill="#352a2a" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
          <rect x="44" y="61" width="5" height="2.4" rx="1" fill="#d4b16a"/>
          <circle cx="45" cy="75" r="7.8" fill="#4c3e3d" stroke="${outline}" stroke-width="2"/>
          <circle cx="45" cy="75" r="5.3" fill="url(#lens-${uid})" stroke="#1f1717" stroke-width="1.4"/>
          <circle cx="43.2" cy="73.2" r="1.6" fill="#fff8e8" opacity="0.85"/>
          <circle cx="47" cy="77" r="0.8" fill="#ffe0a6" opacity="0.7"/>
          <circle cx="32" cy="76" r="3.5" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
          <circle cx="59" cy="76" r="3.5" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
          <circle class="worker-prop-flash" cx="46.5" cy="61.5" r="9" fill="rgba(255, 245, 214, 0.75)" opacity="0"/>
        </g>
        <ellipse cx="44" cy="38" rx="26" ry="30" fill="url(#lamp-${uid})" pointer-events="none"/>
      </svg>`
    }

    if (station.id === '03-video') {
      return `<svg class="worker-svg" viewBox="0 0 96 128" aria-hidden="true">
        <defs>
          ${sharedDefs}
          <linearGradient id="burg-${uid}" x1="18%" y1="5%" x2="86%" y2="95%">
            <stop offset="0%" stop-color="#8b3448"/>
            <stop offset="56%" stop-color="#672030"/>
            <stop offset="100%" stop-color="#44131e"/>
          </linearGradient>
        </defs>
        ${floorShadow}
        ${legsAndBoots}
        <!-- Deep burgundy pullover -->
        <path d="M29 57 C23 64, 22 76, 27 83 L35 81 C33 75, 34 68, 37 64 Z"
              fill="url(#burg-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M67 57 C73 64, 74 76, 69 83 L61 81 C63 75, 62 68, 59 64 Z"
              fill="url(#burg-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M32 52 C38 48, 58 48, 64 52 C67 64, 66 78, 63 89 C55 91, 41 91, 33 89 C30 78, 29 64, 32 52 Z"
              fill="url(#burg-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Ribbed collar & cuffs -->
        <path d="M40 50 C44 54, 52 54, 56 50 C54 47, 42 47, 40 50 Z"
              fill="#551927" stroke="${outline}" stroke-width="2" stroke-linejoin="round"/>
        <!-- Calm resting hands -->
        <path d="M34 80 C40 84, 56 84, 62 80" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round" opacity="0.45"/>
        <ellipse cx="43" cy="82" rx="4.2" ry="3.2" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
        <ellipse cx="53" cy="82" rx="4.2" ry="3.2" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
        <!-- Neck & Head -->
        <path d="M43 44 L43 51 C46 53, 50 53, 53 51 L53 44 Z" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M32 31 C32 20, 39 14, 48 14 C57 14, 64 20, 64 31 C64 41, 57 46, 48 46 C39 46, 32 41, 32 31 Z"
              fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2"/>
        <!-- Hair -->
        <path d="M30 33 C29 19, 36 11, 48 11 C60 11, 67 19, 66 33 C63 26, 58 21, 51 20 C45 19, 39 22, 34 26 C32 28, 31 31, 30 33 Z"
              fill="url(#hair-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Serene resting expression -->
        <ellipse cx="38" cy="36" rx="3" ry="1.6" fill="rgba(205, 112, 88, 0.22)"/>
        <ellipse cx="58" cy="36" rx="3" ry="1.6" fill="rgba(205, 112, 88, 0.22)"/>
        <path d="M39 27 Q42 25.6 44.5 27" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M51.5 27 Q54 25.6 57 27" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <ellipse cx="42" cy="32" rx="2" ry="2.4" fill="#2a1711"/>
        <circle cx="41.3" cy="31.1" r="0.8" fill="#fff7ec"/>
        <ellipse cx="54" cy="32" rx="2" ry="2.4" fill="#2a1711"/>
        <circle cx="53.3" cy="31.1" r="0.8" fill="#fff7ec"/>
        <path d="M44.5 39.5 Q48 41.5 51.5 39.5" fill="none" stroke="${outline}" stroke-width="1.7" stroke-linecap="round"/>
        <!-- Studio headphones resting cleanly around neck -->
        <path d="M37 49 C38 61, 58 61, 59 49" fill="none" stroke="#3c2620" stroke-width="3.6" stroke-linecap="round"/>
        <ellipse cx="36" cy="54" rx="4.2" ry="5.6" transform="rotate(-12 36 54)" fill="#4b312a" stroke="${outline}" stroke-width="2"/>
        <ellipse cx="36" cy="54" rx="2.1" ry="3.2" transform="rotate(-12 36 54)" fill="#c89e58"/>
        <ellipse cx="60" cy="54" rx="4.2" ry="5.6" transform="rotate(12 60 54)" fill="#4b312a" stroke="${outline}" stroke-width="2"/>
        <ellipse cx="60" cy="54" rx="2.1" ry="3.2" transform="rotate(12 60 54)" fill="#c89e58"/>
      </svg>`
    }

    if (station.id === '04-revisao-qa') {
      return `<svg class="worker-svg" viewBox="0 0 96 128" aria-hidden="true">
        <defs>
          ${sharedDefs}
          <linearGradient id="cream-${uid}" x1="18%" y1="0%" x2="86%" y2="100%">
            <stop offset="0%" stop-color="#fcf4e6"/>
            <stop offset="100%" stop-color="#e3d2b6"/>
          </linearGradient>
          <linearGradient id="apron-${uid}" x1="18%" y1="8%" x2="85%" y2="95%">
            <stop offset="0%" stop-color="#ebd39e"/>
            <stop offset="56%" stop-color="#cfad6b"/>
            <stop offset="100%" stop-color="#a88444"/>
          </linearGradient>
        </defs>
        ${floorShadow}
        ${legsAndBoots}
        <!-- Cream shirt -->
        <path d="M29 58 C23 64, 21 75, 25 83 L33 81 C32 74, 33 68, 36 63 Z"
              fill="url(#cream-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M67 58 C73 64, 75 74, 71 82 L63 80 C64 73, 63 67, 60 63 Z"
              fill="url(#cream-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M33 52 C38 48, 58 48, 63 52 C66 64, 65 78, 63 89 C55 91, 41 91, 33 89 C31 78, 30 64, 33 52 Z"
              fill="url(#cream-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <!-- Sommelier beige/gold bib apron -->
        <path d="M40 50 L40 60 L35 62 C33 74, 33 89, 34 100 C43 102, 53 102, 62 100 C63 89, 63 74, 61 62 L56 60 L56 50"
              fill="url(#apron-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M34 73 L62 73" stroke="#9b7739" stroke-width="2" stroke-linecap="round"/>
        <path d="M41 80 L55 80 L54 90 L42 90 Z" fill="#dfc182" stroke="${outline}" stroke-width="1.6" stroke-linejoin="round"/>
        <!-- Neck & Head -->
        <path d="M43 44 L43 52 C46 54, 50 54, 53 52 L53 44 Z" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M32 32 C31 20, 39 14, 48 14 C57 14, 65 20, 64 32 C64 41, 57 47, 48 47 C39 47, 32 41, 32 32 Z"
              fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2"/>
        <!-- Swept auburn hair -->
        <path d="M31 32 C29 19, 37 11, 48 11 C59 11, 67 19, 65 32 C62 24, 56 20, 49 20 C43 20, 38 22, 34 26 C32 28, 31 30, 31 32 Z"
              fill="url(#hair-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M38 16 C44 13, 52 13, 58 16" fill="none" stroke="${hairHi}" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>
        <!-- Attentive expression -->
        <ellipse cx="38" cy="37" rx="3" ry="1.7" fill="rgba(205, 112, 88, 0.28)"/>
        <ellipse cx="58" cy="37" rx="3" ry="1.7" fill="rgba(205, 112, 88, 0.28)"/>
        <path d="M39 26.8 Q42 24.8 44.5 26.8" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M51.5 26.8 Q54 24.8 57 26.8" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
        <ellipse cx="42" cy="32" rx="2.1" ry="2.5" fill="#2a1711"/>
        <circle cx="41.3" cy="31" r="0.85" fill="#fff7ec"/>
        <ellipse cx="54" cy="32" rx="2.1" ry="2.5" fill="#2a1711"/>
        <circle cx="53.3" cy="31" r="0.85" fill="#fff7ec"/>
        <path d="M44.5 39.8 Q48 42.2 51.5 39.8" fill="none" stroke="${outline}" stroke-width="1.7" stroke-linecap="round"/>
        <!-- Clipboard in left hand -->
        <g class="worker-prop-clipboard">
          <rect x="18" y="71" width="17" height="22" rx="2.5" fill="#7c4e30" stroke="${outline}" stroke-width="2"/>
          <rect x="23" y="69" width="7" height="3.5" rx="1" fill="#d4aa5e" stroke="${outline}" stroke-width="1.4"/>
          <rect x="20.5" y="74" width="12" height="16" rx="1" fill="#fbf3e4"/>
          <path d="M23 78 L30 78 M23 82 L30 82 M23 86 L28 86" stroke="#b39376" stroke-width="1.4" stroke-linecap="round"/>
          <circle cx="26" cy="82" r="3.4" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
        </g>
        <!-- Brass magnifying glass in right hand -->
        <g class="worker-prop-loupe">
          <path d="M68 80 L74 71" stroke="#6d4329" stroke-width="3.4" stroke-linecap="round"/>
          <path d="M68 80 L74 71" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
          <circle cx="77" cy="64" r="7.5" fill="rgba(232, 245, 248, 0.45)" stroke="#c99b4a" stroke-width="2.8"/>
          <circle cx="77" cy="64" r="8.6" fill="none" stroke="${outline}" stroke-width="1.5"/>
          <path d="M73.5 60.5 Q76 58.5 79 59.5" fill="none" stroke="#fffaf0" stroke-width="1.5" stroke-linecap="round"/>
          <circle cx="67" cy="81" r="3.5" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
        </g>
        <ellipse cx="44" cy="36" rx="26" ry="30" fill="url(#lamp-${uid})" pointer-events="none"/>
      </svg>`
    }

    // 05-publicacao: slate-blue cardigan + warm editorial tablet & mug
    return `<svg class="worker-svg" viewBox="0 0 96 128" aria-hidden="true">
      <defs>
        ${sharedDefs}
        <linearGradient id="cardigan-${uid}" x1="18%" y1="5%" x2="86%" y2="95%">
          <stop offset="0%" stop-color="#6a8396"/>
          <stop offset="56%" stop-color="#4e6475"/>
          <stop offset="100%" stop-color="#344552"/>
        </linearGradient>
        <radialGradient id="tablet-glow-${uid}" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stop-color="rgba(255, 224, 150, 0.85)"/>
          <stop offset="100%" stop-color="rgba(255, 224, 150, 0)"/>
        </radialGradient>
      </defs>
      ${floorShadow}
      ${legsAndBoots}
      <!-- Inner cream tee & slate-blue cardigan -->
      <path d="M29 58 C23 64, 21 75, 25 83 L33 81 C32 74, 33 68, 36 63 Z"
            fill="url(#cardigan-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M67 58 C73 64, 75 74, 71 82 L63 80 C64 73, 63 67, 60 63 Z"
            fill="url(#cardigan-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M33 52 C38 48, 58 48, 63 52 C66 64, 65 78, 63 89 C55 91, 41 91, 33 89 C31 78, 30 64, 33 52 Z"
            fill="url(#cardigan-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M41 50 L48 68 L55 50 Z" fill="#f5ead8" stroke="${outline}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M48 68 L48 89" stroke="${outline}" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="44.5" cy="73" r="1.3" fill="#c79e63"/>
      <circle cx="44.5" cy="81" r="1.3" fill="#c79e63"/>
      <!-- Neck & Head -->
      <path d="M43 44 L43 52 C46 54, 50 54, 53 52 L53 44 Z" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M32 32 C31 20, 39 14, 48 14 C57 14, 65 20, 64 32 C64 41, 57 47, 48 47 C39 47, 32 41, 32 32 Z"
            fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2.2"/>
      <!-- Textured short hair -->
      <path d="M31 29 C30 18, 37 11, 48 11 C59 11, 66 18, 65 29 C62 23, 56 20, 48 20 C40 20, 34 23, 31 29 Z"
            fill="url(#hair-${uid})" stroke="${outline}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M38 15 C44 13, 52 13, 58 15" fill="none" stroke="${hairHi}" stroke-width="1.6" stroke-linecap="round" opacity="0.55"/>
      <!-- Warm expression -->
      <ellipse cx="38" cy="37" rx="3" ry="1.7" fill="rgba(195, 102, 78, 0.22)"/>
      <ellipse cx="58" cy="37" rx="3" ry="1.7" fill="rgba(195, 102, 78, 0.22)"/>
      <path d="M39 27 Q42 25.2 44.5 27" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M51.5 27 Q54 25.2 57 27" fill="none" stroke="${outline}" stroke-width="1.6" stroke-linecap="round"/>
      <ellipse cx="42" cy="32" rx="2.1" ry="2.5" fill="#2a1711"/>
      <circle cx="41.3" cy="31" r="0.85" fill="#fff7ec"/>
      <ellipse cx="54" cy="32" rx="2.1" ry="2.5" fill="#2a1711"/>
      <circle cx="53.3" cy="31" r="0.85" fill="#fff7ec"/>
      <path d="M44.5 39.5 Q48 42 51.5 39.5" fill="none" stroke="${outline}" stroke-width="1.7" stroke-linecap="round"/>
      <!-- Warm editorial tablet -->
      <g class="worker-prop-tablet">
        <ellipse class="worker-prop-glow" cx="28" cy="79" rx="15" ry="13" fill="url(#tablet-glow-${uid})" opacity="0"/>
        <rect x="17" y="70" width="21" height="16" rx="3" transform="rotate(-8 27 78)" fill="#3b2923" stroke="${outline}" stroke-width="2"/>
        <rect x="19.5" y="72.5" width="16" height="11" rx="1.5" transform="rotate(-8 27 78)" fill="#f8ecd2"/>
        <path d="M22 76 L31 74.8 M22.5 79.5 L29 78.7" stroke="#8c3648" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="28" cy="83" r="3.4" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
      </g>
      <!-- Warm ceramic mug -->
      <g class="worker-prop-mug">
        <path d="M65 75 L73 75 C74 75, 74 84, 72 84 L66 84 C64 84, 64 75, 65 75 Z"
              fill="#e9dac3" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M73 77 C76 77, 76 82, 73 82" fill="none" stroke="${outline}" stroke-width="1.8"/>
        <path d="M68 72 Q67 69.5 69 67.5" fill="none" stroke="rgba(255, 246, 228, 0.72)" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="66" cy="81" r="3.4" fill="url(#skin-${uid})" stroke="${outline}" stroke-width="2"/>
      </g>
      <ellipse cx="44" cy="36" rx="26" ry="30" fill="url(#lamp-${uid})" pointer-events="none"/>
    </svg>`
  }

  // ---------------- Topbar & Health Rendering ----------------
  function renderTopbar() {
    const snap = state.snapshot || {}
    const config = snap.config || {}
    const saude = snap.saude || {}
    const pausada = config.pausada === 'true'
    const modo = config.modo_operacao === 'autopilot' ? 'autopilot' : 'homologacao'

    const clockEl = document.getElementById('clock-chip')
    if (clockEl) {
      clockEl.textContent = `${snap.agora || ''} · ${snap.fuso || 'America/Campo_Grande'}`
    }

    const btnHomolog = document.getElementById('btn-mode-homologacao')
    const btnAuto = document.getElementById('btn-mode-autopilot')
    if (btnHomolog && btnAuto) {
      btnHomolog.classList.toggle('is-active', modo === 'homologacao')
      btnHomolog.setAttribute('aria-pressed', modo === 'homologacao' ? 'true' : 'false')
      btnAuto.classList.toggle('is-active', modo === 'autopilot')
      btnAuto.setAttribute('aria-pressed', modo === 'autopilot' ? 'true' : 'false')
    }

    const btnPause = document.getElementById('btn-pause-toggle')
    if (btnPause) {
      btnPause.classList.toggle('is-paused', pausada)
      btnPause.setAttribute('aria-pressed', pausada ? 'true' : 'false')
      btnPause.textContent = pausada ? 'Retomar Fábrica' : 'Pausar Fábrica'
    }

    const btnProduce = document.getElementById('btn-produce-lot')
    if (btnProduce && !btnProduce.classList.contains('is-busy')) {
      const lock = snap.producaoAtiva || null
      const labelEl = btnProduce.querySelector('.btn-label') || btnProduce
      if (lock) {
        const lockLabel = lock.dia ? `Produção em andamento (${lock.dia})` : 'Produção em andamento'
        btnProduce.disabled = true
        labelEl.textContent = lockLabel
        btnProduce.dataset.origText = lockLabel
        btnProduce.title = `Produção em andamento para ${lock.dia || 'o próximo lote'} (iniciada por ${lock.origem || 'sistema'}). Aguarde finalizar.`
      } else if (pausada) {
        btnProduce.disabled = true
        labelEl.textContent = 'Produzir lote agora'
        btnProduce.dataset.origText = 'Produzir lote agora'
        btnProduce.title = 'Retome a fábrica para iniciar uma nova produção'
      } else {
        btnProduce.disabled = false
        labelEl.textContent = 'Produzir lote agora'
        btnProduce.dataset.origText = 'Produzir lote agora'
        btnProduce.title = 'Produz o próximo lote pendente na esteira'
      }
    }

    // SSE Pill
    const pillSse = document.getElementById('pill-sse')
    if (pillSse) {
      const textEl = pillSse.querySelector('.pill-text')
      pillSse.classList.remove('pill-green', 'pill-amber', 'pill-crimson', 'pill-slate')
      if (state.sseStatus === 'live') {
        pillSse.classList.add('pill-green')
        textEl.textContent = 'Ao vivo (SSE)'
      } else if (state.sseStatus === 'offline') {
        pillSse.classList.add('pill-crimson')
        textEl.textContent = 'Offline'
      } else {
        pillSse.classList.add('pill-amber')
        textEl.textContent = 'Reconectando...'
      }
    }

    // Supabase Pill
    const pillSupa = document.getElementById('btn-health-supabase')
    if (pillSupa) {
      const textEl = pillSupa.querySelector('.pill-text')
      pillSupa.classList.remove('pill-green', 'pill-amber', 'pill-crimson', 'pill-slate')
      const cat = state.catalog
      const storageOk = Boolean(saude.supabase?.storagePronto)
      if (cat && cat.supabaseOnline && storageOk) {
        pillSupa.classList.add('pill-green')
        textEl.textContent = `Supabase (${cat.totalVinhos})`
      } else if (cat && cat.supabaseOnline) {
        pillSupa.classList.add('pill-amber')
        textEl.textContent = `Catálogo (${cat.totalVinhos}) · Storage pend.`
      } else if (cat && !cat.supabaseOnline) {
        pillSupa.classList.add('pill-amber')
        textEl.textContent = cat.fonte === 'cache' ? 'Catálogo em cache' : 'Supabase indisponível'
      } else {
        pillSupa.classList.add(saude.supabase?.urlConfigurada ? 'pill-slate' : 'pill-amber')
        textEl.textContent = 'Supabase Catálogo'
      }
      pillSupa.setAttribute('aria-expanded', state.healthOpen ? 'true' : 'false')
    }

    // Meta Pill
    const pillMeta = document.getElementById('btn-health-meta')
    if (pillMeta) {
      const textEl = pillMeta.querySelector('.pill-text')
      const pend = Array.isArray(saude.pendencias) ? saude.pendencias : []
      const ready = Boolean(saude.meta?.prontaParaPublicar)
      pillMeta.classList.remove('pill-green', 'pill-amber', 'pill-crimson', 'pill-slate')
      pillMeta.classList.add(ready ? 'pill-green' : 'pill-amber')
      textEl.textContent = ready ? 'Meta Graph API' : `Meta (${pend.length} pend.)`
      pillMeta.setAttribute('aria-expanded', state.healthOpen ? 'true' : 'false')
    }

    renderHealthPanel()
  }

  function renderHealthPanel() {
    const panel = document.getElementById('health-panel')
    if (!panel) return
    panel.hidden = !state.healthOpen
    if (!state.healthOpen) return

    const saude = state.snapshot?.saude || {}
    const supa = saude.supabase || {}
    const meta = saude.meta || {}
    const video = saude.video || {}
    const videoAtivo = state.snapshot?.config?.video_fase2 === 'true'
    const pendencias = Array.isArray(saude.pendencias) ? saude.pendencias : []
    const cat = state.catalog

    const checkRow = (ok, label) =>
      `<li><span class="health-mark ${ok ? 'is-ok' : 'is-warn'}" aria-hidden="true">${ok ? '✓' : '!'}</span><span>${esc(label)}</span></li>`

    panel.innerHTML = `
      <div class="health-panel-grid">
        <div class="health-box">
          <div class="health-box-head">
            <h3 class="health-box-title">Supabase Catálogo &amp; Storage</h3>
            <span class="status-pill ${supa.storagePronto ? 'is-green' : 'is-amber'}">${supa.storagePronto ? 'Pronto' : 'Pendente'}</span>
          </div>
          <ul class="health-checklist">
            ${checkRow(Boolean(supa.urlConfigurada), 'VINHEDO_SUPABASE_URL configurada')}
            ${checkRow(Boolean(cat ? cat.supabaseOnline : supa.anonConfigurada), cat ? (cat.supabaseOnline ? `Catálogo online (${cat.totalVinhos} vinhos)` : `Catálogo via ${cat.fonte || 'offline'}${cat.erroSupabase ? ': ' + cat.erroSupabase : ''}`) : 'Leitura de catálogo via anon key')}
            ${checkRow(Boolean(supa.serviceRoleConfigurada), `VINHEDO_SUPABASE_SERVICE_ROLE_KEY (bucket ${supa.bucket || 'instagram-fabrica'})`)}
          </ul>
        </div>
        <div class="health-box">
          <div class="health-box-head">
            <h3 class="health-box-title">Meta Graph API (${esc(meta.graphVersion || 'v26.0')})</h3>
            <span class="status-pill ${meta.prontaParaPublicar ? 'is-green' : 'is-amber'}">${meta.prontaParaPublicar ? 'Pronta para publicar' : 'Modo Dry-Run / Homologação'}</span>
          </div>
          <ul class="health-checklist">
            ${checkRow(Boolean(meta.igUserIdConfigurado), 'META_IG_USER_ID (@vinhedovirtual)')}
            ${checkRow(Boolean(meta.tokenConfigurado), 'META_ACCESS_TOKEN (instagram_content_publish)')}
            ${checkRow(Boolean(meta.prontaParaPublicar), 'Publicação real habilitada')}
          </ul>
        </div>
        <div class="health-box">
          <div class="health-box-head">
            <h3 class="health-box-title">Pendências de configuração (.env.local)</h3>
            <span class="status-pill ${pendencias.length === 0 ? 'is-green' : 'is-amber'}">${pendencias.length}</span>
          </div>
          <ul class="health-checklist">
            ${
              pendencias.length
                ? pendencias.map((p) => checkRow(false, p)).join('')
                : checkRow(true, 'Nenhuma pendência encontrada. Todas as integrações estão prontas.')
            }
          </ul>
        </div>
        <div class="health-box">
          <div class="health-box-head">
            <h3 class="health-box-title">Fase 2 · Vídeo / Reels (03-video)</h3>
            <span class="status-pill ${video.ffmpegDisponivel ? 'is-green' : 'is-amber'}">${video.ffmpegDisponivel ? 'FFmpeg pronto' : 'FFmpeg não instalado'}</span>
          </div>
          <ul class="health-checklist">
            ${checkRow(videoAtivo, videoAtivo ? 'Estação 03-video ativa para Reels' : 'Standby (Fase 1: Feed, Carrossel e Story)')}
            ${checkRow(Boolean(video.ffmpegDisponivel), video.recomendacao || 'Motor de vídeo verificado')}
          </ul>
          <div class="health-box-actions">
            <button type="button" id="btn-toggle-video-fase2" class="btn btn-secondary btn-sm">${videoAtivo ? 'Pausar Fase 2 (Standby)' : 'Ativar Fase 2 (Reels)'}</button>
          </div>
        </div>
      </div>
      <div class="health-close-row">
        <button type="button" id="btn-test-connections" class="btn btn-primary btn-sm" ${state.healthTesting ? 'disabled' : ''}>${state.healthTesting ? 'Testando conexões...' : 'Testar conexão agora'}</button>
        <button type="button" id="btn-close-health" class="btn btn-secondary btn-sm">Fechar diagnóstico</button>
      </div>
      ${
        state.healthTest
          ? `
        <div class="qa-note-box ${state.healthTest.ok ? 'is-aprovado' : 'is-reprovado'}">
          <strong>Teste em tempo real (${esc(formatTimeShort(state.healthTest.verificadoEm))}):</strong>
          <div>• Supabase Storage: ${esc(state.healthTest.supabase?.mensagem || '')}</div>
          <div>• Meta Graph API: ${esc(state.healthTest.meta?.mensagem || '')}${
              state.healthTest.meta?.followersCount !== null && state.healthTest.meta?.followersCount !== undefined
                ? ` · ${state.healthTest.meta.followersCount} seguidores · ${state.healthTest.meta.mediaCount ?? 0} posts`
                : ''
            }</div>
          ${
            Array.isArray(state.healthTest.meta?.permissoes) && state.healthTest.meta.permissoes.length
              ? `<div>• Permissões ativas: ${state.healthTest.meta.permissoes.map((p) => `<code>${esc(p)}</code>`).join(' ')}</div>`
              : ''
          }
          ${
            Array.isArray(state.healthTest.meta?.avisos) && state.healthTest.meta.avisos.length
              ? state.healthTest.meta.avisos.map((a) => `<div>• Aviso: ${esc(a)}</div>`).join('')
              : ''
          }
          <div>• Alerta externo (Webhook): ${state.webhookConfigurado ? 'Ativo (FABRICA_ALERT_WEBHOOK_URL)' : 'Apenas no painel (opcional: configure FABRICA_ALERT_WEBHOOK_URL no Supabase para WhatsApp/e-mail)'}</div>
        </div>
      `
          : ''
      }
    `
    const testBtn = document.getElementById('btn-test-connections')
    if (testBtn) {
      testBtn.addEventListener('click', async () => {
        state.healthTesting = true
        renderHealthPanel()
        try {
          const result = await apiPost('/api/testar-conexoes', { token: state.token })
          state.healthTest = result
          if (result.saude) {
            state.snapshot.saude = result.saude
            renderTopbar()
          }
          showToast(result.ok ? 'Conexões Supabase e Meta validadas!' : 'Teste concluído com pendências — veja o diagnóstico.', result.ok ? 'success' : 'error')
        } catch (err) {
          showToast(err.message, 'error')
        } finally {
          state.healthTesting = false
          renderHealthPanel()
        }
      })
    }
    const closeBtn = document.getElementById('btn-close-health')
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        state.healthOpen = false
        renderTopbar()
      })
    }
    const videoToggleBtn = document.getElementById('btn-toggle-video-fase2')
    if (videoToggleBtn) {
      videoToggleBtn.addEventListener('click', () => {
        const nextVal = state.snapshot?.config?.video_fase2 === 'true' ? 'false' : 'true'
        updateConfig({ video_fase2: nextVal }, videoToggleBtn)
      })
    }
  }

  // ---------------- Living Factory Floor ----------------
  function mapPieceToStation(peca, estacoes) {
    const activeMatch = (estacoes || []).find(
      (s) =>
        s.pecaAtual === peca.id &&
        (!s.diaAtual || s.diaAtual === peca.dia) &&
        ['trabalhando', 'revisando', 'publicando', 'aguardando', 'erro'].includes(s.status)
    )
    if (activeMatch) return activeMatch.id

    if (['publicado', 'agendada', 'reservado', 'incerto', 'aprovado'].includes(peca.estado)) {
      return '05-publicacao'
    }
    if (peca.estado === 'ajuste') {
      return '02-fotografia-carrossel'
    }
    if (peca.estado === 'descartado') {
      return '04-revisao-qa'
    }
    if (peca.qaStatus === 'aprovado' || peca.qaStatus === 'reprovado' || (peca.slides && peca.slides.length > 0)) {
      return '04-revisao-qa'
    }
    return '01-pauta'
  }

  function renderStudioAndConveyor() {
    const baysEl = document.getElementById('studio-bays')
    const conveyorEl = document.getElementById('conveyor-grid')
    if (!baysEl || !conveyorEl) return

    const estacoes = state.snapshot?.estacoes || []
    const pecas = state.snapshot?.lote?.pecas || []

    baysEl.innerHTML = estacoes
      .map((s) => {
        const working = ['trabalhando', 'revisando', 'publicando'].includes(s.status)
        const isStandby = s.status === 'standby' || !s.ativo
        const isError = s.status === 'erro'
        const isSelected = state.activeStationId === s.id
        const openQuestions = Number(s.perguntasAbertas) || 0
        const hasQuestion = openQuestions > 0 || s.status === 'aguardando'
        const pct = Math.max(0, Math.min(100, Number(s.progresso) || 0))
        const statusText = STATUS_LABELS[s.status] || s.status

        return `
          <button
            type="button"
            class="station-bay ${working ? 'is-working' : ''} ${isStandby ? 'is-standby' : ''} ${isError ? 'is-error' : ''} ${isSelected ? 'is-selected' : ''} ${hasQuestion ? 'has-question' : ''}"
            data-station="${esc(s.id)}"
            data-status="${esc(s.status)}"
            data-anim="${esc(s.bancada?.anim || 'idle')}"
            aria-label="Estação ${esc(s.numero)} ${esc(s.titulo)} — ${esc(statusText)}${hasQuestion ? ' — Pergunta aguardando resposta' : ''}"
          >
            <span class="bay-lamp-glow" aria-hidden="true"></span>
            <span class="bay-flash" aria-hidden="true"></span>
            <span class="bay-badge">
              <span class="bay-badge-dot" aria-hidden="true"></span>
              <span class="bay-badge-num">${esc(s.numero)}</span>
              <span class="bay-badge-name">${esc(s.nome)}</span>
              ${hasQuestion ? '<span class="bay-question-pill">? Pergunta</span>' : ''}
              ${isStandby ? '<span class="bay-standby-tag">Fase 2</span>' : ''}
            </span>
            <span class="task-bubble">
              <span class="task-bubble-row">
                <span class="task-bubble-status">${esc(statusText)}</span>
                <span class="task-bubble-pct">${pct}%</span>
              </span>
              ${
                hasQuestion
                  ? `<span class="task-question-badge">? ${openQuestions > 1 ? `${openQuestions} perguntas aguardando` : 'Pergunta aguardando resposta'}</span>`
                  : ''
              }
              <span class="task-bubble-text">${esc(s.tarefa || s.descricao)}</span>
              <span class="task-progress-track">
                <span class="task-progress-fill" data-pct="${pct}"></span>
              </span>
            </span>
            <span class="worker-rig worker-figure" aria-hidden="true">
              <span class="worker-shadow"></span>
              ${buildWorkerSvg(s)}
            </span>
          </button>
        `
      })
      .join('')

    // Set progress bar widths via DOM (no inline style strings in HTML)
    baysEl.querySelectorAll('.task-progress-fill').forEach((bar) => {
      bar.style.width = `${Number(bar.dataset.pct) || 0}%`
    })

    baysEl.querySelectorAll('.station-bay').forEach((btn) => {
      btn.addEventListener('click', () => openInspector(btn.dataset.station))
    })

    // Conveyor 5 columns
    const grouped = new Map(estacoes.map((s) => [s.id, []]))
    for (const p of pecas) {
      const targetId = mapPieceToStation(p, estacoes)
      if (!grouped.has(targetId)) grouped.set(targetId, [])
      grouped.get(targetId).push(p)
    }

    conveyorEl.innerHTML = estacoes
      .map((s) => {
        const list = grouped.get(s.id) || []
        const isStandby = s.status === 'standby' || !s.ativo
        const laneHtml = list.length
          ? list
              .map(
                (p) => `
              <button
                type="button"
                class="conveyor-token"
                data-piece-target="piece-${esc(p.dia)}-${esc(p.id)}"
                title="${esc(p.vinho || p.titulo)} · ${esc(PIECE_LABELS[p.estado] || p.estado)}"
              >
                <span class="conveyor-token-id">${esc(p.id)}</span>
                <span class="conveyor-token-label">${esc(p.formato)}</span>
                <span class="conveyor-token-state">${esc(p.hora || '')}</span>
              </button>`
              )
              .join('')
          : `<span class="conveyor-empty">${isStandby ? 'Fase 2 em espera' : 'Sem peças nesta etapa'}</span>`

        return `
          <div class="conveyor-col ${isStandby ? 'is-standby' : ''}">
            <div>
              <div class="conveyor-col-head">
                <span class="conveyor-col-title">${esc(s.numero)} · ${esc(s.nome)}</span>
              </div>
              <div class="conveyor-col-role">${esc(s.papel)}</div>
            </div>
            <div class="conveyor-lane">${laneHtml}</div>
            <button type="button" class="conveyor-inspect-btn" data-inspect-station="${esc(s.id)}">Inspecionar →</button>
          </div>
        `
      })
      .join('')

    conveyorEl.querySelectorAll('[data-inspect-station]').forEach((btn) => {
      btn.addEventListener('click', () => openInspector(btn.dataset.inspectStation))
    })

    conveyorEl.querySelectorAll('[data-piece-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const card = document.getElementById(btn.dataset.pieceTarget)
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      })
    })
  }

  // ---------------- Weekly Strip ----------------
  function renderWeeklyStrip() {
    const stripEl = document.getElementById('weekly-strip')
    const detailEl = document.getElementById('weekly-detail')
    const summaryEl = document.getElementById('catalog-summary')
    if (!stripEl || !detailEl) return

    const snap = state.snapshot || {}
    const gradeHoje = snap.gradeHoje
    const gradeLote = snap.gradeLote
    const rawMatrix = state.catalog?.gradeSemanal || FALLBACK_MATRIX
    const byDay = new Map(rawMatrix.map((d) => [d.diaSemana, d]))
    if (gradeHoje) byDay.set(gradeHoje.diaSemana, gradeHoje)
    if (gradeLote) byDay.set(gradeLote.diaSemana, gradeLote)

    const activeLotsByWeekday = new Map()
    for (const r of snap.lote?.resumoDiasAtivos || []) {
      if (!activeLotsByWeekday.has(r.diaSemana)) {
        activeLotsByWeekday.set(r.diaSemana, r)
      }
    }

    const todayIdx = gradeHoje?.diaSemana ?? new Date().getDay()
    const lotIdx = gradeLote?.diaSemana ?? null
    const ordered = WEEK_ORDER.map((idx) => byDay.get(idx)).filter(Boolean)

    stripEl.innerHTML = ordered
      .map((d) => {
        const isToday = d.diaSemana === todayIdx
        const lotSummary = activeLotsByWeekday.get(d.diaSemana) || null
        const isLot = (lotIdx !== null && d.diaSemana === lotIdx) || Boolean(lotSummary)
        const isSelected = d.diaSemana === state.selectedWeekDay
        const mix = (d.pecas || []).map((p) => p.formato).join(' + ')

        let badgeHtml = ''
        if (lotSummary) {
          const isSumToday = lotSummary.dia === snap.hoje
          const isSumTomorrow = isTomorrowIso(snap.hoje, lotSummary.dia)
          const prefix = isSumToday ? 'Hoje' : isSumTomorrow ? 'Amanhã' : lotSummary.dia.slice(5).split('-').reverse().join('/')
          if (lotSummary.pendentes > 0) {
            badgeHtml = `<span class="day-pill-badge is-pending" title="Clique para abrir e aprovar o lote de ${esc(lotSummary.dia)} (${lotSummary.pendentes} pendente(s))">${esc(prefix)} · ${lotSummary.pendentes} pend.</span>`
          } else {
            badgeHtml = `<span class="day-pill-badge ${isSumToday ? 'is-today' : 'is-lot'}" title="Lote de ${esc(lotSummary.dia)} pronto/aprovado — clique para abrir">${esc(prefix)} · OK</span>`
          }
        } else if (isToday) {
          badgeHtml = '<span class="day-pill-badge is-today" title="Dia atual">Hoje</span>'
        } else if (lotIdx !== null && d.diaSemana === lotIdx && snap.lote?.diaAtual) {
          const lotLabel = isTomorrowIso(snap.hoje, snap.lote.diaAtual) ? 'Amanhã' : 'Lote'
          badgeHtml = `<span class="day-pill-badge is-lot" title="Lote aberto na mesa">${esc(lotLabel)}</span>`
        }

        const lotAttr = lotSummary ? `data-lot-day="${esc(lotSummary.dia)}"` : ''

        return `
          <button
            type="button"
            class="day-pill ${isToday ? 'is-today' : ''} ${isLot ? 'is-lot' : ''} ${lotSummary ? 'is-has-lot' : ''} ${isSelected ? 'is-selected' : ''}"
            data-weekday="${d.diaSemana}"
            ${lotAttr}
          >
            <div class="day-pill-head">
              <span class="day-pill-name">${esc(d.sigla)}</span>
              ${badgeHtml}
            </div>
            <div class="day-pill-mix">${esc(mix)}</div>
          </button>
        `
      })
      .join('')

    stripEl.querySelectorAll('[data-weekday]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedWeekDay = Number(btn.dataset.weekday)
        state.weekDayManuallySelected = true
        const lotDay = btn.dataset.lotDay
        if (lotDay && (lotDay !== state.snapshot?.lote?.diaAtual || state.snapshot?.lote?.historico)) {
          switchView(lotDay, false)
          return
        }
        renderWeeklyStrip()
      })
    })

    const activeDay = byDay.get(state.selectedWeekDay) || gradeLote || gradeHoje || ordered[0]
    if (activeDay) {
      const chips = (activeDay.pecas || [])
        .map((p) => `<span class="weekly-piece-chip"><strong>${esc(p.id)} · ${esc(p.formato)}</strong> (${esc(p.horario)}) — ${esc(p.papel)}</span>`)
        .join('')
      detailEl.innerHTML = `
        <div class="weekly-detail-pieces">${chips}</div>
        <div><strong>Foco:</strong> ${esc(activeDay.objetivoAlgoritmo || '')}</div>
      `
    }

    if (summaryEl) {
      if (state.catalog) {
        const c = state.catalog
        summaryEl.textContent = `${c.totalVinhos} vinhos ativos · ${c.comFotoLocal} com foto local · fonte ${c.fonte === 'supabase' ? 'Supabase ao vivo' : 'cache local'}`
      } else {
        summaryEl.textContent = 'Consultando estoque e fotos locais...'
      }
    }

    renderWeeklyBatchBar()
  }

  function renderWeeklyBatchBar() {
    const bar = document.getElementById('weekly-batch-bar')
    if (!bar) return
    const snap = state.snapshot || {}
    const pausada = snap.config?.pausada === 'true'
    const fila = snap.filaSemanal || null
    const diasList = Array.isArray(fila?.dias) ? fila.dias : []
    const total = Number(fila?.total) || 0
    const concluidos = Number(fila?.concluidos) || 0
    const pendentes = Number(fila?.pendentes) || 0
    const emAndamento = diasList.find((d) => d.status === 'em_andamento')
    const proximo = diasList.find((d) => d.status === 'pendente')
    const focusDay = emAndamento || proximo || null
    const focusBr = focusDay?.dia ? focusDay.dia.slice(5).split('-').reverse().join('/') : ''
    const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(((concluidos + (emAndamento ? 0.5 : 0)) / total) * 100))) : 0

    bar.innerHTML = `
      <div class="weekly-batch-actions">
        <span class="weekly-batch-caption">Lote semanal:</span>
        <button type="button" id="btn-produce-3d" class="btn btn-secondary btn-sm" ${pausada ? 'disabled' : ''}>Produzir 3 dias</button>
        <button type="button" id="btn-produce-7d" class="btn btn-secondary btn-sm" ${pausada ? 'disabled' : ''}>Produzir 7 dias</button>
        ${
          pendentes > 0
            ? `<button type="button" id="btn-cancel-week" class="btn btn-danger btn-sm">Cancelar fila pendente (${pendentes})</button>`
            : ''
        }
      </div>
      ${
        total > 0
          ? `
        <div class="weekly-queue-status">
          <div class="weekly-queue-meta">
            <span class="weekly-queue-label">Fila semanal: <strong>${concluidos}/${total} dias</strong>${focusBr ? ` · ${emAndamento ? 'Em andamento' : 'Próximo'}: ${esc(focusBr)}` : ' · Concluída'}</span>
          </div>
          <div class="weekly-queue-track" aria-hidden="true">
            <div class="weekly-queue-fill" data-pct="${pct}"></div>
          </div>
        </div>
      `
          : ''
      }
    `

    const fillEl = bar.querySelector('.weekly-queue-fill')
    if (fillEl) {
      fillEl.style.width = `${Number(fillEl.dataset.pct) || 0}%`
    }

    const btn3 = document.getElementById('btn-produce-3d')
    const btn7 = document.getElementById('btn-produce-7d')
    const btnCancel = document.getElementById('btn-cancel-week')
    if (btn3) btn3.addEventListener('click', () => triggerProduceWeek(3, btn3))
    if (btn7) btn7.addEventListener('click', () => triggerProduceWeek(7, btn7))
    if (btnCancel) btnCancel.addEventListener('click', () => triggerCancelWeeklyQueue(btnCancel))
  }

  // ---------------- Approval Desk & Carousel ----------------
  function pieceKey(p) {
    return `${p.dia}::${p.id}::${p.versao}`
  }

  function renderDeskControls() {
    const snap = state.snapshot || {}
    const lote = snap.lote || {}
    const isHist = Boolean(lote.historico)
    const tabDesk = document.getElementById('tab-approval-desk')
    const tabHist = document.getElementById('tab-lot-history')
    const pendingBadge = document.getElementById('pending-badge')
    const daySelect = document.getElementById('day-select')
    const dayPillsEl = document.getElementById('desk-day-pills')

    if (tabDesk && tabHist) {
      tabDesk.classList.toggle('is-active', !isHist)
      tabDesk.setAttribute('aria-selected', !isHist ? 'true' : 'false')
      tabHist.classList.toggle('is-active', isHist)
      tabHist.setAttribute('aria-selected', isHist ? 'true' : 'false')
    }

    if (pendingBadge) {
      pendingBadge.textContent = String(lote.pendentesTotal ?? lote.pendentes ?? 0)
    }

    const resumoDias = Array.isArray(lote.resumoDiasAtivos) ? lote.resumoDiasAtivos : []
    const resumoByDay = new Map(resumoDias.map((r) => [r.dia, r]))

    if (dayPillsEl) {
      if (!isHist && resumoDias.length) {
        dayPillsEl.hidden = false
        dayPillsEl.innerHTML = resumoDias
          .map((r) => {
            const active = r.dia === lote.diaAtual
            const isDiaHoje = r.dia === snap.hoje
            const isDiaAmanha = isTomorrowIso(snap.hoje, r.dia)
            const dateBr = r.dia.slice(5).split('-').reverse().join('/')
            const titleLabel = isDiaHoje ? `Hoje · ${dateBr}` : isDiaAmanha ? `Amanhã · ${dateBr}` : `${r.sigla} · ${dateBr}`
            const statusText = r.pendentes > 0 ? `${r.pendentes} pend.` : 'Aprovado'
            return `
              <button
                type="button"
                class="desk-day-pill ${active ? 'is-active' : ''}"
                data-desk-day="${esc(r.dia)}"
                role="tab"
                aria-selected="${active ? 'true' : 'false'}"
              >
                <span>${esc(titleLabel)}</span>
                <span class="desk-day-pill-count ${r.pendentes > 0 ? 'is-pending' : 'is-ok'}">${esc(statusText)}</span>
              </button>
            `
          })
          .join('')
        dayPillsEl.querySelectorAll('[data-desk-day]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (btn.dataset.deskDay && btn.dataset.deskDay !== lote.diaAtual) {
              switchView(btn.dataset.deskDay, false)
            }
          })
        })
      } else {
        dayPillsEl.hidden = true
        dayPillsEl.innerHTML = ''
      }
    }

    if (daySelect) {
      const daysList = Array.isArray(lote.diasDisponiveis) ? lote.diasDisponiveis : []
      if (!daysList.length) {
        daySelect.innerHTML = '<option value="">Nenhum lote</option>'
        daySelect.disabled = true
      } else {
        daySelect.disabled = false
        daySelect.innerHTML = daysList
          .map((d) => {
            const info = resumoByDay.get(d)
            const suffix = info ? ` (${info.sigla} · ${info.pendentes > 0 ? `${info.pendentes} pend.` : 'OK'})` : ''
            return `<option value="${esc(d)}" ${d === lote.diaAtual ? 'selected' : ''}>${esc(d + suffix)}</option>`
          })
          .join('')
      }
    }
  }

  function qaBadgeClass(qaStatus) {
    if (qaStatus === 'aprovado') return 'is-green'
    if (qaStatus === 'reprovado') return 'is-crimson'
    return 'is-amber'
  }

  function stateBadgeClass(peca) {
    if (peca.expirada && peca.estado === 'pendente') return 'is-crimson'
    if (['aprovado', 'publicado'].includes(peca.estado)) return 'is-green'
    if (['ajuste', 'incerto'].includes(peca.estado)) return 'is-amber'
    if (peca.estado === 'descartado') return 'is-crimson'
    if (['reservado', 'agendada'].includes(peca.estado)) return 'is-burgundy'
    return ''
  }

  function renderMediaStage(peca) {
    const key = pieceKey(peca)
    const slides = Array.isArray(peca.slides) ? peca.slides : []
    const baseSrc = `/midia/${encodeURIComponent(peca.dia)}/${encodeURIComponent(peca.id)}/${encodeURIComponent(peca.versao)}`

    if (peca.tipo === 'video/mp4' || peca.formato === 'Reel') {
      return `
        <div class="media-stage">
          <div class="media-viewport">
            <video class="piece-media-video" controls playsinline preload="metadata" src="${baseSrc}/0"></video>
          </div>
        </div>
      `
    }

    if (peca.formato === 'Carrossel' && slides.length > 1) {
      const idx = Math.max(0, Math.min(slides.length - 1, state.carouselSlide.get(key) || 0))
      const thumbsHtml = slides
        .map(
          (s, i) => `
          <button
            type="button"
            class="carousel-thumb-btn ${i === idx ? 'is-active' : ''}"
            data-slide-jump="${i}"
            data-piece-key="${esc(key)}"
            aria-label="Ir para slide ${i + 1} de ${slides.length}"
          >
            <img src="${baseSrc}/${i}" alt="Miniatura do slide ${i + 1}" loading="lazy" decoding="async">
          </button>`
        )
        .join('')

      return `
        <div class="media-stage" data-carousel-key="${esc(key)}" tabindex="0" aria-label="Visualizador de carrossel">
          <div class="media-viewport">
            <img class="piece-media-img" src="${baseSrc}/${idx}" alt="${esc(peca.titulo)} — Slide ${idx + 1}" decoding="async">
            <span class="carousel-counter">Slide ${idx + 1} / ${slides.length}</span>
            <button type="button" class="carousel-nav carousel-prev" data-slide-step="-1" data-piece-key="${esc(key)}" aria-label="Slide anterior">←</button>
            <button type="button" class="carousel-nav carousel-next" data-slide-step="1" data-piece-key="${esc(key)}" aria-label="Próximo slide">→</button>
          </div>
          <div class="carousel-thumbs">${thumbsHtml}</div>
        </div>
      `
    }

    return `
      <div class="media-stage">
        <div class="media-viewport">
          <img class="piece-media-img" src="${baseSrc}/0" alt="${esc(peca.titulo || peca.formato)}" decoding="async">
        </div>
      </div>
    `
  }

  function renderTrackingBlock(peca) {
    const entries = []
    if (peca.agendadoPara) entries.push(['Agendado para', esc(peca.agendadoPara)])
    if (peca.registroAgendamento) entries.push(['Registro na Meta', esc(peca.registroAgendamento)])
    if (peca.confirmadoEm) entries.push(['Confirmado em', esc(formatTimeShort(peca.confirmadoEm))])
    if (peca.publicacaoId) entries.push(['ID Publicação', esc(peca.publicacaoId)])
    const link = safeHref(peca.permalink)
    if (link) {
      entries.push(['Permalink', `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Abrir publicação no Instagram ↗</a>`])
    }
    if (!entries.length) return ''
    return `<dl class="tracking-dl">${entries.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`
  }

  function renderPieces() {
    renderDeskControls()
    const container = document.getElementById('pieces-container')
    if (!container) return

    const lote = state.snapshot?.lote || {}
    const pecas = Array.isArray(lote.pecas) ? lote.pecas : []
    const isHist = Boolean(lote.historico)
    const pausada = state.snapshot?.config?.pausada === 'true'

    if (!pecas.length) {
      if (isHist) {
        container.innerHTML = `
          <div class="empty-state-card">
            <h3 class="empty-state-title">Nenhum lote encontrado no histórico</h3>
            <p class="empty-state-desc">Quando novos lotes forem produzidos e concluídos, eles aparecerão aqui com suas versões, notas de QA e comprovantes da Meta.</p>
            <button type="button" id="btn-empty-go-desk" class="btn btn-primary">Ir para Mesa de aprovação</button>
          </div>
        `
        const goBtn = document.getElementById('btn-empty-go-desk')
        if (goBtn) goBtn.addEventListener('click', () => switchView(null, false))
      } else {
        const lock = state.snapshot?.producaoAtiva || null
        const emptyDisabled = pausada || Boolean(lock)
        const emptyLabel = lock
          ? (lock.dia ? `Produção em andamento (${lock.dia})` : 'Produção em andamento')
          : 'Produzir lote agora'
        const emptyTitle = lock
          ? `Produção em andamento para ${lock.dia || 'o próximo lote'} (iniciada por ${lock.origem || 'sistema'}). Aguarde finalizar.`
          : pausada
          ? 'Retome a fábrica para iniciar uma nova produção'
          : 'Dispara a produção do próximo lote pendente na esteira'
        container.innerHTML = `
          <div class="empty-state-card">
            <h3 class="empty-state-title">Nenhuma peça aguardando aprovação</h3>
            <p class="empty-state-desc">O lote ativo está vazio. Acione a esteira para a Estação 01 consultar o catálogo no Supabase, escolher os rótulos e gerar as peças para sua revisão.</p>
            <button type="button" id="btn-empty-produce" class="btn btn-primary" ${emptyDisabled ? 'disabled' : ''} title="${esc(emptyTitle)}"><span class="btn-label">${esc(emptyLabel)}</span></button>
          </div>
        `
        const prodBtn = document.getElementById('btn-empty-produce')
        if (prodBtn) prodBtn.addEventListener('click', () => triggerProduceLot(prodBtn))
      }
      return
    }

    container.innerHTML = pecas
      .map((p) => {
        const key = pieceKey(p)
        const locked = p.expirada || ['descartado', 'reservado', 'agendada', 'incerto', 'publicado'].includes(p.estado)
        const canPublish = !p.expirada && ['pendente', 'aprovado'].includes(p.estado)
        const canRecoverUncertain = p.estado === 'incerto'
        const canEditInline = ['pendente', 'aprovado', 'ajuste'].includes(p.estado) && (!p.expirada || p.dia === state.snapshot?.hoje)
        const editState = state.pieceEdits.get(key) || null
        const savedNote = state.pieceNotes.has(key) ? state.pieceNotes.get(key) : ''
        const dryPlan = state.dryRunPlans.get(key)
        const stateLabel = p.expirada && p.estado === 'pendente' ? 'Horário expirado' : PIECE_LABELS[p.estado] || p.estado

        return `
          <article id="piece-${esc(p.dia)}-${esc(p.id)}" class="piece-card" data-piece-key="${esc(key)}">
            <header class="piece-card-header">
              <div class="piece-ident">
                <span class="piece-id-badge">${esc(p.id)}</span>
                <span class="piece-format-tag">${esc(p.formato)}${p.totalSlides > 1 ? ` · ${p.totalSlides} slides` : ''}</span>
                <span class="piece-time">${esc(p.dia)} · ${esc(p.hora || '--:--')} CG</span>
                <span class="piece-wine-title">${esc(p.vinho || p.titulo)}</span>
              </div>
              <div class="piece-badges">
                <span class="status-pill ${qaBadgeClass(p.qaStatus)}" title="${esc(p.qaNotas || 'Sem notas de QA')}">${esc(QA_LABELS[p.qaStatus] || 'QA Pendente')}</span>
                <span class="status-pill ${stateBadgeClass(p)}">${esc(stateLabel)}</span>
              </div>
            </header>

            <div class="piece-body">
              ${renderMediaStage(p)}

              <div class="piece-details">
                <div class="piece-meta-grid">
                  <div class="piece-meta-item"><strong>Título</strong><span>${esc(p.titulo || '—')}</span></div>
                  <div class="piece-meta-item"><strong>Objetivo</strong><span>${esc(p.objetivo || '—')}</span></div>
                  <div class="piece-meta-item"><strong>Cenário</strong><span>${esc(p.cenario || '—')}</span></div>
                </div>

                ${
                  p.qaNotas
                    ? `<div class="qa-note-box is-${esc(p.qaStatus)}"><strong>Parecer do QA Autônomo:</strong> ${esc(p.qaNotas)}</div>`
                    : ''
                }

                ${
                  p.motivo
                    ? `<div class="qa-note-box is-reprovado"><strong>Observação registrada:</strong> ${esc(p.motivo)}</div>`
                    : ''
                }

                <div class="caption-card">
                  <div class="caption-head">
                    <span class="caption-label">${p.formato === 'Story' ? 'Transcrição do Story (texto na imagem · Stories via API não levam legenda)' : `Legenda para ${esc(p.conta || '@vinhedovirtual')}`}</span>
                    <div class="caption-meta">
                      <span class="caption-count" data-caption-count="${esc(key)}">${String(editState?.open && p.formato !== 'Story' ? editState.legenda : p.legenda || '').length} / 2.200</span>
                      ${
                        canEditInline
                          ? `<button type="button" class="btn btn-secondary btn-sm" data-toggle-edit="${esc(key)}">${editState?.open ? 'Fechar edição' : p.formato === 'Story' ? 'Editar horário' : 'Editar'}</button>`
                          : ''
                      }
                      <button type="button" class="btn btn-secondary btn-sm" data-copy-caption="${esc(key)}">Copiar legenda</button>
                    </div>
                  </div>
                  ${
                    editState?.open
                      ? `
                    <div class="inline-edit-panel">
                      <div class="inline-edit-row">
                        <label class="inline-edit-label" for="edit-hora-${esc(p.dia)}-${esc(p.id)}">Horário (CG)</label>
                        <input
                          id="edit-hora-${esc(p.dia)}-${esc(p.id)}"
                          type="time"
                          class="inline-edit-time"
                          data-edit-hora="${esc(key)}"
                          value="${esc(editState.hora ?? p.hora ?? '')}"
                        />
                      </div>
                      ${
                        p.formato !== 'Story'
                          ? `
                        <label class="inline-edit-label" for="edit-legenda-${esc(p.dia)}-${esc(p.id)}">Legenda do post</label>
                        <textarea
                          id="edit-legenda-${esc(p.dia)}-${esc(p.id)}"
                          class="decision-textarea caption-edit-textarea"
                          maxlength="2200"
                          data-edit-legenda="${esc(key)}"
                        >${esc(editState.legenda ?? p.legenda ?? '')}</textarea>
                      `
                          : `<p class="inline-edit-hint">Stories via API exibem apenas o texto da imagem; aqui você ajusta o horário de envio.</p>`
                      }
                      <div class="field-error" data-edit-error="${esc(key)}" hidden></div>
                      <div class="inline-edit-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-save-edit="${esc(key)}">Salvar alterações</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-cancel-edit="${esc(key)}">Cancelar</button>
                      </div>
                    </div>
                  `
                      : `<p class="caption-text">${esc(p.legenda)}</p>`
                  }
                </div>

                ${
                  p.estado === 'aprovado' && !p.expirada
                    ? String(p.registroAgendamento || '').startsWith('Nuvem Supabase')
                      ? `<div class="qa-note-box is-aprovado"><strong>Agendado na nuvem (Supabase):</strong> publica sozinho em ${esc(p.dia.split('-').reverse().join('/'))} às ${esc(p.hora || '--:--')} (CG), mesmo com o notebook desligado.</div>`
                      : `<div class="qa-note-box is-aprovado"><strong>Agendamento automático ativo:</strong> o servidor publicará em segundo plano em ${esc(p.dia.split('-').reverse().join('/'))} às ${esc(p.hora || '--:--')} (horário de Campo Grande).</div>`
                    : ''
                }

                ${renderTrackingBlock(p)}

                <div class="decision-box">
                  ${
                    !locked
                      ? `
                    <label class="decision-label" for="nota-${esc(p.dia)}-${esc(p.id)}">O que você mudaria?</label>
                    <textarea
                      id="nota-${esc(p.dia)}-${esc(p.id)}"
                      class="decision-textarea"
                      data-note-key="${esc(key)}"
                      placeholder="Ex.: reduzir texto do slide 2, trocar cenário ou aprovar como está..."
                    >${esc(savedNote)}</textarea>
                    <div class="field-error" data-note-error="${esc(key)}" hidden></div>
                    <div class="decision-actions">
                      <button type="button" class="btn btn-success" data-decide="aprovado" data-piece-key="${esc(key)}" title="Aprova e agenda para o servidor publicar sozinho no horário marcado">Aprovar p/ ${esc(p.hora || 'agendar')}</button>
                      <button type="button" class="btn btn-warning" data-decide="ajuste" data-piece-key="${esc(key)}">Pedir ajuste</button>
                      <button type="button" class="btn btn-danger" data-decide="descartado" data-piece-key="${esc(key)}">Descartar</button>
                      <span class="decision-actions-spacer"></span>
                      ${
                        canPublish
                          ? `
                        <button type="button" class="btn btn-secondary btn-sm" data-publish="dry" data-piece-key="${esc(key)}">Simular Publicação (Dry-Run)</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-publish="real" data-piece-key="${esc(key)}">Publicar agora</button>
                      `
                          : ''
                      }
                    </div>
                  `
                      : canPublish
                      ? `
                    <div class="decision-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-publish="dry" data-piece-key="${esc(key)}">Simular Publicação (Dry-Run)</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-publish="real" data-piece-key="${esc(key)}">Publicar agora</button>
                    </div>
                  `
                      : canRecoverUncertain
                      ? `
                    <div class="decision-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-publish="real" data-piece-key="${esc(key)}">Tentar publicar agora</button>
                      <button type="button" class="btn btn-danger btn-sm" data-decide="descartado" data-piece-key="${esc(key)}">Descartar</button>
                    </div>
                    <div class="doc-save-status">Confirme antes no Instagram se esta peça já não subiu; se não estiver lá, clique em "Tentar publicar agora".</div>
                  `
                      : `<div class="doc-save-status">Peça em estado final (${esc(stateLabel)}).</div>`
                  }

                  ${
                    dryPlan
                      ? `
                    <div class="dryrun-box">
                      <strong>Plano Dry-Run (${esc(dryPlan.plan?.tipo || p.formato)})</strong> — ${dryPlan.arquivosValidados} arquivo(s) validado(s).
                      ${dryPlan.prontoParaProducaoReal ? 'Meta pronta para publicação real.' : `Pendências para produção real: ${esc((dryPlan.pendencias || []).join('; '))}`}
                      <pre>${esc(JSON.stringify(dryPlan.plan, null, 2))}</pre>
                    </div>
                  `
                      : ''
                  }
                </div>
              </div>
            </div>
          </article>
        `
      })
      .join('')

    bindPieceEvents(container, pecas)
  }

  function bindPieceEvents(container, pecas) {
    const byKey = new Map(pecas.map((p) => [pieceKey(p), p]))

    // Media image error fallback
    container.querySelectorAll('.piece-media-img').forEach((img) => {
      img.addEventListener('error', () => {
        const box = img.parentElement
        if (box) {
          box.innerHTML = '<div class="media-fallback">Mídia indisponível ou alterada. Atualize o lote para recarregar.</div>'
        }
      })
    })

    // Carousel prev / next / thumbnails / keyboard
    container.querySelectorAll('[data-slide-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.pieceKey
        const p = byKey.get(key)
        if (!p || !p.slides?.length) return
        const current = state.carouselSlide.get(key) || 0
        const next = (current + Number(btn.dataset.slideStep) + p.slides.length) % p.slides.length
        state.carouselSlide.set(key, next)
        renderPieces()
      })
    })

    container.querySelectorAll('[data-slide-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.pieceKey
        state.carouselSlide.set(key, Number(btn.dataset.slideJump) || 0)
        renderPieces()
      })
    })

    container.querySelectorAll('[data-carousel-key]').forEach((stage) => {
      stage.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return
        const key = stage.dataset.carouselKey
        const p = byKey.get(key)
        if (!p || !p.slides?.length) return
        ev.preventDefault()
        const current = state.carouselSlide.get(key) || 0
        const delta = ev.key === 'ArrowRight' ? 1 : -1
        state.carouselSlide.set(key, (current + delta + p.slides.length) % p.slides.length)
        renderPieces()
      })
    })

    // Preserve note drafts
    container.querySelectorAll('[data-note-key]').forEach((ta) => {
      ta.addEventListener('input', () => {
        state.pieceNotes.set(ta.dataset.noteKey, ta.value)
        const err = container.querySelector(`[data-note-error="${CSS.escape(ta.dataset.noteKey)}"]`)
        if (err) err.hidden = true
      })
    })

    // Copy caption
    container.querySelectorAll('[data-copy-caption]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const p = byKey.get(btn.dataset.copyCaption)
        if (!p) return
        try {
          await navigator.clipboard.writeText(p.legenda || '')
          btn.textContent = 'Copiada!'
          showToast('Legenda copiada para a área de transferência.', 'success')
          setTimeout(() => {
            btn.textContent = 'Copiar legenda'
          }, 1800)
        } catch {
          showToast('Não foi possível copiar automaticamente. Selecione o texto da legenda.', 'error')
        }
      })
    })

    // Inline caption & time editing
    container.querySelectorAll('[data-toggle-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggleEdit
        const p = byKey.get(key)
        if (!p) return
        const current = state.pieceEdits.get(key)
        if (current?.open) {
          state.pieceEdits.delete(key)
        } else {
          state.pieceEdits.set(key, { open: true, hora: p.hora || '', legenda: p.legenda || '' })
        }
        renderPieces()
      })
    })

    container.querySelectorAll('[data-cancel-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pieceEdits.delete(btn.dataset.cancelEdit)
        renderPieces()
      })
    })

    container.querySelectorAll('[data-edit-hora]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.editHora
        const cur = state.pieceEdits.get(key) || { open: true }
        cur.hora = input.value
        state.pieceEdits.set(key, cur)
        const errEl = container.querySelector(`[data-edit-error="${CSS.escape(key)}"]`)
        if (errEl) errEl.hidden = true
      })
    })

    container.querySelectorAll('[data-edit-legenda]').forEach((ta) => {
      ta.addEventListener('input', () => {
        const key = ta.dataset.editLegenda
        const cur = state.pieceEdits.get(key) || { open: true }
        cur.legenda = ta.value
        state.pieceEdits.set(key, cur)
        const countEl = container.querySelector(`[data-caption-count="${CSS.escape(key)}"]`)
        if (countEl) countEl.textContent = `${String(ta.value || '').trim().length} / 2.200`
        const errEl = container.querySelector(`[data-edit-error="${CSS.escape(key)}"]`)
        if (errEl) errEl.hidden = true
      })
    })

    container.querySelectorAll('[data-save-edit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.saveEdit
        const p = byKey.get(key)
        const draft = state.pieceEdits.get(key)
        if (!p || !draft) return

        const errEl = container.querySelector(`[data-edit-error="${CSS.escape(key)}"]`)
        const showEditErr = (msg) => {
          if (errEl) {
            errEl.textContent = msg
            errEl.hidden = false
          }
        }

        const hora = String(draft.hora || '').trim()
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
          showEditErr('Informe um horário válido no formato HH:MM.')
          return
        }

        const legenda = p.formato === 'Story' ? undefined : String(draft.legenda || '').trim()
        if (legenda !== undefined && (!legenda.length || legenda.length > 2200)) {
          showEditErr('A legenda deve ter entre 1 e 2.200 caracteres.')
          return
        }

        setBusy(btn, true, 'Salvando...')
        try {
          const res = await apiJson('/api/pecas/editar', {
            method: 'POST',
            body: JSON.stringify({
              token: state.token,
              dia: p.dia,
              id: p.id,
              versao: p.versao,
              hora,
              legenda,
            }),
          })
          state.pieceEdits.delete(key)
          const cloudSynced = Boolean(res?.nuvem?.updated || res?.nuvem?.scheduled)
          showToast(
            cloudSynced
              ? `Peça ${p.id} atualizada e sincronizada na nuvem!`
              : res?.changed
              ? `Peça ${p.id} atualizada com sucesso.`
              : `Nenhuma alteração pendente na peça ${p.id}.`,
            'success'
          )
          await refreshSnapshot()
        } catch (err) {
          showEditErr(err.message)
          showBanner(err.message, 'error')
        } finally {
          setBusy(btn, false)
        }
      })
    })

    // Decision buttons
    container.querySelectorAll('[data-decide]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.pieceKey
        const p = byKey.get(key)
        if (!p) return
        const estado = btn.dataset.decide
        const nota = (state.pieceNotes.get(key) || '').trim()

        if (estado === 'ajuste' && !nota) {
          const errEl = container.querySelector(`[data-note-error="${CSS.escape(key)}"]`)
          if (errEl) {
            errEl.textContent = 'Descreva o ajuste desejado antes de devolver a peça.'
            errEl.hidden = false
          }
          const ta = container.querySelector(`[data-note-key="${CSS.escape(key)}"]`)
          if (ta) ta.focus()
          return
        }

        const runDecision = async () => {
          setBusy(btn, true, 'Salvando...')
          try {
            await apiJson('/decidir', {
              method: 'POST',
              body: JSON.stringify({
                token: state.token,
                estado,
                dia: p.dia,
                id: p.id,
                versao: p.versao,
                nota,
              }),
            })
            state.pieceNotes.delete(key)
            showToast(`Peça ${p.id} marcada como "${PIECE_LABELS[estado] || estado}".`, 'success')
            await refreshSnapshot()
          } catch (err) {
            showBanner(err.message, 'error')
          } finally {
            setBusy(btn, false)
          }
        }

        if (estado === 'descartado') {
          openConfirm({
            title: `Descartar peça ${p.id}?`,
            description: 'A peça será arquivada como descartada e não poderá ser publicada nesta versão.',
            confirmLabel: 'Sim, descartar',
            onConfirm: runDecision,
          })
          return
        }

        await runDecision()
      })
    })

    // Publish / Dry-Run buttons
    container.querySelectorAll('[data-publish]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.pieceKey
        const p = byKey.get(key)
        if (!p) return
        const isDry = btn.dataset.publish === 'dry'

        const executePublish = async () => {
          setBusy(btn, true, isDry ? 'Simulando...' : 'Publicando...')
          try {
            const res = await apiJson('/api/publicar', {
              method: 'POST',
              body: JSON.stringify({
                token: state.token,
                dia: p.dia,
                id: p.id,
                versao: p.versao,
                dryRun: isDry,
              }),
            })
            if (isDry) {
              state.dryRunPlans.set(key, res.pub)
              showToast(`Dry-run validado para peça ${p.id} (${p.formato}).`, 'success')
              renderPieces()
            } else {
              showToast(`Peça ${p.id} publicada com sucesso!`, 'success')
              await refreshSnapshot()
            }
          } catch (err) {
            showBanner(err.message, 'error')
            await refreshSnapshot()
          } finally {
            setBusy(btn, false)
          }
        }

        if (!isDry) {
          const metaReady = Boolean(state.snapshot?.saude?.meta?.prontaParaPublicar)
          const horaLabel = p.hora || 'agendar'
          const contaLabel = p.conta || '@vinhedovirtual'
          const isRecover = p.estado === 'incerto'
          openConfirm({
            title: isRecover ? `Reenviar peça ${p.id} (${p.formato}) agora?` : `Publicar peça ${p.id} (${p.formato}) agora?`,
            description: isRecover
              ? `Confirme antes no Instagram (${contaLabel}) se esta peça não foi postada. Se tiver certeza de que falhou, o envio imediato vai publicá-la agora.`
              : metaReady
              ? `Atenção: isto ignora o horário agendado (${horaLabel}) e publica imediatamente no ${contaLabel} agora.`
              : `Atenção: isto ignora o horário agendado (${horaLabel}) e publica imediatamente no ${contaLabel} agora. As credenciais da Meta Graph API ainda têm pendências e o envio pode ser bloqueado.`,
            confirmLabel: isRecover ? 'Sim, tentar publicar agora' : 'Publicar agora',
            onConfirm: executePublish,
          })
          return
        }

        await executePublish()
      })
    })
  }

  // ---------------- Agent Inspector Drawer ----------------
  async function openInspector(stationId) {
    if (!stationId) return
    state.activeStationId = stationId
    state.docSaveNotice = ''
    state.drawerError = ''
    state.drawerLoading = true
    const drawer = document.getElementById('inspector-drawer')
    const backdrop = document.getElementById('drawer-backdrop')
    if (drawer) drawer.hidden = false
    if (backdrop) backdrop.hidden = false
    renderStudioAndConveyor()
    renderDrawer()

    try {
      const data = await apiJson(`/api/agentes/${encodeURIComponent(stationId)}`)
      state.drawerData = data
      state.drawerLoading = false
      if (data?.docs) {
        for (const docType of ['prompt', 'skill', 'aprendizados']) {
          const dKey = `${stationId}:${docType}`
          if (!state.docDirty.get(dKey)) {
            state.docDrafts.set(dKey, data.docs[docType] || '')
          }
        }
      }
      renderDrawer()
    } catch (err) {
      state.drawerLoading = false
      state.drawerError = err.message || 'Erro ao carregar estação.'
      renderDrawer()
    }
  }

  function closeInspector() {
    state.activeStationId = null
    const drawer = document.getElementById('inspector-drawer')
    const backdrop = document.getElementById('drawer-backdrop')
    if (drawer) drawer.hidden = true
    if (backdrop) backdrop.hidden = true
    renderStudioAndConveyor()
  }

  function renderDrawerHeader() {
    const live = (state.snapshot?.estacoes || []).find((s) => s.id === state.activeStationId) || state.drawerData?.estacao
    if (!live) return
    const numEl = document.getElementById('drawer-station-num')
    const roleEl = document.getElementById('drawer-station-role')
    const statusEl = document.getElementById('drawer-station-status')
    const titleEl = document.getElementById('drawer-title')
    const taskEl = document.getElementById('drawer-task')
    const triggerBtn = document.getElementById('btn-trigger-station')

    if (numEl) numEl.textContent = live.numero || '00'
    if (roleEl) roleEl.textContent = live.papel || ''
    if (titleEl) titleEl.textContent = live.titulo || live.nome || ''
    if (taskEl) taskEl.textContent = `${live.tarefa || live.descricao || ''} (${live.progresso || 0}%)`
    if (statusEl) {
      statusEl.textContent = STATUS_LABELS[live.status] || live.status
      statusEl.className = 'status-pill'
      if (['trabalhando', 'revisando', 'publicando'].includes(live.status)) statusEl.classList.add('is-green')
      else if (live.status === 'erro') statusEl.classList.add('is-crimson')
      else if (live.status === 'aguardando') statusEl.classList.add('is-amber')
    }
    if (triggerBtn && !triggerBtn.classList.contains('is-busy')) {
      const pausada = state.snapshot?.config?.pausada === 'true'
      triggerBtn.disabled = pausada
      triggerBtn.title = pausada ? 'Retome a fábrica antes de acionar esta estação' : ''
    }

    const conversaBadge = document.getElementById('drawer-conversa-badge')
    if (conversaBadge) {
      const openCount = Number(live.perguntasAbertas ?? state.drawerData?.estacao?.perguntasAbertas ?? 0)
      conversaBadge.textContent = String(openCount)
      conversaBadge.hidden = openCount <= 0
    }
  }

  function getConversaDraft(stationId) {
    if (!state.conversaDrafts.has(stationId)) {
      state.conversaDrafts.set(stationId, {
        mensagem: '',
        anexoDataUrl: '',
        anexoFileName: '',
        anexoSlug: '',
        anexoNome: '',
      })
    }
    return state.conversaDrafts.get(stationId)
  }

  function buildConversaThreadHtml(mensagens) {
    if (!mensagens || !mensagens.length) {
      return `
        <div class="empty-state-card">
          <h3 class="empty-state-title">Nenhuma mensagem nesta estação</h3>
          <p class="empty-state-desc">Quando o agente precisar confirmar um rótulo, pedir uma foto real de garrafa ou tirar alguma dúvida durante a produção, a pergunta aparecerá aqui.</p>
        </div>
      `
    }

    return `<ul class="chat-thread">${mensagens
      .map((m) => {
        const isAgent = m.autor === 'agente'
        const isOpen = isAgent && m.status === 'aberta'
        const roleLabel = isAgent ? 'Agente' : 'Você'
        const metaParts = [formatTimeShort(m.criadoEm)]
        if (m.dia) metaParts.push(m.dia)
        if (m.pecaId) metaParts.push(`Peça ${m.pecaId}`)
        return `
          <li class="chat-msg ${isAgent ? 'is-agent' : 'is-user'} ${isOpen ? 'is-open-question' : ''}">
            <div class="chat-msg-head">
              <span class="chat-msg-author">${esc(roleLabel)}</span>
              <span class="chat-msg-meta">${esc(metaParts.filter(Boolean).join(' · '))}</span>
              ${isOpen ? '<span class="status-pill is-amber">Aguardando resposta</span>' : ''}
            </div>
            <p class="chat-msg-body">${esc(m.mensagem)}</p>
          </li>
        `
      })
      .join('')}</ul>`
  }

  async function syncActiveDrawerLive(stationId) {
    if (!stationId || state.activeStationId !== stationId) return
    try {
      const data = await apiJson(`/api/agentes/${encodeURIComponent(stationId)}`)
      if (state.activeStationId !== stationId) return
      state.drawerData = data
      if (data?.docs) {
        for (const docType of ['prompt', 'skill', 'aprendizados']) {
          const dKey = `${stationId}:${docType}`
          if (!state.docDirty.get(dKey)) {
            state.docDrafts.set(dKey, data.docs[docType] || '')
          }
        }
      }
      renderDrawerHeader()
      if (state.drawerTab === 'logs') {
        renderDrawer()
      } else if (state.drawerTab === 'conversa') {
        const threadEl = document.getElementById('conversa-thread')
        if (threadEl) {
          threadEl.innerHTML = buildConversaThreadHtml(data.mensagens || [])
          threadEl.scrollTop = threadEl.scrollHeight
        } else {
          renderDrawer()
        }
      }
    } catch {
      // Silencioso em atualizações SSE em segundo plano
    }
  }

  function renderDrawer() {
    if (!state.activeStationId) return
    renderDrawerHeader()

    document.querySelectorAll('.drawer-tab').forEach((tab) => {
      const active = tab.dataset.tab === state.drawerTab
      tab.classList.toggle('is-active', active)
      tab.setAttribute('aria-selected', active ? 'true' : 'false')
    })

    const body = document.getElementById('drawer-body')
    if (!body) return

    if (state.drawerLoading) {
      body.innerHTML = '<div class="empty-state-card"><p class="empty-state-desc">Carregando detalhes e arquivos da estação...</p></div>'
      return
    }

    if (state.drawerError) {
      body.innerHTML = `
        <div class="empty-state-card">
          <h3 class="empty-state-title">Não foi possível carregar a estação</h3>
          <p class="empty-state-desc">${esc(state.drawerError)}</p>
          <button type="button" id="btn-retry-drawer" class="btn btn-primary">Tentar novamente</button>
        </div>
      `
      const retry = document.getElementById('btn-retry-drawer')
      if (retry) retry.addEventListener('click', () => openInspector(state.activeStationId))
      return
    }

    if (state.drawerTab === 'logs') {
      const stationLogs = state.drawerData?.logs || []
      const globalLogs = state.snapshot?.logs || []
      const renderList = (items, emptyMsg) =>
        items.length
          ? `<ul class="log-list">${items
              .map(
                (l) => `
              <li class="log-entry ${l.nivel === 'erro' ? 'is-erro' : ''}">
                <div class="log-entry-meta">
                  <span>${esc(formatTimeShort(l.criadoEm))}</span>
                  <span>${esc(l.estacao)}</span>
                  ${l.dia ? `<span>${esc(l.dia)}${l.pecaId ? ' · ' + esc(l.pecaId) : ''}</span>` : ''}
                  <span>${esc(l.nivel || 'info')}</span>
                </div>
                <div>${esc(l.mensagem)}</div>
              </li>`
              )
              .join('')}</ul>`
          : `<p class="doc-save-status">${esc(emptyMsg)}</p>`

      body.innerHTML = `
        <div>
          <div class="log-section-title">Logs desta estação</div>
          ${renderList(stationLogs, 'Nenhuma execução registrada para esta estação ainda.')}
        </div>
        <div>
          <div class="log-section-title">Linha do tempo global da fábrica</div>
          ${renderList(globalLogs, 'Nenhum evento global registrado ainda.')}
        </div>
      `
      return
    }

    if (state.drawerTab === 'conversa') {
      const stationId = state.activeStationId
      const mensagens = state.drawerData?.mensagens || []
      const openQuestion = [...mensagens].reverse().find((m) => m.autor === 'agente' && m.status === 'aberta')
      const draft = getConversaDraft(stationId)
      const vinhos = state.catalog?.vinhos || []
      if (!state.catalog) refreshCatalog().catch(() => {})

      const wineOptions = vinhos
        .map((v) => {
          const slug = v.slug || ''
          const selected = slug && slug === draft.anexoSlug ? 'selected' : ''
          const stockLabel = v.estoque != null ? ` (${v.estoque} un.)` : ''
          return `<option value="${esc(slug)}" data-nome="${esc(v.nome)}" ${selected}>${esc(v.nome)}${esc(stockLabel)}</option>`
        })
        .join('')

      body.innerHTML = `
        <div class="conversa-wrap">
          <div id="conversa-thread" class="conversa-thread">${buildConversaThreadHtml(mensagens)}</div>

          <form id="conversa-reply-form" class="conversa-form" novalidate>
            <div class="conversa-form-head">
              <label class="decision-label" for="conversa-reply-textarea">${
                openQuestion ? 'Responder à pergunta aberta do agente' : 'Enviar mensagem ou foto ao agente'
              }</label>
              ${openQuestion ? '<span class="status-pill is-amber">Pergunta aberta</span>' : ''}
            </div>
            <textarea
              id="conversa-reply-textarea"
              class="decision-textarea"
              placeholder="Escreva sua resposta ou orientação para este agente..."
            >${esc(draft.mensagem)}</textarea>
            <div id="conversa-msg-error" class="field-error" hidden></div>

            <div class="conversa-attach-box">
              <div class="conversa-attach-row">
                <label class="conversa-attach-field">
                  <span class="field-label-inline">Vincular garrafa do catálogo (opcional)</span>
                  <select id="conversa-wine-select" class="select-input conversa-wine-select">
                    <option value="">Selecionar vinho (se for anexar foto)...</option>
                    ${wineOptions}
                  </select>
                </label>
                <div class="conversa-file-field">
                  <span class="field-label-inline">Anexar foto real da garrafa (PNG/JPG)</span>
                  <input id="conversa-file-input" type="file" accept="image/png,image/jpeg" class="file-input-compact">
                </div>
              </div>
              ${
                draft.anexoDataUrl
                  ? `
                <div class="conversa-attach-preview">
                  <img src="${esc(draft.anexoDataUrl)}" alt="Prévia da garrafa anexada">
                  <div class="conversa-attach-meta">
                    <strong>${esc(draft.anexoFileName || 'Imagem anexada')}</strong>
                    <span>${esc(draft.anexoNome || draft.anexoSlug || 'Selecione o vinho acima para salvar no acervo')}</span>
                  </div>
                  <button type="button" id="btn-clear-conversa-file" class="btn btn-ghost btn-sm">Remover anexo</button>
                </div>
              `
                  : ''
              }
              <div id="conversa-attach-error" class="field-error" hidden></div>
            </div>

            <div class="conversa-form-actions">
              ${
                openQuestion
                  ? '<button type="button" id="btn-resolve-questions" class="btn btn-secondary"><span class="btn-label">Marcar como resolvida</span></button>'
                  : ''
              }
              <button type="submit" id="btn-send-reply" class="btn btn-primary">
                <span class="btn-label">Enviar resposta ao agente</span>
              </button>
            </div>
          </form>
        </div>
      `

      const threadEl = document.getElementById('conversa-thread')
      if (threadEl) threadEl.scrollTop = threadEl.scrollHeight

      const msgTa = document.getElementById('conversa-reply-textarea')
      const msgErr = document.getElementById('conversa-msg-error')
      const wineSelect = document.getElementById('conversa-wine-select')
      const fileInput = document.getElementById('conversa-file-input')
      const attachErr = document.getElementById('conversa-attach-error')
      const clearFileBtn = document.getElementById('btn-clear-conversa-file')
      const resolveBtn = document.getElementById('btn-resolve-questions')
      const replyForm = document.getElementById('conversa-reply-form')
      const sendBtn = document.getElementById('btn-send-reply')

      if (resolveBtn) {
        resolveBtn.addEventListener('click', async () => {
          setBusy(resolveBtn, true, 'Encerrando...')
          try {
            const res = await apiJson(`/api/agentes/${encodeURIComponent(stationId)}/resolver`, {
              method: 'POST',
              body: JSON.stringify({ token: state.token }),
            })
            if (state.drawerData) {
              state.drawerData.mensagens = res.mensagens || []
            }
            showToast('Pergunta encerrada no estúdio.', 'success')
            await refreshSnapshot()
            renderDrawer()
          } catch (err) {
            showBanner(err.message, 'error')
          } finally {
            setBusy(resolveBtn, false)
          }
        })
      }

      if (msgTa) {
        msgTa.addEventListener('input', () => {
          draft.mensagem = msgTa.value
          if (msgErr) msgErr.hidden = true
        })
      }

      if (wineSelect) {
        wineSelect.addEventListener('change', () => {
          const opt = wineSelect.options[wineSelect.selectedIndex]
          draft.anexoSlug = wineSelect.value
          draft.anexoNome = opt ? opt.dataset.nome || opt.textContent : ''
          if (attachErr) attachErr.hidden = true
        })
      }

      if (fileInput) {
        fileInput.addEventListener('change', async () => {
          const file = fileInput.files && fileInput.files[0]
          if (!file) return
          if (!['image/png', 'image/jpeg'].includes(file.type)) {
            if (attachErr) {
              attachErr.textContent = 'Selecione uma imagem PNG ou JPG válida.'
              attachErr.hidden = false
            }
            fileInput.value = ''
            return
          }
          try {
            draft.anexoDataUrl = await readFileAsDataUrl(file)
            draft.anexoFileName = file.name
            if (attachErr) attachErr.hidden = true
            renderDrawer()
          } catch (err) {
            if (attachErr) {
              attachErr.textContent = err.message
              attachErr.hidden = false
            }
          }
        })
      }

      if (clearFileBtn) {
        clearFileBtn.addEventListener('click', () => {
          draft.anexoDataUrl = ''
          draft.anexoFileName = ''
          renderDrawer()
        })
      }

      if (replyForm) {
        replyForm.addEventListener('submit', async (ev) => {
          ev.preventDefault()
          const mensagem = (draft.mensagem || '').trim()
          if (!mensagem) {
            if (msgErr) {
              msgErr.textContent = 'Escreva sua resposta antes de enviar ao agente.'
              msgErr.hidden = false
            }
            if (msgTa) msgTa.focus()
            return
          }
          if (draft.anexoDataUrl && !draft.anexoSlug) {
            if (attachErr) {
              attachErr.textContent = 'Escolha o vinho do catálogo correspondente à foto anexada.'
              attachErr.hidden = false
            }
            if (wineSelect) wineSelect.focus()
            return
          }

          setBusy(sendBtn, true, 'Enviando...')
          try {
            const res = await apiJson(`/api/agentes/${encodeURIComponent(stationId)}/responder`, {
              method: 'POST',
              body: JSON.stringify({
                token: state.token,
                mensagem,
                questionId: openQuestion?.id || undefined,
                anexoDataUrl: draft.anexoDataUrl || undefined,
                anexoSlug: draft.anexoSlug || undefined,
                anexoNome: draft.anexoNome || undefined,
              }),
            })
            if (state.drawerData) {
              state.drawerData.mensagens = res.mensagens || []
            }
            const hadAttachment = Boolean(draft.anexoDataUrl)
            state.conversaDrafts.delete(stationId)
            showToast('Resposta enviada ao agente!', 'success')
            await refreshSnapshot()
            if (hadAttachment) refreshCatalog().catch(() => {})
            renderDrawer()
          } catch (err) {
            showBanner(err.message, 'error')
          } finally {
            setBusy(sendBtn, false)
          }
        })
      }
      return
    }

    // Editor tabs: prompt | skill | aprendizados
    const docType = state.drawerTab
    const docLabels = {
      prompt: { file: 'PROMPT.md', btn: 'Salvar Prompt' },
      skill: { file: 'SKILL.md', btn: 'Salvar Skill' },
      aprendizados: { file: 'APRENDIZADOS.md', btn: 'Salvar Aprendizados' },
    }
    const meta = docLabels[docType] || docLabels.prompt
    const dKey = `${state.activeStationId}:${docType}`
    const content = state.docDrafts.has(dKey) ? state.docDrafts.get(dKey) : state.drawerData?.docs?.[docType] || ''
    const isDirty = Boolean(state.docDirty.get(dKey))

    body.innerHTML = `
      <div class="doc-editor-wrap">
        <div class="doc-editor-footer">
          <span class="caption-label">agentes/${esc(state.activeStationId)}/${esc(meta.file)}</span>
          <span class="doc-save-status">${isDirty ? 'Alterações não salvas' : esc(state.docSaveNotice || 'Sincronizado com o disco')}</span>
        </div>
        <textarea id="drawer-doc-textarea" class="doc-editor-textarea" aria-label="Editor de ${esc(meta.file)}">${esc(content)}</textarea>
        <div class="doc-editor-footer">
          <span class="doc-save-status">${content.length} / 60.000 caracteres</span>
          <button type="button" id="btn-save-doc" class="btn btn-primary">${esc(meta.btn)}</button>
        </div>
      </div>
    `

    const ta = document.getElementById('drawer-doc-textarea')
    if (ta) {
      ta.addEventListener('input', () => {
        state.docDrafts.set(dKey, ta.value)
        state.docDirty.set(dKey, true)
        state.docSaveNotice = ''
      })
    }

    const saveBtn = document.getElementById('btn-save-doc')
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const text = state.docDrafts.get(dKey) ?? ''
        setBusy(saveBtn, true, 'Salvando...')
        try {
          const res = await apiJson(`/api/agentes/${encodeURIComponent(state.activeStationId)}`, {
            method: 'POST',
            body: JSON.stringify({
              token: state.token,
              docType,
              conteudo: text,
            }),
          })
          state.docDirty.set(dKey, false)
          if (state.drawerData?.docs) state.drawerData.docs[docType] = text
          state.docSaveNotice = `Salvo (${res.saved?.bytes ?? text.length} bytes)`
          showToast(`${meta.file} atualizado com sucesso.`, 'success')
          renderDrawer()
        } catch (err) {
          showBanner(err.message, 'error')
        } finally {
          setBusy(saveBtn, false)
        }
      })
    }
  }

  // ---------------- Acervo de Garrafas Modal ----------------
  function openAcervoModal() {
    const backdrop = document.getElementById('acervo-backdrop')
    if (!backdrop) return
    state.acervoOpen = true
    backdrop.hidden = false
    const searchInput = document.getElementById('acervo-search')
    if (searchInput) {
      searchInput.value = state.acervoSearch || ''
      searchInput.focus()
    }
    renderAcervoModal()
    loadAcervo()
  }

  function closeAcervoModal() {
    state.acervoOpen = false
    const backdrop = document.getElementById('acervo-backdrop')
    if (backdrop) backdrop.hidden = true
  }

  async function loadAcervo() {
    state.acervoLoading = true
    state.acervoError = ''
    renderAcervoModal()
    try {
      const data = await apiJson('/api/acervo/garrafas')
      state.acervoData = data
      state.acervoLoading = false
      renderAcervoModal()
    } catch (err) {
      state.acervoLoading = false
      state.acervoError = err.message || 'Não foi possível carregar o acervo de garrafas.'
      renderAcervoModal()
    }
  }

  function renderAcervoModal() {
    if (!state.acervoOpen) return
    const summaryEl = document.getElementById('acervo-summary')
    const bodyEl = document.getElementById('acervo-body')
    const btnAll = document.getElementById('btn-acervo-filter-all')
    const btnMissing = document.getElementById('btn-acervo-filter-missing')

    if (btnAll && btnMissing) {
      const isMissing = state.acervoFilter === 'missing'
      btnAll.classList.toggle('is-active', !isMissing)
      btnAll.setAttribute('aria-pressed', !isMissing ? 'true' : 'false')
      btnMissing.classList.toggle('is-active', isMissing)
      btnMissing.setAttribute('aria-pressed', isMissing ? 'true' : 'false')
    }

    if (summaryEl) {
      if (state.acervoData) {
        const comFoto = Number(state.acervoData.comFoto) || 0
        const total = Number(state.acervoData.total) || 0
        summaryEl.textContent = `${comFoto} com foto real / ${total} vinhos ativos`
      } else if (state.acervoLoading) {
        summaryEl.textContent = 'Sincronizando fotos locais e catálogo...'
      } else {
        summaryEl.textContent = 'Acervo local de referências visuais'
      }
    }

    if (!bodyEl) return

    if (state.acervoLoading && !state.acervoData) {
      bodyEl.innerHTML = '<div class="empty-state-card"><p class="empty-state-desc">Carregando vinhos e fotos do acervo...</p></div>'
      return
    }

    if (state.acervoError) {
      bodyEl.innerHTML = `
        <div class="empty-state-card">
          <h3 class="empty-state-title">Falha ao carregar acervo</h3>
          <p class="empty-state-desc">${esc(state.acervoError)}</p>
          <button type="button" id="btn-retry-acervo" class="btn btn-primary">Tentar novamente</button>
        </div>
      `
      const retry = document.getElementById('btn-retry-acervo')
      if (retry) retry.addEventListener('click', loadAcervo)
      return
    }

    const allItems = Array.isArray(state.acervoData?.itens) ? state.acervoData.itens : []
    if (!allItems.length) {
      bodyEl.innerHTML = `
        <div class="empty-state-card">
          <h3 class="empty-state-title">Nenhum vinho ativo encontrado</h3>
          <p class="empty-state-desc">Verifique a conexão com o catálogo no Supabase para listar os rótulos disponíveis.</p>
        </div>
      `
      return
    }

    const term = String(state.acervoSearch || '').trim().toLowerCase()
    const filtered = allItems.filter((item) => {
      if (state.acervoFilter === 'missing' && item.temFotoLocal) return false
      if (!term) return true
      const hay = `${item.nome || ''} ${item.slug || ''} ${item.uva || ''} ${item.tipo_vinho || ''}`.toLowerCase()
      return hay.includes(term)
    })

    if (!filtered.length) {
      bodyEl.innerHTML = `
        <div class="empty-state-card">
          <h3 class="empty-state-title">Nenhum vinho corresponde ao filtro</h3>
          <p class="empty-state-desc">Ajuste a busca ou volte para todos os vinhos do catálogo.</p>
          <button type="button" id="btn-clear-acervo-filters" class="btn btn-secondary">Limpar filtros</button>
        </div>
      `
      const clearBtn = document.getElementById('btn-clear-acervo-filters')
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          state.acervoSearch = ''
          state.acervoFilter = 'all'
          const searchInput = document.getElementById('acervo-search')
          if (searchInput) searchInput.value = ''
          renderAcervoModal()
        })
      }
      return
    }

    bodyEl.innerHTML = `<div class="acervo-grid">${filtered
      .map((item) => {
        const slug = item.slug
        const urlDraft = state.acervoUrlDrafts.get(slug) || ''
        const imgSrc = item.temFotoLocal ? item.previewUrl || `/acervo/garrafas/${encodeURIComponent(slug)}` : ''
        const details = [item.tipo_vinho, item.uva].filter(Boolean).join(' · ') || 'Rótulo do catálogo'
        const stockText = item.estoque != null ? `${item.estoque} em estoque` : 'Estoque N/D'
        return `
          <article class="acervo-item" data-acervo-slug="${esc(slug)}">
            <div class="acervo-thumb">
              ${
                imgSrc
                  ? `<img class="acervo-thumb-img" src="${esc(imgSrc)}" alt="Garrafa de ${esc(item.nome)}" loading="lazy" decoding="async">`
                  : '<div class="acervo-thumb-empty">Sem foto</div>'
              }
            </div>
            <div class="acervo-item-main">
              <div class="acervo-item-head">
                <strong class="acervo-item-name" title="${esc(item.nome)}">${esc(item.nome)}</strong>
                <span class="status-pill ${item.temFotoLocal ? 'is-green' : 'is-amber'}">${item.temFotoLocal ? 'Foto real' : 'Sem foto'}</span>
              </div>
              <div class="acervo-item-meta">${esc(stockText)} · ${esc(details)}</div>
              <div class="acervo-item-actions">
                <input type="file" accept="image/png,image/jpeg" class="acervo-file-input" data-acervo-file="${esc(slug)}" hidden>
                <button type="button" class="btn btn-secondary btn-sm" data-acervo-pick="${esc(slug)}">
                  <span class="btn-label">Enviar foto (PNG/JPG)</span>
                </button>
                <div class="acervo-url-row">
                  <input
                    type="url"
                    class="text-input acervo-url-input"
                    data-acervo-url="${esc(slug)}"
                    value="${esc(urlDraft)}"
                    placeholder="Colar URL oficial (Vivino/vinícola)..."
                    aria-label="URL oficial da garrafa ${esc(item.nome)}"
                  >
                  <button type="button" class="btn btn-primary btn-sm" data-acervo-download="${esc(slug)}">
                    <span class="btn-label">Baixar</span>
                  </button>
                </div>
              </div>
              <div class="field-error" data-acervo-error="${esc(slug)}" hidden></div>
            </div>
          </article>
        `
      })
      .join('')}</div>`

    const bySlug = new Map(filtered.map((i) => [i.slug, i]))

    bodyEl.querySelectorAll('.acervo-thumb-img').forEach((img) => {
      img.addEventListener('error', () => {
        const box = img.parentElement
        if (box) box.innerHTML = '<div class="acervo-thumb-empty">Sem foto</div>'
      })
    })

    bodyEl.querySelectorAll('[data-acervo-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slug = btn.dataset.acervoPick
        const fileInput = bodyEl.querySelector(`[data-acervo-file="${CSS.escape(slug)}"]`)
        if (fileInput) fileInput.click()
      })
    })

    bodyEl.querySelectorAll('[data-acervo-file]').forEach((input) => {
      input.addEventListener('change', async () => {
        const slug = input.dataset.acervoFile
        const item = bySlug.get(slug)
        const file = input.files && input.files[0]
        if (!item || !file) return
        const errEl = bodyEl.querySelector(`[data-acervo-error="${CSS.escape(slug)}"]`)
        if (!['image/png', 'image/jpeg'].includes(file.type)) {
          if (errEl) {
            errEl.textContent = 'Envie um arquivo PNG ou JPG válido.'
            errEl.hidden = false
          }
          input.value = ''
          return
        }
        const pickBtn = bodyEl.querySelector(`[data-acervo-pick="${CSS.escape(slug)}"]`)
        if (errEl) errEl.hidden = true
        setBusy(pickBtn, true, 'Enviando...')
        try {
          const dataUrl = await readFileAsDataUrl(file)
          await apiJson('/api/acervo/garrafas', {
            method: 'POST',
            body: JSON.stringify({
              token: state.token,
              slug: item.slug,
              nome: item.nome,
              dataUrl,
            }),
          })
          showToast(`Foto de ${item.nome} salva no acervo!`, 'success')
          await loadAcervo()
          refreshCatalog().catch(() => {})
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message
            errEl.hidden = false
          }
        } finally {
          setBusy(pickBtn, false)
        }
      })
    })

    bodyEl.querySelectorAll('[data-acervo-url]').forEach((urlInput) => {
      urlInput.addEventListener('input', () => {
        const slug = urlInput.dataset.acervoUrl
        state.acervoUrlDrafts.set(slug, urlInput.value)
        const errEl = bodyEl.querySelector(`[data-acervo-error="${CSS.escape(slug)}"]`)
        if (errEl) errEl.hidden = true
      })
    })

    bodyEl.querySelectorAll('[data-acervo-download]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slug = btn.dataset.acervoDownload
        const item = bySlug.get(slug)
        if (!item) return
        const url = String(state.acervoUrlDrafts.get(slug) || '').trim()
        const errEl = bodyEl.querySelector(`[data-acervo-error="${CSS.escape(slug)}"]`)
        if (!url) {
          if (errEl) {
            errEl.textContent = 'Cole a URL oficial da garrafa antes de baixar.'
            errEl.hidden = false
          }
          return
        }
        if (errEl) errEl.hidden = true
        setBusy(btn, true, 'Baixando...')
        try {
          await apiJson('/api/acervo/garrafas', {
            method: 'POST',
            body: JSON.stringify({
              token: state.token,
              slug: item.slug,
              nome: item.nome,
              url,
            }),
          })
          state.acervoUrlDrafts.delete(slug)
          showToast(`Foto oficial de ${item.nome} baixada para o acervo!`, 'success')
          await loadAcervo()
          refreshCatalog().catch(() => {})
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message
            errEl.hidden = false
          }
        } finally {
          setBusy(btn, false)
        }
      })
    })
  }

  // ---------------- Data & SSE Sync ----------------
  async function refreshAlerts() {
    try {
      const res = await apiJson('/api/alertas')
      state.alertas = Array.isArray(res?.alertas) ? res.alertas : []
      state.webhookConfigurado = Boolean(res?.webhookConfigurado)
      renderCloudAlerts()
      if (state.healthOpen) renderHealthPanel()
    } catch {}
  }

  function renderCloudAlerts() {
    const bar = document.getElementById('cloud-alerts-bar')
    if (!bar) return
    const list = Array.isArray(state.alertas) ? state.alertas : []
    if (!list.length) {
      bar.hidden = true
      bar.innerHTML = ''
      return
    }
    bar.hidden = false
    bar.innerHTML = list
      .map(
        (al) => `
        <div class="cloud-alert-card is-${esc(al.severidade || 'aviso')}">
          <div class="cloud-alert-body">
            <strong>${esc(al.titulo || 'Alerta da Fábrica')}</strong>
            <span>${esc(al.mensagem || '')}</span>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-dismiss-alert="${esc(al.id)}">Marcar como visto</button>
        </div>
      `
      )
      .join('')
    bar.querySelectorAll('[data-dismiss-alert]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.dismissAlert
        setBusy(btn, true, 'Salvando...')
        try {
          await apiPost('/api/alertas/ler', { token: state.token, id })
          state.alertas = state.alertas.filter((a) => a.id !== id)
          renderCloudAlerts()
        } catch (err) {
          showToast(err.message, 'error')
        } finally {
          setBusy(btn, false)
        }
      })
    })
  }

  async function refreshMetrics() {
    try {
      const data = await apiJson('/api/metricas')
      state.metrics = data
      renderMetricsPanel()
    } catch {}
  }

  function renderMetricsPanel() {
    const el = document.getElementById('metrics-section')
    if (!el) return
    const m = state.metrics

    if (!m) {
      el.innerHTML = `
        <div class="section-head-compact">
          <h2 class="section-kicker">Desempenho @vinhedovirtual</h2>
          <span class="catalog-summary">Carregando métricas recentes...</span>
        </div>
      `
      return
    }

    const conta = m.conta
    const contaSummary = conta
      ? `@${conta.username || 'vinhedovirtual'}${conta.followers_count !== null && conta.followers_count !== undefined ? ` · ${conta.followers_count} seguidores` : ''}${conta.media_count !== null && conta.media_count !== undefined ? ` · ${conta.media_count} posts` : ''}`
      : `${m.totalPosts || 0} posts analisados`

    const topHtml = (m.topPosts || []).length
      ? (m.topPosts || [])
          .map((p) => {
            const href = safeHref(p.permalink)
            const titleText = esc(p.vinho ? `${p.vinho} · ${p.titulo || ''}` : p.titulo || p.formato)
            const stats = [
              `${p.like_count ?? 0} curtidas`,
              `${p.comments_count ?? 0} coment.`,
              p.reach !== null && p.reach !== undefined ? `${p.reach} alcance` : null,
              p.saved !== null && p.saved !== undefined ? `${p.saved} salv.` : null,
            ]
              .filter(Boolean)
              .join(' · ')
            return `
              <li class="metrics-row">
                <div class="metrics-row-main">
                  <span class="piece-format-tag">${esc(p.formato || 'Post')}</span>
                  ${href ? `<a class="metrics-post-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${titleText}</a>` : `<span>${titleText}</span>`}
                </div>
                <span class="metrics-row-stats">${esc(stats)}</span>
              </li>
            `
          })
          .join('')
      : '<li class="metrics-empty">Nenhuma métrica sincronizada ainda. Clique em "Atualizar métricas".</li>'

    const formatHtml = (m.porFormato || []).length
      ? (m.porFormato || [])
          .map(
            (f) => `
            <li class="metrics-row">
              <strong>${esc(f.formato)} (${f.posts})</strong>
              <span class="metrics-row-stats">média ${f.mediaLikes} curtidas · ${f.mediaComentarios} coment.${f.mediaAlcance !== null && f.mediaAlcance !== undefined ? ` · ${f.mediaAlcance} alcance` : ''}</span>
            </li>
          `
          )
          .join('')
      : '<li class="metrics-empty">Sem dados por formato ainda.</li>'

    const winesHtml = (m.melhoresVinhos || []).length
      ? `
        <div class="metrics-wines-strip">
          <strong>Vinhos em destaque:</strong>
          ${(m.melhoresVinhos || [])
            .map((w) => `<span class="metrics-wine-chip">${esc(w.vinho)} (${w.mediaLikes}♥ / ${w.mediaComentarios}💬)</span>`)
            .join('')}
        </div>
      `
      : ''

    el.innerHTML = `
      <div class="section-head-compact">
        <div>
          <h2 class="section-kicker">Desempenho @vinhedovirtual</h2>
          <span class="catalog-summary">${esc(contaSummary)}${m.ultimaColetaEm ? ` · atualizado às ${esc(formatTimeShort(m.ultimaColetaEm))}` : ''}</span>
        </div>
        <button type="button" id="btn-sync-metrics" class="btn btn-secondary btn-sm" ${state.metricsLoading ? 'disabled' : ''}>${state.metricsLoading ? 'Atualizando...' : 'Atualizar métricas'}</button>
      </div>

      <div class="metrics-stats-grid">
        <div class="metrics-stat-card">
          <span class="metrics-stat-label">Posts analisados</span>
          <strong class="metrics-stat-value">${m.totalPosts || 0}</strong>
        </div>
        <div class="metrics-stat-card">
          <span class="metrics-stat-label">Média de curtidas</span>
          <strong class="metrics-stat-value">${m.mediaLikes ?? 0}</strong>
        </div>
        <div class="metrics-stat-card">
          <span class="metrics-stat-label">Média de comentários</span>
          <strong class="metrics-stat-value">${m.mediaComentarios ?? 0}</strong>
        </div>
        ${
          m.insightsDisponivel && m.mediaAlcance !== null && m.mediaAlcance !== undefined
            ? `
          <div class="metrics-stat-card">
            <span class="metrics-stat-label">Alcance médio</span>
            <strong class="metrics-stat-value">${m.mediaAlcance}</strong>
          </div>
        `
            : ''
        }
      </div>

      <div class="metrics-columns">
        <div class="metrics-subcard">
          <h3 class="metrics-subtitle">Melhores posts recentes</h3>
          <ul class="metrics-list">${topHtml}</ul>
        </div>
        <div class="metrics-subcard">
          <h3 class="metrics-subtitle">Comparativo por formato</h3>
          <ul class="metrics-list">${formatHtml}</ul>
          ${winesHtml}
        </div>
      </div>

      ${
        !m.insightsDisponivel && m.totalPosts > 0
          ? '<p class="metrics-hint">Alcance, salvamentos e compartilhamentos serão exibidos automaticamente quando a permissão <code>instagram_manage_insights</code> estiver ativa no token Meta.</p>'
          : ''
      }
    `

    const syncBtn = document.getElementById('btn-sync-metrics')
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        state.metricsLoading = true
        renderMetricsPanel()
        try {
          const res = await apiPost('/api/metricas/sincronizar', { token: state.token })
          if (res?.resumo) state.metrics = res.resumo
          showToast(`Métricas sincronizadas (${res?.sincronizados ?? 0} posts)!`, 'success')
        } catch (err) {
          showToast(err.message, 'error')
        } finally {
          state.metricsLoading = false
          renderMetricsPanel()
        }
      })
    }
  }

  async function refreshCatalog() {
    try {
      const dia = state.snapshot?.lote?.diaAtual || ''
      const q = dia ? `?dia=${encodeURIComponent(dia)}` : ''
      const cat = await apiJson(`/api/catalogo${q}`)
      state.catalog = cat
      renderTopbar()
      renderWeeklyStrip()
    } catch {
      renderTopbar()
    }
  }

  function syncWeekDayFromSnapshot(snap, force = false) {
    if (!force && state.weekDayManuallySelected) return
    const nextDay = snap?.gradeLote?.diaSemana ?? snap?.gradeHoje?.diaSemana
    if (typeof nextDay === 'number') {
      state.selectedWeekDay = nextDay
    }
  }

  async function refreshSnapshot() {
    const lote = state.snapshot?.lote || {}
    const prevLotDay = lote.diaAtual || null
    const params = new URLSearchParams()
    if (lote.diaAtual) params.set('dia', lote.diaAtual)
    if (lote.historico) params.set('historico', '1')
    const data = await apiJson(`/api/estado?${params.toString()}`)
    if (data.token) state.token = data.token
    state.snapshot = data
    const lotChanged = (data?.lote?.diaAtual || null) !== prevLotDay
    syncWeekDayFromSnapshot(data, lotChanged && !state.weekDayManuallySelected)
    renderAll()
  }

  async function switchView(selectedDay, history) {
    const params = new URLSearchParams()
    if (selectedDay) params.set('dia', selectedDay)
    if (history) params.set('historico', '1')
    const qs = params.toString()
    try {
      window.history.replaceState(null, '', qs ? `/?${qs}` : '/')
    } catch {}
    try {
      const data = await apiJson(`/api/estado${qs ? `?${qs}` : ''}`)
      if (data.token) state.token = data.token
      state.snapshot = data
      state.weekDayManuallySelected = false
      syncWeekDayFromSnapshot(data, true)
      renderAll()
      connectSse()
      refreshCatalog()
    } catch (err) {
      showBanner(err.message, 'error')
    }
  }

  function scheduleRefresh() {
    if (state.refreshTimer) clearTimeout(state.refreshTimer)
    state.refreshTimer = setTimeout(() => {
      refreshSnapshot().catch(() => {})
    }, 280)
  }

  function connectSse() {
    if (state.eventSource) {
      state.eventSource.close()
      state.eventSource = null
    }
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer)
      state.reconnectTimer = null
    }
    if (navigator.onLine === false) {
      state.sseStatus = 'offline'
      renderTopbar()
      return
    }

    const lote = state.snapshot?.lote || {}
    const params = new URLSearchParams()
    if (lote.diaAtual) params.set('dia', lote.diaAtual)
    if (lote.historico) params.set('historico', '1')
    const es = new EventSource(`/api/eventos?${params.toString()}`)
    state.eventSource = es

    es.onopen = () => {
      state.sseStatus = 'live'
      renderTopbar()
    }

    es.onmessage = (ev) => {
      state.sseStatus = 'live'
      let msg = null
      try {
        msg = JSON.parse(ev.data)
      } catch {
        return
      }
      if (!msg || !msg.tipo) return

      if (msg.tipo === 'init' && msg.snapshot) {
        state.snapshot = msg.snapshot
        syncWeekDayFromSnapshot(msg.snapshot)
        renderAll()
        return
      }

      if (msg.tipo === 'sync' && msg.snapshot) {
        const prevLotDay = state.snapshot?.lote?.diaAtual || null
        state.snapshot = msg.snapshot
        const lotChanged = (msg.snapshot?.lote?.diaAtual || null) !== prevLotDay
        syncWeekDayFromSnapshot(msg.snapshot, lotChanged && !state.weekDayManuallySelected)
        renderTopbar()
        renderStudioAndConveyor()
        renderWeeklyStrip()
        renderPieces()
        if (state.activeStationId) {
          syncActiveDrawerLive(state.activeStationId)
        }
        return
      }

      if (msg.tipo === 'pergunta' || msg.tipo === 'resposta') {
        scheduleRefresh()
        if (state.activeStationId && (!msg.estacao || state.activeStationId === msg.estacao)) {
          syncActiveDrawerLive(state.activeStationId)
        }
        return
      }

      if (msg.tipo === 'acervo') {
        refreshCatalog().catch(() => {})
        if (state.acervoOpen) loadAcervo()
        return
      }

      if (msg.tipo === 'alerta') {
        refreshAlerts().catch(() => {})
        return
      }

      if (msg.tipo === 'metricas') {
        refreshMetrics().catch(() => {})
        return
      }

      if (msg.tipo === 'estacao') {
        const list = state.snapshot?.estacoes || []
        const idx = list.findIndex((s) => s.id === msg.estacao)
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...msg }
        }
        const newLog = {
          id: Date.now(),
          estacao: msg.estacao,
          nivel: msg.status === 'erro' ? 'erro' : 'info',
          mensagem: msg.tarefa || msg.status,
          dia: msg.diaAtual || null,
          pecaId: msg.pecaAtual || null,
          criadoEm: msg.atualizadoEm || new Date().toISOString(),
        }
        state.snapshot.logs = [newLog, ...(state.snapshot.logs || [])].slice(0, 45)
        if (state.activeStationId === msg.estacao && state.drawerData) {
          state.drawerData.estacao = { ...state.drawerData.estacao, ...msg }
          state.drawerData.logs = [newLog, ...(state.drawerData.logs || [])].slice(0, 40)
          if (state.drawerTab === 'logs') renderDrawer()
          else renderDrawerHeader()
        }
        renderStudioAndConveyor()
        return
      }

      if (msg.tipo === 'config' && msg.config) {
        state.snapshot.config = msg.config
        if (Array.isArray(msg.estacoes)) {
          state.snapshot.estacoes = msg.estacoes
          renderStudioAndConveyor()
        }
        renderTopbar()
        if (state.activeStationId) renderDrawerHeader()
        return
      }

      if (msg.tipo === 'lote' || msg.tipo === 'despacho' || msg.tipo === 'agente-doc') {
        scheduleRefresh()
        return
      }

      if (msg.tipo === 'fila-semanal') {
        if (msg.fila) {
          state.snapshot.filaSemanal = msg.fila
          renderWeeklyBatchBar()
        }
        scheduleRefresh()
      }
    }

    es.onerror = () => {
      es.close()
      state.eventSource = null
      state.sseStatus = navigator.onLine === false ? 'offline' : 'reconnecting'
      renderTopbar()
      if (navigator.onLine !== false) {
        state.reconnectTimer = setTimeout(connectSse, 3000)
      }
    }
  }

  // ---------------- Global Actions ----------------
  async function updateConfig(patch, triggerBtn) {
    setBusy(triggerBtn, true, 'Atualizando...')
    try {
      const res = await apiJson('/api/config', {
        method: 'POST',
        body: JSON.stringify({ token: state.token, ...patch }),
      })
      state.snapshot.config = res.config
      if (Array.isArray(res.estacoes)) {
        state.snapshot.estacoes = res.estacoes
        renderStudioAndConveyor()
      }
      renderTopbar()
      renderWeeklyBatchBar()
      if (state.activeStationId) renderDrawerHeader()
      showToast('Configuração da fábrica atualizada.', 'success')
    } catch (err) {
      showBanner(err.message, 'error')
    } finally {
      setBusy(triggerBtn, false)
    }
  }

  async function triggerProduceLot(btn) {
    setBusy(btn, true, 'Disparando...')
    try {
      const res = await apiJson('/api/executar', {
        method: 'POST',
        body: JSON.stringify({
          token: state.token,
          acao: 'produzir-lote',
        }),
      })
      showToast(`Produção disparada para ${res.diaAlvo || 'o próximo lote'} (modelo ${res.dispatch?.model || 'flash'}). Acompanhe no estúdio acima.`, 'success')
      refreshSnapshot().catch(() => {})
    } catch (err) {
      if (err.status === 409) {
        if (err.data?.lock) {
          state.snapshot.producaoAtiva = err.data.lock
        }
        showToast(err.message, 'error')
        showBanner(err.message, 'warning')
      } else {
        showBanner(err.message, 'error')
      }
    } finally {
      setBusy(btn, false)
      renderTopbar()
      renderPieces()
    }
  }

  function triggerProduceWeek(dias, btn) {
    openConfirm({
      title: `Produzir próximos ${dias} dias faltantes em sequência?`,
      description: `Os próximos ${dias} dias sem lote completo serão adicionados à fila semanal e produzidos um por vez, começando pelo próximo dia pendente.`,
      confirmLabel: `Enfileirar ${dias} dias`,
      onConfirm: async () => {
        setBusy(btn, true, 'Enfileirando...')
        try {
          const res = await apiJson('/api/produzir-semana', {
            method: 'POST',
            body: JSON.stringify({ token: state.token, dias }),
          })
          if (res.fila) state.snapshot.filaSemanal = res.fila
          const listLabel = Array.isArray(res.diasAdicionados) ? res.diasAdicionados.join(', ') : `${dias} dias`
          showToast(`Fila semanal iniciada (${listLabel}).`, 'success')
          refreshSnapshot().catch(() => {})
        } catch (err) {
          showBanner(err.message, 'error')
        } finally {
          setBusy(btn, false)
          renderWeeklyBatchBar()
          renderTopbar()
        }
      },
    })
  }

  async function triggerCancelWeeklyQueue(btn) {
    setBusy(btn, true, 'Cancelando...')
    try {
      const res = await apiJson('/api/produzir-semana/cancelar', {
        method: 'POST',
        body: JSON.stringify({ token: state.token }),
      })
      if (res.fila) state.snapshot.filaSemanal = res.fila
      showToast(`Fila pendente cancelada (${res.cancelados || 0} dia(s)).`, 'success')
      refreshSnapshot().catch(() => {})
    } catch (err) {
      showBanner(err.message, 'error')
    } finally {
      setBusy(btn, false)
      renderWeeklyBatchBar()
    }
  }

  async function triggerStation(btn) {
    if (!state.activeStationId) return
    setBusy(btn, true, 'Acionando...')
    try {
      const res = await apiJson('/api/executar', {
        method: 'POST',
        body: JSON.stringify({
          token: state.token,
          acao: 'testar-estacao',
          estacao: state.activeStationId,
          dia: state.snapshot?.lote?.diaAtual || undefined,
        }),
      })
      showToast(`Estação ${state.activeStationId} acionada (${res.dispatch?.model || 'flash'}).`, 'success')
    } catch (err) {
      showBanner(err.message, 'error')
    } finally {
      setBusy(btn, false)
    }
  }

  function renderAll() {
    renderTopbar()
    renderCloudAlerts()
    renderStudioAndConveyor()
    renderWeeklyStrip()
    renderMetricsPanel()
    renderPieces()
    if (state.activeStationId) renderDrawerHeader()
  }

  function bindGlobalEvents() {
    const btnHomolog = document.getElementById('btn-mode-homologacao')
    const btnAuto = document.getElementById('btn-mode-autopilot')
    if (btnHomolog) {
      btnHomolog.addEventListener('click', () => {
        if (state.snapshot?.config?.modo_operacao === 'homologacao') return
        updateConfig({ modo_operacao: 'homologacao' }, btnHomolog)
      })
    }
    if (btnAuto) {
      btnAuto.addEventListener('click', () => {
        if (state.snapshot?.config?.modo_operacao === 'autopilot') return
        openConfirm({
          title: 'Ativar Piloto Automático 100%?',
          description:
            'Neste modo, peças aprovadas pelo QA autônomo seguem o fluxo automático sem exigir sua aprovação manual prévia. Você pode voltar para Homologação a qualquer momento.',
          confirmLabel: 'Ativar Piloto Automático',
          onConfirm: () => updateConfig({ modo_operacao: 'autopilot' }, btnAuto),
        })
      })
    }

    const btnPause = document.getElementById('btn-pause-toggle')
    if (btnPause) {
      btnPause.addEventListener('click', () => {
        const pausedNow = state.snapshot?.config?.pausada === 'true'
        updateConfig({ pausada: pausedNow ? 'false' : 'true' }, btnPause)
      })
    }

    const btnProduce = document.getElementById('btn-produce-lot')
    if (btnProduce) {
      btnProduce.addEventListener('click', () => triggerProduceLot(btnProduce))
    }

    const btnOpenAcervo = document.getElementById('btn-open-acervo')
    if (btnOpenAcervo) {
      btnOpenAcervo.addEventListener('click', openAcervoModal)
    }

    const btnCloseAcervo = document.getElementById('btn-close-acervo')
    const acervoBackdrop = document.getElementById('acervo-backdrop')
    const acervoSearch = document.getElementById('acervo-search')
    if (btnCloseAcervo) btnCloseAcervo.addEventListener('click', closeAcervoModal)
    if (acervoBackdrop) {
      acervoBackdrop.addEventListener('click', (ev) => {
        if (ev.target === acervoBackdrop) closeAcervoModal()
      })
    }
    if (acervoSearch) {
      acervoSearch.addEventListener('input', () => {
        state.acervoSearch = acervoSearch.value
        renderAcervoModal()
      })
    }
    document.querySelectorAll('[data-acervo-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.acervoFilter = btn.dataset.acervoFilter || 'all'
        renderAcervoModal()
      })
    })

    const toggleHealth = () => {
      state.healthOpen = !state.healthOpen
      renderTopbar()
    }
    const btnSupa = document.getElementById('btn-health-supabase')
    const btnMeta = document.getElementById('btn-health-meta')
    if (btnSupa) btnSupa.addEventListener('click', toggleHealth)
    if (btnMeta) btnMeta.addEventListener('click', toggleHealth)

    const tabDesk = document.getElementById('tab-approval-desk')
    const tabHist = document.getElementById('tab-lot-history')
    if (tabDesk) tabDesk.addEventListener('click', () => switchView(null, false))
    if (tabHist) tabHist.addEventListener('click', () => switchView(null, true))

    const daySelect = document.getElementById('day-select')
    if (daySelect) {
      daySelect.addEventListener('change', () => {
        if (!daySelect.value) return
        switchView(daySelect.value, Boolean(state.snapshot?.lote?.historico))
      })
    }

    // Drawer events
    const btnCloseDrawer = document.getElementById('btn-close-drawer')
    const drawerBackdrop = document.getElementById('drawer-backdrop')
    const btnTriggerStation = document.getElementById('btn-trigger-station')
    if (btnCloseDrawer) btnCloseDrawer.addEventListener('click', closeInspector)
    if (drawerBackdrop) drawerBackdrop.addEventListener('click', closeInspector)
    if (btnTriggerStation) btnTriggerStation.addEventListener('click', () => triggerStation(btnTriggerStation))

    document.querySelectorAll('.drawer-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.drawerTab = tab.dataset.tab || 'logs'
        renderDrawer()
      })
    })

    // Confirm modal events
    const btnCancel = document.getElementById('btn-confirm-cancel')
    const btnOk = document.getElementById('btn-confirm-ok')
    const confirmBackdrop = document.getElementById('confirm-backdrop')
    if (btnCancel) btnCancel.addEventListener('click', closeConfirm)
    if (confirmBackdrop) {
      confirmBackdrop.addEventListener('click', (ev) => {
        if (ev.target === confirmBackdrop) closeConfirm()
      })
    }
    if (btnOk) {
      btnOk.addEventListener('click', async () => {
        const fn = state.confirmAction
        closeConfirm()
        if (typeof fn === 'function') await fn()
      })
    }

    // Keyboard Escape closes modal or drawer
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return
      const modal = document.getElementById('confirm-backdrop')
      if (modal && !modal.hidden) {
        closeConfirm()
        return
      }
      if (state.acervoOpen) {
        closeAcervoModal()
        return
      }
      if (state.activeStationId) closeInspector()
    })

    window.addEventListener('online', () => {
      state.sseStatus = 'connecting'
      renderTopbar()
      connectSse()
    })
    window.addEventListener('offline', () => {
      state.sseStatus = 'offline'
      renderTopbar()
    })
  }

  // ---------------- Boot ----------------
  bindGlobalEvents()
  renderAll()
  connectSse()
  refreshCatalog()
  refreshAlerts()
  refreshMetrics()

  if (boot.notice) {
    showToast(boot.notice, 'success')
    try {
      const u = new URL(window.location.href)
      if (u.searchParams.has('ok')) {
        u.searchParams.delete('ok')
        window.history.replaceState(null, '', u.pathname + (u.search ? u.search : ''))
      }
    } catch {}
  }
})()
