const fs = require('node:fs')
const path = require('node:path')

function parseFlags(args) {
  const flags = {}
  const positional = []
  for (const a of args) {
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > 2) flags[a.slice(2, eq)] = a.slice(eq + 1)
      else flags[a.slice(2)] = true
    } else {
      positional.push(a)
    }
  }
  return { flags, positional }
}

const help = `node painel.cjs servir [porta=8097]
node painel.cjs fila [AAAA-MM-DD]
node painel.cjs catalogo [AAAA-MM-DD]
node painel.cjs estacao <id> <status> "<tarefa>" [--dia=AAAA-MM-DD] [--peca=A] [--progresso=50]
node painel.cjs perguntar <id> "<pergunta>" [--dia=AAAA-MM-DD] [--peca=A]
node painel.cjs lock status|adquirir|liberar [AAAA-MM-DD]
node painel.cjs limpar-chats [--manter=CONVERSA_ID]
node painel.cjs salvar-referencia <slug> <https-url> [--nome="..."] [--fonte="..."]
node painel.cjs compor <manifesto.json>
node painel.cjs compor-reel <manifesto.json>
node painel.cjs video-status
node painel.cjs qa DIA ID VERSAO aprovado|reprovado "<resumo>"
node painel.cjs decidir DIA ID VERSAO aprovado|ajuste|descartado [motivo]
node painel.cjs reservar DIA ID VERSAO [agendar|agora]
node painel.cjs agendada DIA ID VERSAO "referência no Planejador/Meta"
node painel.cjs incerto DIA ID VERSAO "motivo"
node painel.cjs confirmar DIA ID VERSAO ID_META_OU_PERMALINK
node painel.cjs publicar DIA ID VERSAO [--dry-run]
node painel.cjs testar-meta
node painel.cjs pendencias`

function createCliRunner(deps) {
  const {
    DECISIONS,
    acquireProductionLock,
    addDaysIso,
    addAgentQuestion,
    archiveOldAutomationChats,
    baixarReferenciaUrl,
    cancelarNaNuvem,
    captureEnvConversationId,
    changeState,
    cloudSchedulingEnabled,
    completeWeeklyDay,
    consultarCatalogo,
    db,
    days,
    enviosDir,
    getConfig,
    getItem,
    getProductionLock,
    getVideoCapability,
    insist,
    listItems,
    loadEnv,
    localDateTime,
    lotsDir,
    publicarNoInstagram,
    recordQa,
    registrarAgendamentoNuvemLocal,
    releaseProductionLock,
    renderBatch,
    renderReelFromManifest,
    resolveNextTargetDay,
    root,
    serve,
    testarConexoes,
    updateStationActivity,
  } = deps

  return async function runCli(argv = process.argv.slice(2)) {
    const { flags, positional } = parseFlags(argv)
    const [command = 'servir', a1, a2, a3, a4, a5] = positional

    if (command === 'servir') {
      await serve(Number(a1 || 8097))
      return
    }
    if (command === 'pendencias') {
      const [hoje, agora] = localDateTime()
      const amanha = addDaysIso(hoje, 1)
      const pendentes = db
        .prepare("SELECT dia,id,versao,estado FROM fila WHERE estado IN ('aprovado','ajuste','agendada','incerto','reservado','publicado')")
        .all()
      for (const row of pendentes) {
        const item = days(lotsDir).includes(row.dia) && getItem(db, lotsDir, row.dia, row.id)
        if (!item || row.versao !== item.versao || item.estado !== row.estado) continue
        if (row.estado === 'publicado' && item.permalink) continue
        if (row.estado === 'agendada' && row.dia + ' ' + item.hora > hoje + ' ' + agora) continue
        console.log(row.dia, row.id, row.estado)
      }
      if (agora >= '20:00' && (!days(lotsDir).includes(amanha) || listItems(db, lotsDir, amanha).length < 2)) {
        console.log('produzir', amanha)
      }
      return
    }
    if (command === 'ajuda') {
      console.log(help)
      return
    }
    if (command === 'fila') {
      console.log(JSON.stringify(listItems(db, lotsDir, a1), null, 2))
      return
    }
    if (command === 'catalogo') {
      const cat = await consultarCatalogo(root, db, a1 || null)
      console.log(JSON.stringify(cat, null, 2))
      return
    }
    if (command === 'testar-meta') {
      loadEnv(root, { override: true })
      const res = await testarConexoes()
      console.log(JSON.stringify(res, null, 2))
      return
    }
    if (command === 'video-status') {
      const cfg = getConfig(db)
      const cap = getVideoCapability()
      console.log(JSON.stringify({ video_fase2: cfg.video_fase2 === 'true', ...cap }, null, 2))
      return
    }
    if (command === 'estacao') {
      captureEnvConversationId()
      const state = updateStationActivity(db, a1, {
        status: a2,
        tarefa: a3 || '',
        diaAtual: flags.dia || null,
        pecaAtual: flags.peca || null,
        progresso: flags.progresso !== undefined ? Number(flags.progresso) : 0,
      })
      console.log(JSON.stringify(state))
      return
    }
    if (command === 'perguntar') {
      const convId = captureEnvConversationId()
      const created = addAgentQuestion(db, a1, {
        mensagem: a2,
        dia: flags.dia || null,
        pecaId: flags.peca || null,
        conversationId: convId || null,
      })
      console.log(JSON.stringify(created))
      return
    }
    if (command === 'lock') {
      if (a1 === 'adquirir') {
        const target = a2 || resolveNextTargetDay()
        console.log(JSON.stringify(acquireProductionLock(db, { dia: target, origem: flags.origem || 'cli', ttlSec: 900 })))
      } else if (a1 === 'liberar') {
        const activeLock = getProductionLock(db)
        const released = releaseProductionLock(db)
        if (activeLock?.dia) {
          completeWeeklyDay(db, activeLock.dia, 'concluido')
        }
        let chatsLimpos = null
        if (process.env.FABRICA_DISABLE_DISPATCH !== '1') {
          try {
            chatsLimpos = await archiveOldAutomationChats()
          } catch (err) {
            chatsLimpos = { ok: false, error: err.message }
          }
        }
        console.log(JSON.stringify({ ...released, chatsLimpos }))
      } else {
        console.log(JSON.stringify({ active: getProductionLock(db) }))
      }
      return
    }
    if (command === 'limpar-chats') {
      const out = await archiveOldAutomationChats({
        projectId: flags.project || undefined,
        keepConversationId: flags.manter || undefined,
      })
      console.log(JSON.stringify(out, null, 2))
      return
    }
    if (command === 'salvar-referencia') {
      const out = await baixarReferenciaUrl(root, {
        slug: a1,
        url: a2,
        nome: flags.nome || a1,
        fonte: flags.fonte || a2,
      })
      console.log(JSON.stringify(out, null, 2))
      return
    }
    if (command === 'compor') {
      insist(a1 && fs.existsSync(a1), 'Informe o caminho do manifesto JSON para o compositor.')
      const specs = JSON.parse(fs.readFileSync(a1, 'utf8').replace(/^\uFEFF/, ''))
      const out = renderBatch(Array.isArray(specs) ? specs : specs.slides || [])
      console.log(JSON.stringify(out, null, 2))
      return
    }
    if (command === 'compor-reel') {
      insist(a1 && fs.existsSync(a1), 'Informe o caminho do manifesto JSON para o compositor de Reels.')
      const spec = JSON.parse(fs.readFileSync(a1, 'utf8').replace(/^\uFEFF/, ''))
      const out = renderReelFromManifest(spec)
      console.log(JSON.stringify(out, null, 2))
      return
    }
    if (command === 'qa') {
      const res = recordQa(db, lotsDir, a1, a2, a3, a4, a5 || '')
      console.log(JSON.stringify(res))
      return
    }
    if (command === 'decidir') {
      insist(DECISIONS.has(a4), 'Decisão inválida.')
      console.log(JSON.stringify(changeState(db, lotsDir, enviosDir, a4, a1, a2, a3, a5 || '')))
      return
    }
    if (['reservar', 'agendada', 'incerto', 'confirmar'].includes(command)) {
      console.log(JSON.stringify(changeState(db, lotsDir, enviosDir, command, a1, a2, a3, a4 || '')))
      return
    }
    if (command === 'publicar') {
      const dryRun = Boolean(flags['dry-run'])
      const item = getItem(db, lotsDir, a1, a2)
      insist(item && item.versao === a3, 'Peça ou versão inválida para publicar.')
      if (!dryRun && cloudSchedulingEnabled()) {
        await cancelarNaNuvem(a1, a2, 'Substituído por publicação imediata via CLI')
        registrarAgendamentoNuvemLocal(db, item, null)
      }
      const reserva = dryRun
        ? {
            ...item,
            midias: item.slides.map((s) => path.join(lotsDir, a1, s.nome)),
            midia: path.join(lotsDir, a1, item.arquivo),
          }
        : item.estado === 'reservado'
        ? {
            ...item,
            midias: item.slides.map((s) => path.join(enviosDir, item.versao, s.nome)),
            midia: path.join(enviosDir, item.versao, item.arquivo),
          }
        : changeState(db, lotsDir, enviosDir, 'reservar', a1, a2, a3, 'agora')
      const out = await publicarNoInstagram(reserva, { dryRun })
      if (!dryRun) {
        changeState(db, lotsDir, enviosDir, 'confirmar', a1, a2, a3, out.permalink || out.publicacaoId)
      }
      console.log(JSON.stringify(out, null, 2))
      return
    }

    throw new Error(help)
  }
}

module.exports = {
  createCliRunner,
  help,
  parseFlags,
}
