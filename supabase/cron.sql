-- Agenda a verificação de validade a cada 15 minutos e a limpeza da fila de impressão.
-- A função notify-expiring roda com "Verify JWT" DESLIGADO (não precisa de chave).
-- Troque SEU-PROJETO pelo id do projeto.
select cron.unschedule(jobid) from cron.job where jobname in ('notificar-validade','limpar-impressoes');
select cron.schedule('notificar-validade', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://SEU-PROJETO.supabase.co/functions/v1/notify-expiring',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
select cron.schedule('limpar-impressoes', '0 4 * * *', 'select public.cleanup_print_jobs()');
