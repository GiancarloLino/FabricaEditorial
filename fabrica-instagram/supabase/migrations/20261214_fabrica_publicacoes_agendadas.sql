-- Agendamento 24/7 em nuvem para publicações aprovadas da Fábrica Instagram
-- Projeto VinhedoVirtual (sa-east-1) · Horário base America/Campo_Grande (-04:00)

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.fabrica_publicacoes_agendadas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dia date NOT NULL,
  peca_id text NOT NULL CHECK (peca_id IN ('A', 'B', 'C')),
  versao text NOT NULL,
  formato text NOT NULL CHECK (formato IN ('Feed', 'Carrossel', 'Story')),
  titulo text NOT NULL,
  vinho text NOT NULL DEFAULT '',
  conta text NOT NULL DEFAULT '@vinhedovirtual',
  legenda text NOT NULL DEFAULT '',
  media_urls jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media_urls) = 'array'),
  agendado_para timestamptz NOT NULL,
  estado text NOT NULL DEFAULT 'agendada' CHECK (estado IN ('agendada', 'publicando', 'publicado', 'cancelada', 'erro')),
  tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
  publicacao_id text,
  permalink text,
  ultimo_erro text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  publicado_em timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fabrica_pub_ativa_dia_peca
  ON public.fabrica_publicacoes_agendadas (dia, peca_id)
  WHERE estado IN ('agendada', 'publicando');

CREATE INDEX IF NOT EXISTS idx_fabrica_pub_due
  ON public.fabrica_publicacoes_agendadas (agendado_para)
  WHERE estado = 'agendada';

CREATE INDEX IF NOT EXISTS idx_fabrica_pub_dia_peca
  ON public.fabrica_publicacoes_agendadas (dia, peca_id, atualizado_em DESC);

ALTER TABLE public.fabrica_publicacoes_agendadas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fabrica_publicacoes_agendadas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fabrica_publicacoes_agendadas TO service_role;

DROP POLICY IF EXISTS "service_role_full_access" ON public.fabrica_publicacoes_agendadas;
CREATE POLICY "service_role_full_access"
  ON public.fabrica_publicacoes_agendadas
  AS PERMISSIVE
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.set_fabrica_pub_atualizado_em()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.atualizado_em := pg_catalog.now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fabrica_pub_atualizado_em ON public.fabrica_publicacoes_agendadas;
CREATE TRIGGER trg_fabrica_pub_atualizado_em
  BEFORE UPDATE ON public.fabrica_publicacoes_agendadas
  FOR EACH ROW
  EXECUTE FUNCTION public.set_fabrica_pub_atualizado_em();
