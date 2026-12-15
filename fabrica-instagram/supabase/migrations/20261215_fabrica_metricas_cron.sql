-- Agenda coleta automática de métricas do Instagram 2x ao dia
-- 13:00 UTC (09:00 Campo Grande) e 23:00 UTC (19:00 Campo Grande)

SELECT cron.unschedule('fabrica-coletar-metricas-cron')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'fabrica-coletar-metricas-cron'
);

SELECT cron.schedule(
  'fabrica-coletar-metricas-cron',
  '0 13,23 * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'fabrica_project_url') || '/functions/v1/fabrica-coletar-metricas',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-fabrica-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'fabrica_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) AS request_id;
  $$
);
