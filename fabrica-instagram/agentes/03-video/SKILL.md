# SKILL — Vídeo (`03-video`) · STANDBY / FASE 2

## Escopo Atual (Fase 1)
Estação em modo **STANDBY / FASE 2**. Nenhuma entrega de vídeo é exigida no fluxo diário atual.

## Comando de Manutenção de Estado
```bash
node painel.cjs estacao 03-video standby "Fase 2 · Aguardando liberação de vídeo" --progresso=0
```

## Diretrizes Reservadas para a Fase 2 (Referência Futura)
Quando o proprietário habilitar a Fase 2:
- Formato: Reel MP4 vertical `1080x1920`, duração `12s` a `20s` (`B-reel.mp4` + `B-legenda.txt`).
- Regra de clareza sem som: a mensagem prática ("depois de ver isso, eu sei como...") precisa funcionar integralmente com texto legível na tela mesmo no mudo.
- Conteúdo: usar filmagens reais enviadas pelo proprietário ou sequência animada de fotografias aprovadas com áudio próprio/autorizado ou edição silenciosa.
- Inspeção obrigatória de abertura, miolo e encerramento pelo QA (`04-revisao-qa`) antes da publicação.
