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

## Critérios de Seleção Editorial
- **Regra da clareza ("depois de ver isso, eu sei como...")**:
  - Bom: *"Vinho seco é amargo? Não — seco só quer dizer sem açúcar residual."*
  - Ruim: *"Conheça o terroir elegante de Mendoza com taninos sedosos."*
- **Rodízio de cenários** (`acervo/cenarios/CATALOGO_CENARIOS.md`):
  - `01` Mesa posta de jantar
  - `02` Aparador de madeira / parede bege
  - `03` Mesa rústica com limões (brancos, rosés, espumantes, laranja)
  - `04` Varanda de fim de tarde (conversa, clima quente brasileiro)
  - `05` Close editorial de taça (educativo, aromas, abertura de carrossel)
- **Alcance nacional (padrão Brasil)**:
  - A loja tem base em Campo Grande/MS e horário em `America/Campo_Grande`, mas atende e envia para todo o Brasil (*"para quem quiser comprar de fora"*).
  - Por padrão, escrever ganchos, slides e legendas com apelo brasileiro universal (*"no calor brasileiro"*, *"para a sua mesa"*, *"enviamos para todo o Brasil"*), sem forçar *"em Campo Grande"* em toda peça.
  - Mencionar Campo Grande ou entrega local no mesmo dia apenas pontualmente (`1–2` vezes por semana, quando a peça tratar especificamente de entrega local), nunca como carimbo obrigatório.
- **Estrutura do Carrossel (`4:5`)**:
  - Slide 1 (Capa): gancho curto (até 7 palavras) + foto real atraente.
  - Slides intermediários (`2..N-1`): 1 ideia prática por slide, texto escaneável (máx. 18–25 palavras), progressão clara.
  - Último slide: síntese prática + CTA coerente com o objetivo do dia + espaço para `18+ · Beba com moderação`.
- **Stories (`1080x1920`)**:
  - Como a Graph API (`media_type=STORIES`) **não cria stickers interativos** (enquete, caixa de perguntas ou link clicável) e **não exibe `caption`**, pautar 100% da mensagem e do CTA dentro da imagem (na zona segura), usando CTAs compatíveis com automação (ex.: *"Responda no Direct"* ou *"Chame no link da bio"*). Nunca pautar *"conte na enquete abaixo"*, promessas de adesivos clicáveis nem instruções manuais em `<ID>-legenda.txt` (que deve conter apenas a transcrição limpa da imagem + `18+ · Beba com moderação.`).

## Checklist de Passagem para `02-fotografia-carrossel`
- [ ] Dia-alvo definido automaticamente (próximo dia futuro sem lote / amanhã, ou dia pedido no JSON) sem perguntas triviais de data no chat?
- [ ] Dia da semana confere com a matriz semanal?
- [ ] Vinho conferido em `node painel.cjs catalogo` (`temFotoLocal` verificado; se era `false`, foto oficial baixada via `salvar-referencia` a partir de `vivino.com`, vinícola ou importadora confiável e inspecionada com `read_file`) e validado no produtor?
- [ ] Nenhuma repetição de vinho, abertura, cenário ou fórmula nos últimos 7 dias?
- [ ] Horários definidos no fuso `America/Campo_Grande` sem colisão com peças existentes?
- [ ] Nenhuma informação inventada (preço, safra, estoque, depoimento)?
- [ ] Alcance nacional preservado por padrão (sem forçar "em Campo Grande", salvo nas `1–2` peças semanais focadas em entrega local)?
- [ ] Fontes registradas no briefing para auditoria do QA (`04-revisao-qa`)?
