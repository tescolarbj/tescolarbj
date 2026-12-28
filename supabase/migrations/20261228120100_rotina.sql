-- A cada 5 minutos: lembretes, avisos de bloqueio, limpeza pelo prazo de guarda e a cópia de segurança do dia.
-- O endereço (chave 'url') é gravado pela própria função na primeira vez que alguém abre o sistema.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('transporte-rotina', '*/5 * * * *', $$
  select net.http_post(
    url := u.valor || '/api/rotina',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-rotina', s.valor),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  from transporte.config u, transporte.config s
  where u.chave = 'url' and s.chave = 'rotina'
$$);
