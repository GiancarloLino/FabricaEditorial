# Acervo Local de Garrafas (`acervo/garrafas/`)

Cada rótulo do catálogo pode ter uma pasta própria em kebab-case:

```text
acervo/garrafas/<slug-do-vinho>/
├── referencia.png   # Foto real da garrafa (frontal nítida, cápsula e rótulo legível)
└── ficha.json       # Dados reais verificados (Supabase + pesquisa Google/produtor)
```

Exemplo de `ficha.json`:

```json
{
  "nome": "Luigi Bosca Insignia Chardonnay",
  "slug": "luigi-bosca-insignia-chardonnay",
  "produtor": "Bodega Luigi Bosca",
  "pais": "Argentina",
  "regiao": "Mendoza",
  "tipo": "Branco",
  "uva": "Chardonnay",
  "visual_rotulo": "Garrafa verde clássica, cápsula dourada/creme, rótulo claro texturizado com brasão e tipografia Luigi Bosca em destaque.",
  "fontes": [
    "https://luigibosca.com"
  ],
  "atualizadoEm": "2026-12-04"
}
```

Quando o agente de Pauta (`01-pauta`) escolhe um vinho do estoque do Supabase:
1. Confere se já existe `referencia.png` aqui;
2. Faz pesquisa no Google/web pela ficha técnica e características visuais oficiais do rótulo para evitar qualquer alucinação ou troca de edição.
