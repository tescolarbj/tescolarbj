-- Rastreamento do ônibus. Uma linha por viagem, sempre com a última posição: não existe histórico de localização.
create table transporte.rastreamento_viagens(
  id uuid primary key default gen_random_uuid(),
  motorista_id integer not null references transporte.usuarios on delete cascade,
  dia text not null,
  turno text not null check(turno in('Matutino','Vespertino','Noturno')),
  dir text not null check(dir in('ida','volta')),
  latitude double precision check(latitude between -90 and 90),
  longitude double precision check(longitude between -180 and 180),
  precisao double precision, velocidade double precision, direcao double precision,
  status text not null default 'ativa' check(status in('ativa','encerrada')),
  iniciada_em timestamptz not null, atualizado_em timestamptz not null, encerrada_em timestamptz, motivo text,
  -- Ativa tem posição; encerrada não guarda nenhuma.
  check((status = 'ativa' and latitude is not null and longitude is not null and encerrada_em is null)
     or (status = 'encerrada' and latitude is null and longitude is null and encerrada_em is not null)));

create unique index uma_ativa_por_viagem on transporte.rastreamento_viagens(dia, turno, dir) where status = 'ativa';
create unique index uma_ativa_por_motorista on transporte.rastreamento_viagens(motorista_id) where status = 'ativa';
create index rastreamento_dia on transporte.rastreamento_viagens(dia, turno, dir);
create index rastreamento_motorista on transporte.rastreamento_viagens(motorista_id);
create index rastreamento_situacao on transporte.rastreamento_viagens(status, atualizado_em);

-- Viagem encerrada não volta nem recebe posição, venha o pedido de onde vier.
create function transporte.proteger_viagem() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'encerrada' then raise exception 'Viagem encerrada não pode ser alterada'; end if;
  if new.motorista_id <> old.motorista_id or new.dia <> old.dia or new.turno <> old.turno or new.dir <> old.dir then
    raise exception 'A viagem não pode mudar de motorista, dia, turno ou trajeto';
  end if;
  return new;
end $$;
create trigger proteger_viagem before update on transporte.rastreamento_viagens for each row execute function transporte.proteger_viagem();

-- RLS ligada e sem nenhuma permissão: as telas não leem nem gravam nesta tabela, só o servidor.
alter table transporte.rastreamento_viagens enable row level security;
