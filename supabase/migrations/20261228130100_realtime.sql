-- Quem recebe a posição ao vivo: só quem tem um passe assinado pelo servidor, e só no canal escrito nele.
-- Existe apenas a regra de receber (select). Sem regra de insert, nenhuma tela consegue publicar uma posição falsa.
create policy "transporte: receber a posicao da propria viagem"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) like 'viagem:%'
  and (select realtime.topic()) = (current_setting('request.jwt.claims', true)::json ->> 'canal')
);
