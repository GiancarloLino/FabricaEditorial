# Aprendizados — Revisão & QA Autônomo (`04-revisao-qa`)

- **Nunca aprovar pacote sem abrir todos os arquivos**: falhas de rótulo escondido, ponte/ilustração trocada de edição e texto cortado só aparecem na inspeção visual direta de cada imagem.
- **Conferir edição exata do rótulo**: rótulos do mesmo vinho podem mudar de edição (ex.: Calicanto ponte dourada esquemática vs ponte em ilustração cinza). Comparar sempre com a referência oficial definida na pauta.
- **Separar o que é legenda do que é foto**: se a legenda cita aromas (damasco, flores secas), garantir que o texto não confunda aromas com ingredientes e que a foto não mostre elementos incoerentes.
- **Story 100% automático (`media_type=STORIES`)**: a Graph API não cria stickers interativos nem exibe `caption`. Bloquear qualquer Story que prometa enquete/adesivo clicável na arte ou contenha instruções manuais de operador em `<ID>-legenda.txt`; exigir 100% da mensagem/CTA na zona segura da imagem e apenas transcrição limpa + `18+ · Beba com moderação.` no `.txt`.
- **Bloqueio de segurança**: na dúvida factual ou visual após 2 rodadas de ajuste, parar e reportar — nunca publicar peça imperfeita no autopilot.
- **Zero marca d'água `"VIVINO"`**: sempre inspecionar o pé escuro da garrafa; se o gerador copiou o logo `"VIVINO"` da referência, reprovar e mandar regerar limpo.
- **Regras comerciais rígidas**: Feed/Carrossel nunca mostram preço; Stories de venda sempre trazem 10% OFF exato sobre o valor do catálogo + chamada *"Curta ou responda este Story..."*; e nenhuma peça pode citar quantidade de estoque.
- **Anti-apostila**: reprovar legenda que pareça cópia técnica repetitiva (*"seco — sem açúcar residual"*, ficha engessada de °C/barrica em todo post).
