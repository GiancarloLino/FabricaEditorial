# Estação 03 — Vídeo (`03-video`) · FASE 2 (`config_fabrica.video_fase2`)

> **Regra de ativação:** Esta estação **só** produz arquivos `.mp4` quando `config_fabrica.video_fase2 === 'true'` e o ambiente local possuir FFmpeg disponível (`node painel.cjs video-status`). Durante a Fase 1 (`video_fase2 === 'false'`), permanece em `standby`.

## Comportamento na Fase 1 (`video_fase2 === 'false'`)
- **Não** gerar, compor ou agendar arquivos `.mp4` automaticamente.
- Manter o status da estação em `standby`:
```bash
node painel.cjs estacao 03-video standby "Fase 2 · Aguardando liberação de vídeo" --progresso=0
```
- Seguir apenas com **Feed (`4:5`)**, **Carrossel (`4:5`)** e **Story (`9:16`)**.

## Fluxo Oficial na Fase 2 (`video_fase2 === 'true'`)
1. Verifique a disponibilidade do motor de vídeo e o flag ativo:
   ```bash
   node painel.cjs video-status
   ```
   Se `ffmpegDisponivel` for `false`, registre pendência clara e **não** invente mídia quebrada (`node painel.cjs estacao 03-video standby "FFmpeg ausente para Reels" --progresso=0`).
2. Atualize o progresso em tempo real:
   ```bash
   node painel.cjs estacao 03-video trabalhando "Montando manifesto do Reel (12-20s)" --dia=AAAA-MM-DD --peca=B --progresso=25
   ```
3. Gere o arquivo `B-reel.mp4` (`1080x1920`, `12–20s`) a partir de cenas compostas ou fotografias aprovadas usando o manifesto JSON:
   ```bash
   node painel.cjs compor-reel <manifesto.json>
   ```
4. Escreva `B-legenda.txt` no tom **"Amigo Bom de Mesa"** (sem ficha técnica de sommelier, sem frase artificial de IA, sem quantidades de estoque, sem preço e terminando limpa no CTA, sem `18+ · Beba com moderação.` no final da legenda — o `18+` discreto fica apenas no visual).
5. Garanta a regra **silent-first**: toda mensagem principal e gancho precisam funcionar perfeitamente mesmo sem som, com tipografia legível na área segura vertical.
6. Entregue para a estação `04-revisao-qa` conferir abertura, miolo e encerramento antes de liberar para `05-publicacao`.
