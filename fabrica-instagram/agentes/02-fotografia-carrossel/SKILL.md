# SKILL — Fotografia & Carrossel (`02-fotografia-carrossel`)

## Comandos do Compositor e Painel
```bash
# Compor peças JPEG a partir de um manifesto JSON
node painel.cjs compor caminho/para/manifest.json

# Reportar status da peça atual
node painel.cjs estacao 02-fotografia-carrossel trabalhando "Compondo slide 3/5" --dia=AAAA-MM-DD --peca=A --progresso=60
```

## Regras de Composição e Variedade
- **Não repetir o mesmo molde**: alternar entre foto cheia com rodapé tipográfico, faixa superior creme/bordô, card editorial limpo e enquadramento próximo de mesa/taça.
- **Alcance nacional na tipografia e legenda**: não inserir *"em Campo Grande"* como carimbo automático em capas, slides ou legendas; priorizar linguagem universal brasileira (*"no calor brasileiro"*, *"para a sua mesa"*, *"enviamos para todo o Brasil"*), citando Campo Grande / entrega local no mesmo dia somente quando a pauta for especificamente sobre entrega local (`1–2x` por semana).
- **Zonas seguras**:
  - Feed/Carrossel `1080x1350`: manter textos principais dentro de margem segura mínima de `64px` das bordas e evitar corte no grid quadrado central `1080x1080` na capa do Feed/Carrossel.
  - Story `1080x1920`: respeitar os primeiros `240px` do topo (avatar/nome do perfil) e os últimos `300px` da base (campo de resposta/enviar). Como a Graph API (`media_type=STORIES`) **não cria stickers interativos** (enquetes, perguntas ou links clicáveis) e **não exibe `caption`**, renderizar **100% da mensagem e do CTA** (ex.: *"Responda no Direct"* ou *"Chame no link da bio"*) dentro da zona segura da imagem — nunca escrever *"conte na enquete abaixo"* ou prometer adesivos clicáveis.
- **Legibilidade e Contraste**:
  - Texto escuro (`#302623` ou `#481724`) sobre fundos claros (`#f6f3ec`); texto claro (`#f6f3ec`) sobre fundos escuros (`#481724` ou gradiente escuro suave sobre foto).
  - Nunca colocar texto fino sobre área texturizada sem faixa/sombra discreta de leitura.
- **Nomenclatura de Arquivos no Lote (`lotes/AAAA-MM-DD/`)**:
  - Feed simples: `A-feed.jpg` + `A-legenda.txt`
  - Carrossel: `A-slide-01.jpg`, `A-slide-02.jpg`, ... + `A-legenda.txt`
  - Story: `C-story.jpg` (ou `D-story.jpg`) + `C-legenda.txt` (apenas transcrição limpa do texto da imagem + `18+ · Beba com moderação.`, nunca instruções manuais de sticker/operador)

## Tratamento de Devoluções do QA (`04-revisao-qa`)
1. Ler exatamente o motivo registrado pelo QA.
2. Corrigir somente a causa apontada (foto-base com rótulo torto, texto cortado, erro de português, contraste baixo ou falta de `18+`).
3. Recompor com `node painel.cjs compor` e reenviar para `04-revisao-qa`.
