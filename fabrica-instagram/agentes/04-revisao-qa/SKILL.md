# SKILL — Revisão & QA Autônomo (`04-revisao-qa`)

## Comandos do QA
```bash
# Reportar progresso em tempo real nos marcos (15%, 40%, 75%, 100%)
node painel.cjs estacao 04-revisao-qa revisando "Abrindo peças e referências" --dia=AAAA-MM-DD --peca=A --progresso=15
node painel.cjs estacao 04-revisao-qa revisando "Comparando rótulo lado a lado" --dia=AAAA-MM-DD --peca=A --progresso=40
node painel.cjs estacao 04-revisao-qa revisando "Finalizando parecer QA" --dia=AAAA-MM-DD --peca=A --progresso=75
node painel.cjs estacao 04-revisao-qa ocioso "Revisão concluída" --dia=AAAA-MM-DD --progresso=100

# Inspecionar fila e versões atuais do dia
node painel.cjs fila AAAA-MM-DD

# Registrar aprovação no SQLite (acompanhamento.qaStatus)
node painel.cjs qa DIA ID VERSAO aprovado "Rótulo fiel à referência, pt-BR limpo, áreas seguras e 18+ conferidos"

# Registrar reprovação (impede publicação)
node painel.cjs qa DIA ID VERSAO reprovado "Slide 03 com título encostado na margem; ajustar no compositor"

# Se falhar após 2 tentativas, perguntar no estúdio e liberar lock ao encerrar
node painel.cjs perguntar 04-revisao-qa "<pergunta>" --dia=AAAA-MM-DD --peca=A
node painel.cjs lock liberar
```

## Checklist Rápido por Peça
- [ ] Todos os arquivos `.jpg` abertos e inspecionados visualmente com `read_file` (incluindo todos os slides `01..N`)?
- [ ] **Comparação lado a lado feita** (`read_file` em `acervo/garrafas/<slug>/referencia.*` e na imagem gerada) confirmando formato, cor do vidro, cápsula, brasão e rótulo idênticos, **e ZERO marca d'água `"VIVINO"` no pé da garrafa**?
- [ ] Zero aparência artificial/plástica ou recorte estilo adesivo?
- [ ] **Feed/Carrossel sem preço** e **Story de oferta com exatos 10% OFF** (`preco_unidade_brl` → `preco_story_10off_brl` do catálogo) + regra *"Curta ou responda..."*?
- [ ] **Zero menção a quantidade de estoque** em qualquer imagem ou texto?
- [ ] Texto com personalidade **"Amigo bom de mesa"** e atemporal: zero clichês banidos (*"seco — sem açúcar residual"*, *"taninos macios/sedosos"*, *"acidez equilibrada"*, *"notas de ameixa/amora"*, *"final longo"*, ficha técnica engessada), zero cacoete de IA (*"clima/calor brasileiro"*, *"Dica prática:"*, *"Tem vinho que X — e tem Y"*, travessão `—` artificial, listão de 4 pratos), sem prender Feed/Carrossel a *"pra hoje / quarta-feira"* e **sem `18+ · Beba com moderação.` ao final da legenda**?
- [ ] Carrossel com alta retenção: capa com gancho open-loop, `<= 35 palavras/slide` (ideal `<= 25`), mínimo 3 slides de foto cheia (sem 3 fundos bege seguidos), zero espaço vazio gigante, pontes `proximoGancho` entre slides e **sem `"Deslize →"` no último slide**?
- [ ] Ortografia pt-BR 100% correta e áreas seguras respeitadas (`1080x1350` ou `1080x1920`)?
- [ ] Story 100% compatível com `media_type=STORIES` (transcrição limpa no `.txt` sem `18+` no final) e `18+ · Beba com moderação` discreto presente apenas no rodapé visual da arte?
- [ ] Horário futuro válido em `America/Campo_Grande` sem colisão?

## Regra de Ouro de Independência
Quem revisa (`04-revisao-qa`) nunca corrige a imagem por conta própria nem "passa pano" em defeito leve. Se não está pronto para ir ao ar sozinho no `@vinhedovirtual`, o status é `reprovado`.
