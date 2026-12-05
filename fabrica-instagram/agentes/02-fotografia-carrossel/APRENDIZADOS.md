# Aprendizados — Fotografia & Carrossel (`02-fotografia-carrossel`)

- **Foto-base sem texto sempre**: texto gerado dentro de modelo de imagem tende a errar acentuação em pt-BR e entortar letras. Toda tipografia final deve passar pelo `lib/compositor.cjs` (`node painel.cjs compor`).
- **Recriação natural, nunca colagem**: quando usar `acervo/garrafas/<slug>/referencia.png`, orientar o `image-generator` a integrar a garrafa na iluminação da cena (reflexos da janela na garrafa, sombra de contato na madeira), mantendo a frente do rótulo nítida e fiel.
- **Variação de layout**: não repetir o padrão "taça grande à esquerda + título bordô à direita" em peças seguidas; alternar composições ao longo da semana.
- **Aromas vs composição**: se a legenda citar notas aromáticas (ex.: damasco, flores secas), não colocar frutas/ingredientes inexistentes na foto da garrafa se a pauta não pedir cena de harmonização.
- **Story 100% autocontido (`media_type=STORIES`)**: a Graph API não cria stickers interativos (enquete, caixa de perguntas ou link clicável) nem exibe `caption`; por isso, 100% da mensagem e do CTA (ex.: *"Responda no Direct"* ou *"Chame no link da bio"*) devem ir na própria imagem dentro da zona segura, sem promessa de enquete/adesivo e com `<ID>-legenda.txt` trazendo apenas a transcrição limpa + `18+ · Beba com moderação.`.
