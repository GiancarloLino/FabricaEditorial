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
- [ ] **Comparação lado a lado feita** (`read_file` em `acervo/garrafas/<slug>/referencia.*` e na imagem gerada) confirmando formato da garrafa, cor do vidro, cápsula, brasão e tipografia do rótulo idênticos (zero invenção)?
- [ ] Zero aparência artificial/plástica ou recorte estilo adesivo?
- [ ] Ortografia pt-BR 100% correta na arte e em `LETRA-legenda.txt`?
- [ ] Contraste legível e margens seguras respeitadas (`1080x1350` ou `1080x1920`)?
- [ ] Story 100% compatível com `media_type=STORIES` (100% da mensagem/CTA dentro da zona segura, zero promessa de sticker/enquete na arte, e `<ID>-legenda.txt` apenas com transcrição limpa + `18+ · Beba com moderação.`, sem instruções manuais)?
- [ ] `18+ · Beba com moderação` discreto presente?
- [ ] Zero dados inventados (preço, safra, estoque, história pessoal)?
- [ ] Horário futuro válido em `America/Campo_Grande` sem colisão?

## Regra de Ouro de Independência
Quem revisa (`04-revisao-qa`) nunca corrige a imagem por conta própria nem "passa pano" em defeito leve. Se não está pronto para ir ao ar sozinho no `@vinhedovirtual`, o status é `reprovado`.
