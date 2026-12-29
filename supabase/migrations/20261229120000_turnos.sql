-- Os turnos passam a se chamar Manhã, Tarde e Noite. Troca o que está gravado; nenhuma viagem ou cadastro muda.
-- A função fica no banco porque a restauração de uma cópia antiga também precisa dela.
create function transporte.converter_turnos() returns void language plpgsql set search_path = '' as $$
declare antigo text; novo text;
begin
  for antigo, novo in values ('Matutino', 'Manhã'), ('Vespertino', 'Tarde'), ('Noturno', 'Noite') loop
    update transporte.usuarios set per_ida = novo where per_ida = antigo;
    update transporte.usuarios set per_volta = novo where per_volta = antigo;
    update transporte.excecoes set ida = novo where ida = antigo;
    update transporte.excecoes set volta = novo where volta = antigo;
    update transporte.repeticoes set ida = novo where ida = antigo;
    update transporte.repeticoes set volta = novo where volta = antigo;
    update transporte.presencas set turno = novo where turno = antigo;
    update transporte.comunicados set dest = novo where dest = antigo;
    -- Textos em JSON: o nome está entre aspas.
    update transporte.usuarios set periodos = replace(periodos, '"' || antigo || '"', '"' || novo || '"') where strpos(periodos, '"' || antigo || '"') > 0;
    update transporte.config set valor = replace(valor, '"' || antigo || '"', '"' || novo || '"') where chave = 'geral' and strpos(valor, '"' || antigo || '"') > 0;
  end loop;
end $$;
revoke all on function transporte.converter_turnos() from public;
select transporte.converter_turnos();

-- O registro das viagens rastreadas tem uma trava contra mudanças: ela sai só durante a troca.
alter table transporte.rastreamento_viagens drop constraint rastreamento_viagens_turno_check;
alter table transporte.rastreamento_viagens disable trigger proteger_viagem;
update transporte.rastreamento_viagens set turno = case turno when 'Matutino' then 'Manhã' when 'Vespertino' then 'Tarde' when 'Noturno' then 'Noite' else turno end;
alter table transporte.rastreamento_viagens enable trigger proteger_viagem;
alter table transporte.rastreamento_viagens add constraint rastreamento_viagens_turno_check check(turno in('Manhã','Tarde','Noite'));
