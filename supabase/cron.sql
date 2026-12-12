-- Agenda a verificação de validade a cada 15 minutos.
-- Antes: Database > Extensions > habilite "pg_cron" e "pg_net".
-- Troque SEU-PROJETO e SUA_ANON_KEY pelos valores em Project Settings > API.
select cron.schedule(
  'notificar-validade',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://SEU-PROJETO.supabase.co/functions/v1/notify-expiring',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer SUA_ANON_KEY'
    ),
    body := '{}'::jsonb
  );
  $$
);
