# SKILL — Fotografia & Carrossel (`02-fotografia-carrossel`)

## Comandos do Compositor e Painel
```bash
# Reportar marcos obrigatórios (15%, 40%, 75%, 100%)
node painel.cjs estacao 02-fotografia-carrossel trabalhando "Validando referência real da garrafa" --dia=AAAA-MM-DD --peca=A --progresso=15
node painel.cjs estacao 02-fotografia-carrossel trabalhando "Gerando fotografias-base" --dia=AAAA-MM-DD --peca=A --progresso=40
node painel.cjs estacao 02-fotografia-carrossel trabalhando "Compondo peças via compositor" --dia=AAAA-MM-DD --peca=A --progresso=75
node painel.cjs estacao 02-fotografia-carrossel ocioso "Lote pronto para QA" --dia=AAAA-MM-DD --progresso=100

# Compor peças JPEG a partir de um manifesto JSON
node painel.cjs compor caminho/para/manifest.json

# Perguntar no estúdio (http://127.0.0.1:8097) se faltar referência real da garrafa e liberar lock ao encerrar
node painel.cjs perguntar 02-fotografia-carrossel "<pergunta>" --dia=AAAA-MM-DD --peca=A
node painel.cjs lock liberar
```

## Regra Inegociável: Zero Garrafa Inventada
- **Nunca** passar apenas prompt textual para gerar uma garrafa comercial com marca.
- Sempre anexar/passar `acervo/garrafas/<slug>/referencia.*` ao `image-generator` (preservando formato da garrafa, cor do vidro, cápsula, brasão, fonte e rótulo frontal idênticos, em luz natural com sombra de contato real).
- Sem referência local verificada: compor cena limpa de taça/mesa **sem garrafa inventada** ou acionar `node painel.cjs perguntar 02-fotografia-carrossel "..." --dia=AAAA-MM-DD --peca=A`.

## Regras de Composição e Variedade
- **Cenas com vida e zero marca d'água `"VIVINO"`**: alternar entre comida apetitosa real (churrasco, pizza, massas, tábuas de queijo, frutos do mar), mão servindo na taça, brinde e close com garrafa suando gelada. **Sempre** pedir ao `image-generator` para omitir qualquer logotipo `"VIVINO"` do vidro da garrafa de referência.
- **Não repetir o mesmo molde e garantir ritmo de foto cheia**: em carrosséis de 5 slides, garantir **pelo menos 3 slides de foto cheia** (`capa_impacto`, `slide_cena_impacto`, `slide_revelacao`, `slide_cta`) — **nunca** empilhar 3 slides claros de papel em sequência. Alternar com `slide_mito_verdade`, `slide_lista`, `slide_comparativo`, `slide_dica`, `story_oferta`, `story_conversa` e `story_contemplativo`.
- **Pontes de curiosidade (`proximoGancho`) e CTA final (`ctaDestaque`)**: preencher `proximoGancho` nos slides `1..N-1` em vez de repetir apenas *"Deslize →"*, manter **máximo ~25 palavras por slide** e usar `ctaDestaque` no `slide_cta` final (o compositor já suprime automaticamente `"Deslize →"` quando `slideNum === totalSlides`).
- **Regras comerciais no layout**:
  - **Feed / Carrossel**: **proibido** exibir preço ou quantidade de estoque.
  - **Story de oferta (`story_oferta`)**: passar `selo`, `titulo`, `texto`, `precoDe` (`preco_unidade_brl`), `precoPor` (`preco_story_10off_brl`) e `cta` (`"Curta ou responda este Story e garanta os 10% OFF"`). Nunca citar quantidade em estoque.
- **Alcance nacional na tipografia e legenda**: priorizar linguagem universal brasileira (*"para a sua mesa"*, *"enviamos para todo o Brasil"*), citando Campo Grande / entrega local apenas quando pautado pontualmente (`1–2x` por semana).
- **Zonas seguras**:
  - Feed/Carrossel `1080x1350`: manter textos principais dentro de margem segura mínima de `64px` das bordas e evitar corte no grid quadrado central `1080x1080` na capa do Feed/Carrossel.
  - Story `1080x1920`: respeitar os primeiros `240px` do topo (avatar/nome do perfil) e os últimos `300px` da base (campo de resposta/enviar). Como a Graph API (`media_type=STORIES`) **não cria stickers interativos** (enquetes, perguntas ou links clicáveis) e **não exibe `caption`**, renderizar **100% da mensagem e do CTA** (ex.: *"Responda no Direct"* ou *"Chame no link da bio"*) dentro da zona segura da imagem — nunca escrever *"conte na enquete abaixo"* ou prometer adesivos clicáveis.
- **Legibilidade e Contraste**:
  - Texto escuro (`#302623` ou `#481724`) sobre fundos claros (`#f6f3ec`); texto claro (`#f6f3ec`) sobre fundos escuros (`#481724` ou gradiente escuro suave sobre foto).
  - Nunca colocar texto fino sobre área texturizada sem faixa/sombra discreta de leitura.
- **Nomenclatura de Arquivos no Lote (`lotes/AAAA-MM-DD/`)**:
  - Feed simples: `A-feed.jpg` + `A-legenda.txt`
  - Carrossel: `A-slide-01.jpg`, `A-slide-02.jpg`, ... + `A-legenda.txt`
  - Story: `C-story.jpg` (ou `D-story.jpg`) + `C-legenda.txt` (apenas transcrição limpa do texto da imagem, sem `18+ · Beba com moderação.` ao final e nunca instruções manuais de sticker/operador)

## Tratamento de Devoluções do QA (`04-revisao-qa`)
1. Ler exatamente o motivo registrado pelo QA.
2. Corrigir somente a causa apontada (foto-base com rótulo torto, texto cortado, erro de português, contraste baixo ou falta de `18+`).
3. Recompor com `node painel.cjs compor` e reenviar para `04-revisao-qa`.
