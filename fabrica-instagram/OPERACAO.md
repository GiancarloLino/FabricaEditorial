# Fábrica Editorial do Instagram — Vinhedo Virtual (`@vinhedovirtual`)

Operação editorial automatizada rodando localmente no **Antigravity** (Node 24 + SQLite + Supabase + Instagram Graph API), com fuso oficial **`America/Campo_Grande`**.

- **Fase 1 (ativa):** Produção e publicação automática de **Feed (`4:5`)**, **Carrossel (`4:5`)** e **Story (`9:16`)**.
- **Fase 2 (standby):** Produção de **Reels (`12–20s`)** pela estação `03-video` quando liberada pelo proprietário.
- **Modos de operação (`config_fabrica`):** `homologacao` (exige aprovação explícita no painel/chat antes de publicar) e `autopilot` (publicação autônoma após aprovação do portão `04-revisao-qa`, respeitando `pausada = false`).

---

## Regra Editorial da Marca

Cada peça deve responder sozinha a uma dúvida prática de quem compra, serve ou guarda vinho no dia a dia (*"depois de ver isso, eu sei como..."*).

- **Tom:** acolhedor, direto, sem jargão esnobe (termos como "seco" devem explicar o impacto prático na escolha).
- **Alcance nacional:** embora o relógio operacional siga `America/Campo_Grande` e a loja tenha base em Campo Grande/MS, a `@vinhedovirtual` vende e envia para amantes de vinho em **todo o Brasil**. Por padrão, títulos, slides e legendas devem ter apelo brasileiro universal (*"no calor brasileiro"*, *"para a sua mesa"*, *"enviamos para todo o Brasil"*), sem forçar *"em Campo Grande"* em toda peça; citar Campo Grande ou entrega local no mesmo dia apenas pontualmente (`1–2x` por semana, quando o foco da peça for logística local), nunca como carimbo obrigatório.
- **Estética:** luz natural de janela e ambiente doméstico (zero visual artificial/glossy); garrafa recriada naturalmente na cena preservando rótulo frontal, cápsula e proporções reais (nunca recorte estilo adesivo).
- **Veracidade e compliance:** nunca inventar preços, estoque, safras, promoções ou depoimentos. Incluir `18+ · Beba com moderação` de forma discreta em toda peça.
- **Stories 100% automatizados (`media_type=STORIES`):** a Instagram Graph API publica Stories automaticamente em segundo plano, porém **não cria stickers/figurinhas interativas** (enquetes, caixas de perguntas ou links clicáveis) e **não exibe texto de `caption`**. Por isso, **100% da mensagem e do CTA** (ex.: *"Responda no Direct"* ou *"Chame no link da bio"*) deve estar **visualmente na imagem** (dentro da área segura); **nunca** prometa enquete/adesivo clicável na arte e **nunca** coloque instruções manuais (ex.: *"Use o adesivo nativo de enquete..."*) em `LETRA-legenda.txt`.

### Grade Semanal de Variedade
Nunca repetir a mesma fórmula em dias seguidos:

- **Seg:** Carrossel educativo (`5–6` slides `4:5`) + `1–2` Stories — *Salvamentos + Envios*
- **Ter:** Feed destaque de vinho (`4:5`) + `1` Story — *Desejo + Identidade*
- **Qua:** Carrossel harmonização/ocasião (`5` slides `4:5`) + `1` Story CTA WhatsApp — *Envios no Direct + Conversão*
- **Qui:** Feed mito vs verdade / dica rápida (`4:5`) + `1` Story relacionamento — *Curtidas + Retenção*
- **Sex:** Carrossel "Escolha do fim de semana" (`4–5` slides `4:5`) + `2` Stories — *Venda fim de semana*
- **Sáb:** Feed acolhedor pronto para entrega (`4:5`) + `1` Story lembrete — *Conversão imediata*
- **Dom:** Sem Feed obrigatório; `1–2` Stories leves — *Aquecimento sem spam*

---

## Estações e Agentes (`agentes/`)

Cada estação possui `PROMPT.md`, `SKILL.md` e `APRENDIZADOS.md` em `fabrica-instagram/agentes/<estacao>/`:

1. **`01-pauta` — Pauta & Estratégia:** Consulta `node painel.cjs catalogo` (tabela `vinhos` do Supabase + `acervo/garrafas/`), revisa os últimos 7 dias em `HISTORICO_EDITORIAL_VINHEDO_VIRTUAL.md` / `historico_editorial`, aplica a grade semanal, valida ficha técnica e visual oficial no Google/produtor e entrega o briefing completo.
2. **`02-fotografia-carrossel` — Fotografia & Carrossel:** Parte dos cenários em `acervo/cenarios/` e referências em `acervo/garrafas/`. Gera foto-base limpa (sem texto) via `image-generator` e renderiza os JPEGs finais via `node painel.cjs compor <manifest.json>` (`lib/compositor.cjs`) com a paleta oficial (`#481724`, `#f6f3ec`, `#b98b42`).
3. **`03-video` — Vídeo (`standby` · Fase 2):** Mantida em `standby` durante a Fase 1; será ativada na Fase 2 para Reels verticais `1080x1920` de `12–20s`.
4. **`04-revisao-qa` — Revisão & QA Autônomo:** Portão obrigatório de qualidade. Abre visualmente **todos** os JPEGs/slides gerados, valida fidelidade do rótulo, ortografia pt-BR, contraste, áreas seguras, precisão da legenda, `18+` e zero invenção. Registra o parecer via `node painel.cjs qa`. Em caso de reprovação, devolve à estação responsável (máximo 2 rodadas; nunca libera peça defeituosa).
5. **`05-publicacao` — Publicação & Conferência:** Executa publicação em segundo plano via `node painel.cjs publicar` (`lib/publicador.cjs` → Supabase Storage temporário + Instagram Graph API oficial), respeitando `homologacao` vs `autopilot` e janela de Campo Grande, grava `media_id` e `permalink` reais, limpa o Storage temporário e atualiza `historico_editorial`.

---

## Telemetria em Tempo Real

Toda estação **deve** reportar seu estado ao painel durante a execução:

```bash
node painel.cjs estacao <estacao_id> <status> "<tarefa>" [--dia=AAAA-MM-DD] [--peca=LETRA] [--progresso=0..100]
```

- **Estações válidas:** `01-pauta`, `02-fotografia-carrossel`, `03-video`, `04-revisao-qa`, `05-publicacao`
- **Status válidos:** `ocioso`, `trabalhando`, `revisando`, `publicando`, `aguardando`, `standby`, `erro`

---

## Estrutura dos Lotes (`lotes/AAAA-MM-DD/`)

Cada dia contém `lote.json`, legendas `LETRA-legenda.txt` e os arquivos de mídia conforme o `formato` declarado em `lote.json`:

- **Feed (`1080×1350`, JPEG):** `A-feed.jpg` + `A-legenda.txt`
- **Carrossel (`1080×1350` por slide, JPEG):** `A-slide-01.jpg`, `A-slide-02.jpg`, ... (`A-slide-NN.jpg`) + `A-legenda.txt`
- **Story (`1080×1920`, JPEG):** `C-story.jpg` (ou outra letra disponível) + `C-legenda.txt` (contendo **apenas** a transcrição limpa do texto exibido na imagem + `18+ · Beba com moderação.` para indexação/acessibilidade/pré-aprovação; nunca publicada como `caption` pela Graph API e nunca com instruções manuais de sticker).
- **Reel (`1080×1920`, MP4 — Fase 2):** `B-reel.mp4` + `B-legenda.txt`

Regras do lote:
- Prepare os arquivos em pasta temporária e mova para `lotes/AAAA-MM-DD/` somente após a composição e validação.
- Ao descartar uma peça, mantenha seu registro no painel e use outra letra disponível (`D`, `E`...) para nova proposta.
- Qualquer alteração em mídia ou legenda gera nova `versao` (hash SHA-256) e exige novo QA (`04-revisao-qa`) e, em modo `homologacao`, nova aprovação.
- Nunca substitua uma peça já reservada, agendada ou publicada sem reconciliar o estado na Meta.

---

## Comandos do `painel.cjs`

```bash
# Servidor local (porta padrão 8097)
node painel.cjs servir [porta=8097]

# Catálogo vivo (Supabase vinhos + acervo/garrafas/) e fila editorial
node painel.cjs catalogo
node painel.cjs fila [AAAA-MM-DD]
node painel.cjs pendencias

# Telemetria das estações
node painel.cjs estacao <estacao_id> <status> "<tarefa>" [--dia=AAAA-MM-DD] [--peca=LETRA] [--progresso=0..100]

# Composição de imagens (Feed, Carrossel e Story) via lib/compositor.cjs
node painel.cjs compor <manifest.json>

# Portão de QA autônomo
node painel.cjs qa DIA ID VERSAO aprovado|reprovado "<resumo>"

# Decisão do proprietário (modo homologação / ajustes)
node painel.cjs decidir DIA ID VERSAO aprovado|ajuste|descartado ["motivo"]

# Publicação oficial em segundo plano via lib/publicador.cjs (Graph API)
node painel.cjs publicar DIA ID VERSAO [--dry-run]

# Fluxo legado / reconciliação explícita de reserva e comprovantes
node painel.cjs reservar DIA ID VERSAO [agendar]
node painel.cjs agendada DIA ID VERSAO "referência"
node painel.cjs confirmar DIA ID VERSAO ID_META_OU_PERMALINK
node painel.cjs incerto DIA ID VERSAO "última evidência e motivo da dúvida"
```
