-- Limpeza diária automática dos logs do pg_cron e pg_net com mais de 7 dias
-- Executa às 07:00 UTC (03:00 America/Campo_Grande)

SELECT cron.unschedule('fabrica-limpeza-logs-diaria')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'fabrica-limpeza-logs-diaria'
);

SELECT cron.schedule(
  'fabrica-limpeza-logs-diaria',
  '0 7 * * *',
  $$
  DELETE FROM cron.job_run_details WHERE start_time < now() - interval '7 days';
  DELETE FROM net._http_response WHERE created < now() - interval '7 days';
  $$
);
