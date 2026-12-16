# Fábrica Editorial do Instagram — Vinhedo Virtual (`@vinhedovirtual`)

Operação editorial automatizada rodando localmente no **Antigravity** (Node 24 + SQLite + Supabase + Instagram Graph API), com fuso oficial **`America/Campo_Grande`**.

- **Fase 1 (ativa):** Produção e publicação automática de **Feed (`4:5`)**, **Carrossel (`4:5`)** e **Story (`9:16`)**.
- **Fase 2 (standby configurável):** Produção e publicação de **Reels MP4 (`12–20s`, `1080×1920`)** pela estação `03-video` (`config_fabrica.video_fase2 = 'true'`, com FFmpeg local e suporte na Edge Function/Meta Graph API).
- **Modos de operação (`config_fabrica`):** `homologacao` (exige aprovação explícita no painel/chat antes de publicar) e `autopilot` (publicação autônoma após aprovação do portão `04-revisao-qa`, respeitando `pausada = false`).
- **Produção em Lote Semanal:** fila persistida no SQLite (`fila_producao_semanal`) acionada pelo painel (**Produzir 3 dias** / **Produzir 7 dias**) que dispara os próximos dias faltantes em sequência segura, um por vez.
- **Métricas Reais & Retroalimentação:** a Edge Function `fabrica-coletar-metricas` coleta desempenho real do `@vinhedovirtual` às `09:00` e `19:00` CG (`public.fabrica_metricas_publicacoes`), exibindo o painel **Desempenho @vinhedovirtual** e injetando `desempenhoRecente` no `node painel.cjs catalogo` para a `01-pauta`.
- **Diagnóstico & Alertas de Nuvem:** `node painel.cjs testar-meta` e o painel verificam permissões do token Meta (`instagram_content_publish`, `instagram_manage_insights`), seguidores e `public.fabrica_alertas` (com webhook opcional via `FABRICA_ALERT_WEBHOOK_URL`).

---

## Regra Editorial da Marca ("Amigo Bom de Mesa")

O perfil `@vinhedovirtual` precisa **prender atenção, dar vontade real de abrir uma garrafa e gerar conexão humana** — nunca parecer apostila técnica de sommelier nem vitrine fria de IA.

- **Voz:** amigo bom de mesa, direto, leve, com opinião clara (*quando abrir, com o quê comer e por que vale*). Gancho curto de 4–8 palavras na capa (open loop sem entregar a resposta antes da hora).
- **Carrossel de Alta Retenção (5 slides — Curiosidade + Plot Twist):** estrutura padrão `capa_impacto` (gancho open-loop) → `slide_mito_verdade` / `slide_cena_impacto` (quebra de hábito/erro) → `slide_cena_impacto` / `slide_lista` (desejo e cena viva) → `slide_revelacao` (Plot Twist com garrafa protagonista) → `slide_cta` (`ctaDestaque` em pílula dourada), sempre com `proximoGancho` entre os slides `1..4`, **máximo ~25 palavras/slide**, **mínimo 3 slides de foto cheia** (proibido 3 slides claros seguidos) e **sem `"Deslize →"` no último slide**.
- **Clichês banidos:** **proibido** usar *"seco — sem açúcar residual"*, *"taninos macios/sedosos"*, *"acidez equilibrada/limpa"*, *"notas de ameixa e amora"*, *"final longo e persistente"*, *"terroir elegante"*, frases/estruturas com cara de IA (*"clima brasileiro"*, *"calor brasileiro"*, *"Dica prática:"*, fórmula antitética *"Tem vinho que X — e tem vinho que Y"*, travessão `—` artificial na legenda, adjetivos de catálogo como *"fruta escura madura, textura aveludada"* e listão de 4 comidas seguidas — preferir 1 ou 2 pratos concretos), encher toda legenda com ficha técnica obrigatória (altitude, % de uvas, meses em barrica, *"sirva entre X °C e Y °C"*) ou colar sempre o mesmo CTA no final. Use informação técnica só quando ajudar quem está escolhendo na hora.
- **Atemporalidade e logística real (Feed e Carrossel):** nunca amarrar Feed ou Carrossel ao dia da semana ou urgência da mesma noite (*"resolve a quarta-feira"*, *"pra hoje à noite"*, *"o que levar hoje"*) em posts no fim do dia, pois o cliente nem sempre consegue pedir a tempo e o post segue no feed nos dias seguintes. Escreva de forma atemporal ou de antecipação (*"pra ter em casa"*, *"pro próximo churrasco"*, *"já garante pro fim de semana"*).
- **Política de Preço & Promoção 10% OFF nos Stories (INEGOCIÁVEL):**
  - **Feed e Carrossel:** **nunca** exibir preço nem valor em reais (nem na imagem, nem na legenda).
  - **Story com valor (`story_oferta`):** sempre que citar preço de um vinho no Story, aplicar **obrigatoriamente 10% de desconto** sobre `preco_unidade` do Supabase usando exatamente `preco_unidade_brl` (*De*) e `preco_story_10off_brl` (*Por*) retornados por `node painel.cjs catalogo`, acompanhado visualmente da regra ***"Curta ou responda este Story e garanta os 10% OFF"***.
- **Zero Quantidade de Estoque (INEGOCIÁVEL):** **nunca** informar quantidade disponível de garrafas ou unidades em nenhuma arte, slide, Story ou legenda (*proibido* *"últimas 4 garrafas"*, *"apenas 6 em estoque"* etc.). O estoque serve apenas internamente para validar `estoque > 0`.
- **Alcance nacional:** embora o relógio operacional siga `America/Campo_Grande` e a loja tenha base em Campo Grande/MS, a `@vinhedovirtual` vende e envia para **todo o Brasil**. Por padrão, manter linguagem brasileira natural (*"para a sua mesa"*, *"enviamos para todo o Brasil"*) e **nunca** escrever *"clima brasileiro"* ou *"calor brasileiro"* — soe como quem já conversa normalmente no Brasil, citando Campo Grande/entrega local apenas pontualmente (`1–2x` por semana).
- **Estética viva, Zero Garrafa Inventada e Zero Marca d'Água:** priorizar cenas com vida e apetite (mão servindo na taça, carne na brasa, pizza, queijos, garrafa suando gelada, varanda) em luz natural doméstica; **nunca** gerar garrafa comercial só por texto — usar sempre `acervo/garrafas/<slug>/referencia.*`, instruindo explicitamente o `image-generator` a **não copiar marca d'água `"VIVINO"`** ou logos de sites no pé do vidro.
- **Autonomia operacional e chat único:** nunca fazer perguntas triviais de data no chat — mirar sempre o próximo dia futuro sem lote (amanhã) ou o dia explicitado no JSON da tarefa. Quando houver dúvida real ou falta de referência, registrar via `node painel.cjs perguntar ...` para exibição no personagem em `http://127.0.0.1:8097`. Ao encerrar qualquer execução, liberar o lock com `node painel.cjs lock liberar`.
- **Veracidade e compliance:** nunca inventar preços, safras, promoções fora da regra de 10% OFF nos Stories ou depoimentos. O aviso `18+ · Beba com moderação` fica **apenas no rodapé visual discreto da arte/imagem** e **NÃO** deve ser colocado no final das legendas (`LETRA-legenda.txt` termina limpa no CTA).
- **Stories 100% automatizados (`media_type=STORIES`):** a Graph API **não cria stickers interativos** (enquetes, caixas de perguntas ou links clicáveis) e **não exibe texto de `caption`**. Por isso, **100% da mensagem, preço promocional (quando houver) e CTA** (ex.: *"Curta ou responda este Story e garanta os 10% OFF"*, *"Responda no Direct"* ou *"Chame no link da bio"*) deve estar **visualmente na imagem** (dentro da área segura); **nunca** prometa adesivo clicável nem coloque instruções manuais em `LETRA-legenda.txt`.

### Grade Semanal de Variedade ("Amigo Bom de Mesa")
Nunca repetir a mesma fórmula ou composição em dias seguidos:

- **Seg:** Carrossel "Verdade sem filtro / Erro comum" (`4–5` slides `4:5`, **sem preço**) + Story teaser de provocação/conversa no Direct — *Parar o scroll + salvamentos e envios*
- **Ter:** Feed curadoria de amigo (*"Se você gosta de X, prova esse Y"*, `4:5`, **sem preço**) + Story oferta **10% OFF** (curta ou responda para garantir) — *Curiosidade + desejo + venda no Story*
- **Qua:** Carrossel "Comida real + Vinho real" (pizza, churrasco, massa, queijo — `4:5`, **sem preço**) + Story oferta **10% OFF** do vinho da mesa — *Desejo imediato + envios + conversão*
- **Qui:** Feed opinião direta / provocação leve de mesa (`4:5`, **sem preço**) + Story bate-papo rápido no Direct — *Comentários + alcance + retenção*
- **Sex:** Carrossel "O que ter em casa: guia de fim de semana por ocasião" (`4–5` slides `4:5`, **sem preço**) + Story oferta de sexta **10% OFF** — *Salvamentos + conversão de sexta*
- **Sáb:** Feed cena viva pronta pra abrir (comida apetitosa / mão servindo / varanda — `4:5`, **sem preço**) + Story oferta de sábado **10% OFF** — *Desejo imediato + conversão no sábado*
- **Dom:** Sem Feed obrigatório; Story leve de almoço/conversa (sem preço) + Story oferta **10% OFF** — *Conversa de domingo + pedidos sem spam*

---

## Estações e Agentes (`agentes/`)

Cada estação possui `PROMPT.md`, `SKILL.md` e `APRENDIZADOS.md` em `fabrica-instagram/agentes/<estacao>/`:

1. **`01-pauta` — Pauta & Estratégia:** Consulta `node painel.cjs catalogo` (tabela `vinhos` do Supabase + `acervo/garrafas/`), revisa os últimos 7 dias em `HISTORICO_EDITORIAL_VINHEDO_VIRTUAL.md` / `historico_editorial`, aplica a grade semanal e valida ficha técnica oficial. Quando selecionar um vinho específico e `temFotoLocal` for `false`, busca imagem oficial via `search_web` (`site:vivino.com`, site da vinícola ou importadoras confiáveis como `site:mistral.com.br`, `site:evino.com.br`, `site:grandcru.com.br`), baixa com `node painel.cjs salvar-referencia <slug> "<https-url>" --nome="<Nome>" --fonte="<url>"` e confere a imagem baixada com `read_file` antes de entregar o briefing.
2. **`02-fotografia-carrossel` — Fotografia & Carrossel:** Parte dos cenários em `acervo/cenarios/` e referências em `acervo/garrafas/<slug>/referencia.*`. **Nunca** gera garrafa de marca apenas por texto: passa o arquivo real `referencia.*` ao `image-generator` (ou monta cena limpa de taça/mesa sem garrafa inventada, ou pergunta via `node painel.cjs perguntar`). Renderiza os JPEGs finais via `node painel.cjs compor <manifest.json>` (`lib/compositor.cjs`) com a paleta oficial (`#481724`, `#f6f3ec`, `#b98b42`) e layouts modernos (`capa_impacto`, `slide_cena_impacto`, `slide_mito_verdade`, `slide_revelacao`, `slide_cta`, `proximoGancho` e `ctaDestaque`).
3. **`03-video` — Vídeo (`standby` ou Fase 2 via `video_fase2`):** Mantida em `standby` na Fase 1. Quando ativada (`video_fase2 = 'true'`), checa `node painel.cjs video-status`, gera Reels MP4 verticais `1080×1920` de `12–20s` (`B-reel.mp4`) via `node painel.cjs compor-reel <manifesto.json>` e segue regra *silent-first*.
4. **`04-revisao-qa` — Revisão & QA Autônomo:** Portão obrigatório de qualidade. Abre visualmente **todos** os JPEGs/slides gerados e, sempre que houver garrafa de marca, faz **comparação lado a lado** (`read_file` em `acervo/garrafas/<slug>/referencia.*` e na arte gerada), reprovando imediatamente qualquer divergência em formato da garrafa, cápsula, brasão ou tipografia do rótulo. Valida ortografia pt-BR, contraste, áreas seguras, precisão da legenda, `18+` e zero invenção. Registra o parecer via `node painel.cjs qa`. Em caso de reprovação, devolve à estação responsável (máximo 2 rodadas; se persistir, abre pergunta via `node painel.cjs perguntar 04-revisao-qa "..."` e nunca libera peça defeituosa).
5. **`05-publicacao` — Publicação & Conferência:** Executa publicação automática via nuvem **Supabase** (`public.fabrica_publicacoes_agendadas` + `pg_cron` a cada 2 minutos + Edge Function `fabrica-publicar-agendados`) para que toda peça aprovada suba no Instagram mesmo com o notebook desligado, além da via local via `node painel.cjs publicar` (`lib/publicador.cjs`). Possui timeout e retries seguros para falhas transitórias de rede antes de `media_publish`, bloqueio anti-duplicação durante `media_publish`, recuperação manual no painel para peças em `Conferir na Meta` (`Tentar publicar agora` / `Descartar`), limpeza automática de Storage e limpeza diária de logs de `pg_cron`/`pg_net` (> 7 dias).

---

## Telemetria em Tempo Real, Perguntas no Estúdio e Higiene de Lock

Toda estação **deve** reportar seu estado ao painel nos marcos reais da execução (`15%`, `40%`, `75%`, `100%`) para animar o painel ao vivo:

```bash
node painel.cjs estacao <estacao_id> <status> "<tarefa>" [--dia=AAAA-MM-DD] [--peca=LETRA] [--progresso=15|40|75|100]
```

- **Estações válidas:** `01-pauta`, `02-fotografia-carrossel`, `03-video`, `04-revisao-qa`, `05-publicacao`
- **Status válidos:** `ocioso`, `trabalhando`, `revisando`, `publicando`, `aguardando`, `standby`, `erro`
- **Perguntas in-studio:** quando precisar de esclarecimento real ou foto oficial da garrafa, use `node painel.cjs perguntar <estacao_id> "<pergunta>" [--dia=AAAA-MM-DD] [--peca=LETRA]` para exibir o balão diretamente no personagem do estúdio (`http://127.0.0.1:8097`).
- **Higiene de lock e chat único:** a execução da fábrica reutiliza um único chat operacional, assume automaticamente o próximo dia sem lote (amanhã) ou o dia pedido no JSON da tarefa, e **sempre** libera a trava ao concluir com `node painel.cjs lock liberar`.

---

## Estrutura dos Lotes (`lotes/AAAA-MM-DD/`)

Cada dia contém `lote.json`, legendas `LETRA-legenda.txt` e os arquivos de mídia conforme o `formato` declarado em `lote.json`:

- **Feed (`1080×1350`, JPEG):** `A-feed.jpg` + `A-legenda.txt`
- **Carrossel (`1080×1350` por slide, JPEG):** `A-slide-01.jpg`, `A-slide-02.jpg`, ... (`A-slide-NN.jpg`) + `A-legenda.txt`
- **Story (`1080×1920`, JPEG):** `C-story.jpg` (ou outra letra disponível) + `C-legenda.txt` (contendo **apenas** a transcrição limpa do texto exibido na imagem, sem acrescentar `18+ · Beba com moderação.` ao final; usada apenas para indexação/acessibilidade/pré-aprovação, nunca publicada como `caption` pela Graph API e nunca com instruções manuais de sticker).
- **Reel (`1080×1920`, MP4 — Fase 2):** `B-reel.mp4` + `B-legenda.txt`

Regras do lote:
- Prepare os arquivos em pasta temporária e mova para `lotes/AAAA-MM-DD/` somente após a composição e validação.
- Ao descartar uma peça, mantenha seu registro no painel e use outra letra disponível (`D`, `E`...) para nova proposta.
- Qualquer alteração em mídia gera nova `versao` (hash SHA-256) e exige novo QA (`04-revisao-qa`). Para ajustes rápidos de **legenda** ou **horário**, o botão **Editar / Editar horário** direto no card (`POST /api/pecas/editar`) preserva o QA visual já aprovado, recalcula a versão e atualiza o agendamento na nuvem Supabase sem reenviar imagens.
- Nunca substitua uma peça já reservada, agendada em execução (`publicando`) ou publicada sem reconciliar o estado na Meta.

---

## Comandos do `painel.cjs`

```bash
# Servidor local (porta padrão 8097)
node painel.cjs servir [porta=8097]

# Catálogo vivo (Supabase vinhos + acervo/garrafas/) e fila editorial
node painel.cjs catalogo
node painel.cjs fila [AAAA-MM-DD]
node painel.cjs pendencias

# Telemetria das estações, perguntas no estúdio e lock
node painel.cjs estacao <estacao_id> <status> "<tarefa>" [--dia=AAAA-MM-DD] [--peca=LETRA] [--progresso=0..100]
node painel.cjs perguntar <estacao_id> "<pergunta>" [--dia=AAAA-MM-DD] [--peca=LETRA]
node painel.cjs lock liberar
node painel.cjs limpar-chats [--manter=CONVERSA_ID]

# Salvar referência oficial de garrafa (Zero Garrafa Inventada)
node painel.cjs salvar-referencia <slug> "<https-url>" --nome="<Nome>" --fonte="<url>"

# Composição de imagens (Feed, Carrossel e Story) via lib/compositor.cjs e Reels (Fase 2) via lib/video.cjs
node painel.cjs compor <manifest.json>
node painel.cjs video-status
node painel.cjs compor-reel <manifest.json>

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
