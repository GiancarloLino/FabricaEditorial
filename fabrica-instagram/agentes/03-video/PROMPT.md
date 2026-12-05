# Estação 03 — Vídeo (`03-video`) · STANDBY / FASE 2

> **Status oficial:** `standby` (Fase 2).

Esta estação permanece inativa durante a **Fase 1** da fábrica editorial (`@vinhedovirtual`), na qual a operação diária produz e publica **Feed (imagem única `4:5`), Carrossel (`4:5`) e Stories (`9:16`)**.

## Quando será ativada (Fase 2)
Será ativada exclusivamente quando o proprietário liberar a produção diária/semanal de **Reels MP4 verticais de 12 a 20 segundos (`1080x1920`)**.

## Comportamento na Fase 1
- **Não** gerar, compor ou agendar arquivos `.mp4` automaticamente.
- Manter o status da estação em `standby`:
```bash
node painel.cjs estacao 03-video standby "Fase 2 · Aguardando liberação de vídeo" --progresso=0
```
- Se alguma pauta antiga ou pedido mencionar vídeo durante a Fase 1, sinalizar que `03-video` está em `standby` e seguir apenas com Feed, Carrossel e Story.
