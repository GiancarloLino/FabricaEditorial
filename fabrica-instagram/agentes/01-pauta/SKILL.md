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
- **Gancho que para o scroll (4–8 palavras, open loop sem cara de apostila)**:
  - Bom: *"Você joga metade desse vinho fora sem saber"* / *"Churrasco no fim de semana? Esquece o tinto travado"* / *"O rótulo que eu abro quando não posso errar"*
  - Ruim: *"Conheça o terroir elegante de altitude de Mendoza"* / *"Branco seco — sem açúcar residual"* / *"Taninos sedosos com notas de ameixa e amora"*
- **Cenas com vida real (pedir para `02-fotografia-carrossel`)**:
  - Alternar entre comida apetitosa real (churrasco/bife fatiado, pizza, massa, tábuas de queijo, frutos do mar), ação natural (mão servindo na taça, brinde), gotas geladas e mesa com amigos — nunca repetir garrafa parada em mesa vazia todo dia.
- **Regras comerciais obrigatórias**:
  - **Feed e Carrossel:** **ZERO preço**.
  - **Story de oferta (`story_oferta`):** usar exatamente `preco_unidade_brl` (*De*) e `preco_story_10off_brl` (*Por*) do `catalogo` (10% OFF automático) + mecânica ***"Curta ou responda este Story e garanta os 10% OFF"***.
  - **Zero quantidade de estoque:** nunca escrever *"últimas X garrafas"* ou número de unidades.
- **Variedade de texto, atemporalidade e escrita natural**:
  - **Legenda atemporal e com logística real:** nunca prender Feed ou Carrossel ao dia da semana ou urgência da mesma noite (*"resolve a quarta-feira"*, *"pra hoje à noite"*, *"o que levar hoje"*) em posts no fim do dia; use linguagem atemporal ou de antecipação (*"pra ter em casa"*, *"pro próximo churrasco"*, *"já garante pro fim de semana"*).
  - Legenda curta, direta e humana: quando abrir, com que comida casa, por que vale ter essa garrafa em casa. **Banidos**: *"clima brasileiro"*, *"calor brasileiro"*, *"Dica prática:"*, fórmula antitética *"Tem vinho que X — e tem vinho que Y"*, travessão `—` artificial, adjetivos de catálogo (*"fruta escura madura, textura aveludada"*), listão de 4 comidas seguidas (prefira 1–2 pratos concretos), *"seco — sem açúcar residual"*, *"taninos macios/sedosos"*, *"acidez equilibrada/limpa"*, *"notas de ameixa/amora"*, *"final longo/persistente"*, *"terroir elegante"*, % de uva ou temperatura em °C como carimbo automático.
  - Alternar CTAs com gatilho de 1 palavra/ação (*"Comente QUERO que eu te mando o par"*, *"Salva pro churrasco"*, *"Manda no Direct qual prato vem por aí"*).
  - **Legenda termina limpa no CTA:** **não** colocar `18+ · Beba com moderação.` no final do arquivo `LETRA-legenda.txt` (o `18+` discreto fica apenas no rodapé visual da arte).
- **Alcance nacional (padrão Brasil)**:
  - Pôr padrão universal no Brasil (*"para a sua mesa"*, *"enviamos para todo o Brasil"*), sem mencionar *"clima/calor brasileiro"*; citar Campo Grande/entrega local apenas pontualmente (`1–2x` por semana).
- **Estrutura do Carrossel (`4:5`, 5 slides — Dopamina + Plot Twist)**:
  - **Slide 1 (`capa_impacto`)**: gancho open-loop de 4–8 palavras sobre foto viva, sem poluição, com `proximoGancho` (curiosidade para virar o slide).
  - **Slide 2 (`slide_mito_verdade` ou `slide_cena_impacto`)**: erro comum / mito que sabota a taça ou a escolha (`<= 25` palavras) + `proximoGancho`.
  - **Slide 3 (`slide_cena_impacto` ou `slide_lista`)**: desejo e apetite na prática (mão servindo/comida + frase curta `<= 25` palavras) + `proximoGancho`.
  - **Slide 4 (`slide_revelacao`)**: **Plot Twist** com a virada ou garrafa protagonista (`selo` + `destaque`) + `proximoGancho`.
  - **Slide 5 (`slide_cta`)**: pergunta polarizante / CTA único via `ctaDestaque`, **sem** *"Deslize →"*.
  - Garantir **mínimo 3 slides de foto cheia** (proibido enfileirar 3 slides bege de texto seguidos) e **máximo 25 palavras por slide**.
- **Stories (`1080x1920`)**:
  - Para ofertas, pautar layout `story_oferta` com 10% OFF (`preco_unidade_brl` → `preco_story_10off_brl`) e CTA *"Curta ou responda este Story e garanta os 10% OFF"*. Para conversa sem oferta, usar `story_conversa` / `story_contemplativo`. Nunca prometer sticker clicável nem pôr instruções manuais ou `18+ · Beba com moderação.` ao final em `<ID>-legenda.txt`.

## Checklist de Passagem para `02-fotografia-carrossel`
- [ ] Dia-alvo definido automaticamente sem perguntas triviais de data?
- [ ] Dia da semana segue a nova grade "Amigo bom de mesa"?
- [ ] Carrossel tem arco de 5 slides (open loop → erro/desejo → Plot Twist → CTA), `<= 25 palavras/slide`, `proximoGancho` entre slides 1–4 e `>= 3 fotos cheias`?
- [ ] Legenda é natural e atemporal (zero *"clima/calor brasileiro"*, zero *"pra hoje / quarta-feira"*, zero *"Dica prática:"*, zero *"Tem vinho que X — e tem Y"*, e **sem `18+ · Beba com moderação.` ao final**)?
- [ ] Preço omitido no Feed/Carrossel e calculado com **10% OFF exato + regra "curta ou responda"** no Story de oferta?
- [ ] Zero menção a quantidades de estoque em qualquer texto?
- [ ] Zero clichês robóticos (*"seco — sem açúcar residual"*, *"taninos macios"*, *"notas de ameixa e amora"*, *"final longo"*)?
- [ ] Vinho conferido em `node painel.cjs catalogo` (`temFotoLocal` verificado; se faltava, baixado via `salvar-referencia` e conferido com `read_file`)?
- [ ] Cena viva (comida/ação/mesa real) variada em relação aos últimos 7 dias?
