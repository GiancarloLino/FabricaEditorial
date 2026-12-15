// Camada de shell HTML5 da Fábrica Editorial Vinhedo Virtual (@vinhedovirtual).
// Respeita estritamente a CSP (script-src 'self'): nenhum script ou handler inline.

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function serializeBootJson(payload) {
  return JSON.stringify(payload)
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function renderShell({ token, snapshot, notice = '' }) {
  const safeJson = serializeBootJson({
    token: String(token || ''),
    snapshot: snapshot || {},
    notice: String(notice || ''),
  })

  const config = snapshot?.config || {}
  const conta = config.conta || '@vinhedovirtual'
  const agora = snapshot?.agora || ''
  const fuso = snapshot?.fuso || 'America/Campo_Grande'
  const pausada = config.pausada === 'true'
  const modo = config.modo_operacao === 'autopilot' ? 'autopilot' : 'homologacao'
  const pendencias = Array.isArray(snapshot?.saude?.pendencias) ? snapshot.saude.pendencias : []
  const metaPronta = Boolean(snapshot?.saude?.meta?.prontaParaPublicar)
  const lock = snapshot?.producaoAtiva || null
  const produceDisabled = pausada || Boolean(lock)
  const produceLabel = lock ? (lock.dia ? `Produção em andamento (${lock.dia})` : 'Produção em andamento') : 'Produzir lote agora'

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Fábrica Editorial · Vinhedo Virtual</title>
  <link rel="preload" as="image" href="/estudio.png">
  <link rel="stylesheet" href="/styles.css">
  <script src="/app.js" defer></script>
</head>
<body>
  <div id="app" class="app-shell">
    <header class="topbar" role="banner">
      <div class="topbar-inner">
        <div class="brand-block">
          <div class="brand-eyebrow">VINHEDO VIRTUAL · ${escapeHtml(conta)}</div>
          <div class="brand-title-row">
            <h1 class="brand-title">Fábrica editorial</h1>
            <span id="clock-chip" class="clock-chip" title="Fuso horário de operação">${escapeHtml(agora)} · ${escapeHtml(fuso)}</span>
          </div>
        </div>

        <div class="topbar-controls">
          <div class="mode-switch" role="group" aria-label="Modo de operação">
            <button
              type="button"
              id="btn-mode-homologacao"
              class="mode-option ${modo === 'homologacao' ? 'is-active' : ''}"
              data-mode="homologacao"
              aria-pressed="${modo === 'homologacao' ? 'true' : 'false'}"
            >Homologação</button>
            <button
              type="button"
              id="btn-mode-autopilot"
              class="mode-option ${modo === 'autopilot' ? 'is-active' : ''}"
              data-mode="autopilot"
              aria-pressed="${modo === 'autopilot' ? 'true' : 'false'}"
            >Piloto Automático 100%</button>
          </div>

          <button
            type="button"
            id="btn-pause-toggle"
            class="btn btn-secondary ${pausada ? 'is-paused' : ''}"
            aria-pressed="${pausada ? 'true' : 'false'}"
          >${pausada ? 'Retomar Fábrica' : 'Pausar Fábrica'}</button>

          <button
            type="button"
            id="btn-produce-lot"
            class="btn btn-primary"
            ${produceDisabled ? 'disabled' : ''}
          >
            <span class="btn-label">${escapeHtml(produceLabel)}</span>
          </button>

          <button
            type="button"
            id="btn-open-acervo"
            class="btn btn-secondary"
          >Acervo de garrafas</button>
        </div>

        <div class="health-bar" aria-label="Estado das integrações">
          <span id="pill-sse" class="chrome-pill pill-slate" role="status" aria-live="polite">
            <span class="pill-dot" aria-hidden="true"></span>
            <span class="pill-text">Conectando...</span>
          </span>
          <button
            type="button"
            id="btn-health-supabase"
            class="chrome-pill pill-button pill-slate"
            aria-expanded="false"
            aria-controls="health-panel"
          >
            <span class="pill-dot" aria-hidden="true"></span>
            <span class="pill-text">Supabase Catálogo</span>
          </button>
          <button
            type="button"
            id="btn-health-meta"
            class="chrome-pill pill-button ${metaPronta ? 'pill-green' : 'pill-amber'}"
            aria-expanded="false"
            aria-controls="health-panel"
          >
            <span class="pill-dot" aria-hidden="true"></span>
            <span class="pill-text">${metaPronta ? 'Meta Graph API' : `Meta (${pendencias.length} pend.)`}</span>
          </button>
        </div>
      </div>

      <section id="health-panel" class="health-panel" hidden aria-label="Diagnóstico das integrações"></section>
    </header>

    <main class="workspace-main">
      <div id="global-banner" class="global-banner" role="alert" hidden></div>
      <div id="cloud-alerts-bar" class="cloud-alerts-bar" hidden aria-label="Alertas da operação em nuvem"></div>

      <section class="studio-section" aria-label="Chão da Fábrica Editorial">
        <div class="studio-scroll-wrap">
          <div class="studio-frame">
            <div id="studio-stage" class="studio-stage">
              <img
                class="studio-bg"
                src="/estudio.png"
                alt="Estúdio editorial da Vinhedo Virtual com cinco estações de trabalho"
                width="2172"
                height="724"
                decoding="async"
                fetchpriority="high"
              >
              <div id="studio-bays" class="studio-bays"></div>
            </div>
            <div id="conveyor-grid" class="conveyor-grid" aria-label="Esteira viva de produção"></div>
          </div>
        </div>
      </section>

      <section class="weekly-section" aria-label="Grade Editorial Semanal">
        <div class="section-head-compact">
          <h2 class="section-kicker">Grade semanal · Seg–Dom</h2>
          <span id="catalog-summary" class="catalog-summary">Sincronizando catálogo...</span>
        </div>
        <div id="weekly-batch-bar" class="weekly-batch-bar" aria-label="Produção em lote semanal"></div>
        <div id="weekly-strip" class="weekly-strip"></div>
        <div id="weekly-detail" class="weekly-detail"></div>
      </section>

      <section id="metrics-section" class="metrics-section" aria-label="Desempenho no Instagram"></section>

      <section class="desk-section" aria-label="Mesa de aprovação e histórico">
        <div class="desk-toolbar">
          <div class="desk-tabs" role="tablist" aria-label="Visualização de lotes">
            <button
              type="button"
              id="tab-approval-desk"
              class="desk-tab is-active"
              role="tab"
              aria-selected="true"
              data-view="desk"
            >Mesa de aprovação <span id="pending-badge" class="count-badge">0</span></button>
            <button
              type="button"
              id="tab-lot-history"
              class="desk-tab"
              role="tab"
              aria-selected="false"
              data-view="history"
            >Histórico de lotes</button>
          </div>

          <div class="desk-day-picker">
            <label for="day-select" class="field-label-inline">Lote do dia</label>
            <select id="day-select" class="select-input"></select>
          </div>
        </div>

        <div id="desk-day-pills" class="desk-day-pills" role="tablist" aria-label="Lotes ativos por dia" hidden></div>

        <div id="pieces-container" class="pieces-container"></div>
      </section>
    </main>

    <div id="drawer-backdrop" class="drawer-backdrop" hidden></div>
    <aside
      id="inspector-drawer"
      class="inspector-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
      hidden
    >
      <div class="drawer-header">
        <div class="drawer-title-group">
          <div class="drawer-eyebrow">
            <span id="drawer-station-num" class="station-num-badge">01</span>
            <span id="drawer-station-role" class="drawer-role">Estação</span>
            <span id="drawer-station-status" class="status-pill">ocioso</span>
          </div>
          <h2 id="drawer-title" class="drawer-title">Inspetor de estação</h2>
          <p id="drawer-task" class="drawer-task"></p>
        </div>
        <div class="drawer-header-actions">
          <button type="button" id="btn-trigger-station" class="btn btn-primary btn-sm">Acionar estação</button>
          <button type="button" id="btn-close-drawer" class="btn btn-ghost btn-icon" aria-label="Fechar inspetor">✕</button>
        </div>
      </div>

      <div class="drawer-tabs" role="tablist" aria-label="Seções do agente">
        <button type="button" class="drawer-tab is-active" role="tab" aria-selected="true" data-tab="logs">Ao vivo &amp; Logs</button>
        <button type="button" id="drawer-tab-conversa" class="drawer-tab" role="tab" aria-selected="false" data-tab="conversa" data-drawer-tab="conversa">Conversa <span id="drawer-conversa-badge" class="count-badge" hidden>0</span></button>
        <button type="button" class="drawer-tab" role="tab" aria-selected="false" data-tab="prompt">Prompt (PROMPT.md)</button>
        <button type="button" class="drawer-tab" role="tab" aria-selected="false" data-tab="skill">Skill (SKILL.md)</button>
        <button type="button" class="drawer-tab" role="tab" aria-selected="false" data-tab="aprendizados">Aprendizados (APRENDIZADOS.md)</button>
      </div>

      <div id="drawer-body" class="drawer-body"></div>
    </aside>

    <div id="confirm-backdrop" class="modal-backdrop" hidden>
      <div
        id="confirm-dialog"
        class="modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-desc"
      >
        <h3 id="confirm-title" class="modal-title">Confirmar ação</h3>
        <p id="confirm-desc" class="modal-desc"></p>
        <div class="modal-actions">
          <button type="button" id="btn-confirm-cancel" class="btn btn-secondary">Cancelar</button>
          <button type="button" id="btn-confirm-ok" class="btn btn-primary">Confirmar</button>
        </div>
      </div>
    </div>

    <div id="acervo-backdrop" class="modal-backdrop" hidden>
      <div
        id="acervo-modal"
        class="modal-card modal-card-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="acervo-modal-title"
      >
        <div class="modal-head">
          <div>
            <h3 id="acervo-modal-title" class="modal-title">Acervo de garrafas</h3>
            <p id="acervo-summary" class="acervo-summary">Carregando acervo...</p>
          </div>
          <button type="button" id="btn-close-acervo" class="btn btn-ghost btn-icon" aria-label="Fechar acervo de garrafas">✕</button>
        </div>
        <div class="acervo-toolbar">
          <input
            type="search"
            id="acervo-search"
            class="text-input acervo-search-input"
            placeholder="Buscar vinho..."
            aria-label="Buscar vinho no acervo"
          >
          <div class="mode-switch acervo-filter-switch" role="group" aria-label="Filtrar vinhos">
            <button type="button" id="btn-acervo-filter-all" class="mode-option is-active" data-acervo-filter="all" aria-pressed="true">Todos</button>
            <button type="button" id="btn-acervo-filter-missing" class="mode-option" data-acervo-filter="missing" aria-pressed="false">Sem foto</button>
          </div>
        </div>
        <div id="acervo-body" class="acervo-body"></div>
      </div>
    </div>

    <div id="toast-region" class="toast-region" aria-live="polite" aria-atomic="true"></div>
  </div>

  <script id="fabrica-boot" type="application/json">${safeJson}</script>
</body>
</html>`
}

module.exports = {
  renderShell,
}
