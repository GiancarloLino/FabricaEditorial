# SKILL — Vídeo (`03-video`) · Fase 2 (Reels `12–20s`)

## Ativação Condicional
Execute a composição de Reels **somente** quando `config_fabrica.video_fase2 === 'true'`. Quando `video_fase2 === 'false'` (Fase 1), mantenha a estação em `standby`:

```bash
node painel.cjs estacao 03-video standby "Fase 2 · Aguardando liberação de vídeo" --progresso=0
```

## Especificação Técnica do Reel (`lib/video.cjs`)
- **Diagnóstico de capacidade:** `node painel.cjs video-status`
- **Comando de composição:** `node painel.cjs compor-reel <manifesto.json>`
- **Formato e entrega:** MP4 H.264 (`yuv420p`, `+faststart`, áudio AAC compatível), `1080x1920` (`9:16`), duração total entre **`12s` e `20s`** (`2` a `6` cenas de `2s` a `8s` cada), arquivos `B-reel.mp4` + `B-legenda.txt`.
- **Origem das imagens:** fotografias reais/aprovadas pela `02-fotografia-carrossel` com `referencia.*` validada ou slides verticais declarados no manifesto (`slide` renderizados via `lib/compositor.cjs`). Nunca inventar garrafas por texto.
- **Regra Silent-First:** gancho nos primeiros 3 segundos legível no mudo dentro da área segura central/superior (evitar margens da UI de Reels na Meta).
- **Portão de QA (`04-revisao-qa`):** conferir primeiro frame, ritmo/transição entre cenas e encerramento antes de liberar publicação local ou na nuvem (`media_type=REELS`, `share_to_feed=true`).
