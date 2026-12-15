DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.fabrica_publicacoes_agendadas'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%formato%'
  LOOP
    EXECUTE format('ALTER TABLE public.fabrica_publicacoes_agendadas DROP CONSTRAINT %I', r.conname);
  END LOOP;

  ALTER TABLE public.fabrica_publicacoes_agendadas
    ADD CONSTRAINT chk_fabrica_pub_formato
    CHECK (formato IN ('Feed', 'Carrossel', 'Story', 'Reel'));
END $$;
