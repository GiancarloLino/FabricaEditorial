# SKILL — Pauta & Estratégia (`01-pauta`)

## Comandos Úteis
```bash
# 1. Atualizar status na bancada nos marcos (15%, 40%, 75%, 100%)
node painel.cjs estacao 01-pauta trabalhando "Lendo catálogo e histórico" --dia=AAAA-MM-DD --progresso=15
node painel.cjs estacao 01-pauta trabalhando "Validando referência oficial da garrafa" --dia=AAAA-MM-DD --progresso=40
node painel.cjs estacao 01-pauta trabalhando "Fechando pauta e legendas" --dia=AAAA-MM-DD --progresso=75
node painel.cjs estacao 01-pauta ocioso "Pauta pronta para produção" --dia=AAAA-MM-DD --progresso=100

# 2. Listar catálogo vivo (Supabase vinhos + acervo/garrafas)
node painel.cjs catalogo

# 3. Se temFotoLocal === false, baixar referência oficial encontrada via search_web e conferir com read_file
node painel.cjs salvar-referencia <slug> "<https-url>" --nome="<Nome>" --fonte="<url>"

# 4. Ver fila atual para evitar colisões de horário/peça
node painel.cjs fila AAAA-MM-DD

# 5. Perguntar no estúdio (http://127.0.0.1:8097) se faltar confirmação/foto real e liberar lock ao encerrar
node painel.cjs perguntar 01-pauta "<pergunta>" --dia=AAAA-MM-DD
node painel.cjs lock liberar
```

## Critérios de Seleção Editorial ("Amigo Bom de Mesa")
- **Gancho que para o scroll (4–7 palavras, zero cara de apostila)**:
  - Bom: *"Vai fazer carne hoje? Esquece o óbvio."* / *"3 tintos que valem cada centavo"* / *"Se você curte Malbec, prova esse aqui"*
  - Ruim: *"Conheça o terroir elegante de altitude de Mendoza"* / *"Branco seco — sem açúcar residual"*
- **Cenas com vida real (pedir para `02-fotografia-carrossel`)**:
  - Alternar entre comida apetitosa real (churrasco/bife fatiado, pizza, massa, tábuas de queijo, frutos do mar), ação natural (mão servindo na taça, brinde), gotas geladas e mesa com amigos — nunca repetir garrafa parada em mesa vazia todo dia.
- **Regras comerciais obrigatórias**:
  - **Feed e Carrossel:** **ZERO preço**.
  - **Story de oferta (`story_oferta`):** usar exatamente `preco_unidade_brl` (*De*) e `preco_story_10off_brl` (*Por*) do `catalogo` (10% OFF automático) + mecânica ***"Curta ou responda este Story e garanta os 10% OFF"***.
  - **Zero quantidade de estoque:** nunca escrever *"últimas X garrafas"* ou número de unidades.
- **Variedade de texto e CTA**:
  - Legenda curta, direta e humana: quando abrir, com que comida casa, por que você escolheria essa garrafa hoje. Nada de repetir *"seco — sem açúcar residual"*, % de uva ou temperatura em °C como carimbo automático.
  - Alternar CTAs (*"Marca quem vai dividir a garrafa"*, *"Salva pro fim de semana"*, *"Manda no Direct qual é o prato de hoje"*, *"Chama no link da bio"*).
- **Alcance nacional (padrão Brasil)**:
  - Pôr padrão universal no Brasil (*"para a sua mesa"*, *"enviamos para todo o Brasil"*); citar Campo Grande/entrega local apenas pontualmente (`1–2x` por semana).
- **Estrutura do Carrossel (`4:5`)**:
  - Slide 1 (`capa_impacto` ou `capa_editorial`): gancho forte (4–7 palavras) sobre foto viva, sem poluição visual.
  - Slides intermediários (`2..N-1`): alternar `slide_lista` (curadoria/comparação por ocasião), `slide_comparativo` e `slide_dica` escaneável (máx. 18–25 palavras por slide).
  - Último slide (`slide_cta`): fechamento direto + chamada para conversa/salvamento/Direct + `18+ · Beba com moderação`.
- **Stories (`1080x1920`)**:
  - Para ofertas, pautar layout `story_oferta` com 10% OFF (`preco_unidade_brl` → `preco_story_10off_brl`) e CTA *"Curta ou responda este Story e garanta os 10% OFF"*. Para conversa sem oferta, usar `story_conversa` / `story_contemplativo`. Nunca prometer sticker clicável nem pôr instruções manuais em `<ID>-legenda.txt`.

## Checklist de Passagem para `02-fotografia-carrossel`
- [ ] Dia-alvo definido automaticamente sem perguntas triviais de data?
- [ ] Dia da semana segue a nova grade "Amigo bom de mesa"?
- [ ] Preço omitido no Feed/Carrossel e calculado com **10% OFF exato + regra "curta ou responda"** no Story de oferta?
- [ ] Zero menção a quantidades de estoque em qualquer texto?
- [ ] Zero clichês robóticos (*"seco — sem açúcar residual"*, ficha técnica engessada)?
- [ ] Vinho conferido em `node painel.cjs catalogo` (`temFotoLocal` verificado; se faltava, baixado via `salvar-referencia` e conferido com `read_file`)?
- [ ] Cena viva (comida/ação/mesa real) variada em relação aos últimos 7 dias?
