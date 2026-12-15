-- Tabelas da Onda 2 (Alertas persistentes) e Onda 3 (Métricas de publicações)
-- Acesso estrito a service_role (zero acesso anon/authenticated)

CREATE TABLE IF NOT EXISTS public.fabrica_alertas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL,
  severidade text NOT NULL DEFAULT 'aviso' CHECK (severidade IN ('info', 'aviso', 'critico')),
  titulo text NOT NULL,
  mensagem text NOT NULL,
  dia date,
  peca_id text,
  lido boolean NOT NULL DEFAULT false,
  webhook_enviado boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now(),
  lido_em timestamptz
);

CREATE INDEX IF NOT EXISTS idx_fabrica_alertas_nao_lidos
  ON public.fabrica_alertas (criado_em DESC)
  WHERE lido = false;

CREATE TABLE IF NOT EXISTS public.fabrica_metricas_publicacoes (
  publicacao_id text PRIMARY KEY,
  dia date,
  peca_id text,
  formato text,
  vinho text,
  titulo text,
  permalink text,
  publicado_em timestamptz,
  media_type text,
  like_count integer NOT NULL DEFAULT 0,
  comments_count integer NOT NULL DEFAULT 0,
  reach integer,
  saved integer,
  shares integer,
  views integer,
  insights_disponivel boolean NOT NULL DEFAULT false,
  coletado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fabrica_metricas_pub_em
  ON public.fabrica_metricas_publicacoes (publicado_em DESC NULLS LAST);

DROP TRIGGER IF EXISTS trg_fabrica_metricas_atualizado_em ON public.fabrica_metricas_publicacoes;
CREATE TRIGGER trg_fabrica_metricas_atualizado_em
  BEFORE UPDATE ON public.fabrica_metricas_publicacoes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_fabrica_pub_atualizado_em();

ALTER TABLE public.fabrica_alertas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabrica_metricas_publicacoes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fabrica_alertas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fabrica_alertas TO service_role;

REVOKE ALL ON TABLE public.fabrica_metricas_publicacoes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fabrica_metricas_publicacoes TO service_role;

DROP POLICY IF EXISTS "service_role_full_access" ON public.fabrica_alertas;
CREATE POLICY "service_role_full_access"
  ON public.fabrica_alertas
  AS PERMISSIVE
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_full_access" ON public.fabrica_metricas_publicacoes;
CREATE POLICY "service_role_full_access"
  ON public.fabrica_metricas_publicacoes
  AS PERMISSIVE
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
