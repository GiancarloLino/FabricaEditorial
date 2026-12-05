# SKILL — Publicação & Conferência (`05-publicacao`)

## Comandos Principais
```bash
# Consultar fila e pendências do dia
node painel.cjs fila AAAA-MM-DD
node painel.cjs pendencias

# Validar publicação em dry-run (obrigatório em homologação/testes)
node painel.cjs publicar DIA ID VERSAO --dry-run

# Publicar na Meta Graph API (Feed, Carrossel ou Story)
node painel.cjs publicar DIA ID VERSAO

# Reconciliação manual se necessário
node painel.cjs incerto DIA ID VERSAO "Timeout após container publicado; verificar perfil antes de reenviar"
node painel.cjs confirmar DIA ID VERSAO ID_META_OU_PERMALINK
```

## Variáveis de Ambiente Necessárias (`.env.local`)
- `VINHEDO_SUPABASE_URL`, `VINHEDO_SUPABASE_SERVICE_ROLE_KEY`, `VINHEDO_SUPABASE_STORAGE_BUCKET`
- `META_IG_USER_ID`, `META_ACCESS_TOKEN`, `META_GRAPH_VERSION`

## Fluxo por Tipo de Peça
- **Feed (`A-feed.jpg`)**: 1 imagem pública → container `IMAGE` → `media_publish` → buscar `permalink`.
- **Carrossel (`A-slide-01.jpg`..`NN.jpg`)**: cada slide publicado como item `is_carousel_item=true` em ordem exata → container pai `media_type=CAROUSEL` com `children` + `caption` → `media_publish` → buscar `permalink`.
- **Story (`C-story.jpg`)**: 1 imagem `1080x1920` → container `media_type=STORIES` (apenas `image_url`; a Instagram Graph API **não cria stickers interativos** de enquete, perguntas ou link clicável e **não exibe `caption`**) → `media_publish` → registrar `media_id` retornado. O `<ID>-legenda.txt` serve apenas para indexação, acessibilidade e pré-aprovação no painel, nunca sendo publicado como `caption` do Story.

## Pós-Publicação
1. Confirmar que o arquivo temporário foi removido do bucket Supabase Storage.
2. Verificar se `fila` e `acompanhamento` exibem `estado = publicado`, `publicacaoId` e `permalink`.
3. Verificar se `historico_editorial` recebeu o registro final com status real.
4. Atualizar estação para `ocioso` com progresso `100`.
