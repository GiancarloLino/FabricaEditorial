# Aprendizados — Publicação & Conferência (`05-publicacao`)

- **Nunca republicar no escuro**: se a Graph API der timeout após `media_publish`, consultar primeiro as mídias recentes da conta antes de enviar de novo, evitando post duplicado no `@vinhedovirtual`.
- **Ordem dos slides importa**: no Carrossel, garantir ordenação numérica (`01`, `02`, `03`...) ao criar os containers filhos antes do container pai.
- **Snapshot imutável sempre**: a publicação deve usar exatamente os bytes e a legenda da `VERSAO` aprovada/validada pelo QA — nunca ler arquivos soltos que podem ter sido editados durante o envio.
- **Limpeza do Storage**: imagens sobem para o Supabase Storage apenas pelo tempo necessário para a Meta baixar os JPEGs; sempre limpar os objetos temporários ao final do envio.
- **Separar entrega de publicação**: lote gerado ou agendado não é publicação confirmada; o estado só vira `publicado` com `media_id` real da Graph API.
