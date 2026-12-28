-- Economia de espaço e de leitura no plano gratuito. Nenhum dado das pessoas é apagado aqui.
-- As telas buscam a programação por dia.
create index excecoes_dia on transporte.excecoes(dia);

-- O agendador anota cada execução e nunca limpa. Ficam os últimos 7 dias, suficientes para achar um problema.
select cron.schedule('transporte-limpeza', '20 6 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '7 days'
$$);
