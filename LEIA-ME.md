# TRILHUS: GitHub + Supabase

Gestão e mobilidade escolar

O nome interno `transporte` (função e esquema do banco) foi mantido: trocá-lo desligaria o que já está publicado.

- **GitHub** guarda o código e publica as telas (pasta `site`).
- **Supabase** guarda os dados (`supabase/migrations`) e roda o servidor (`supabase/functions/transporte`).

A cada mudança enviada ao GitHub, o arquivo `.github/workflows/publicar.yml` atualiza os dois sozinho.

## Publicar pela primeira vez

### 1. Supabase
1. Crie uma conta em https://supabase.com e um projeto novo, na região **South America (São Paulo)**. A região não pode ser trocada depois.
2. Guarde a **senha do banco** que você definir. Use só letras e números.
3. Em **Project Settings > General**, copie o **Project ID**.
4. Em https://supabase.com/dashboard/account/tokens, crie um **Access Token** só para este projeto e copie. Ele só aparece uma vez.
   Permissões: **Project settings**, **API keys** e **API key secrets** em leitura (Read); **Edge Functions** e **Edge function secrets** em leitura e escrita (Read and write). Quando ele vencer, crie outro e troque o segredo no GitHub; o sistema publicado continua no ar.

5. Crie a chave do mapa ao vivo. Neste computador, abra o PowerShell dentro desta pasta e rode `node ferramentas/gerar-chave.mjs`. Copie a linha inteira, de `{` até `}`.
6. Em **Project Settings > JWT Keys**, crie uma chave **standby** importando esse texto. Depois clique em **Rotate key** para ela passar a valer. O Supabase pode pedir alguns minutos entre um passo e outro.
7. Nas configurações do **Realtime**, desligue **Allow public access**.

### 2. GitHub
1. Crie uma conta em https://github.com e um repositório novo. Marque **Add a README file**.
   No plano gratuito, a publicação das telas costuma exigir repositório **público**. O código fica visível; os dados e as senhas, não.
2. Em **Settings > Pages**, no campo **Source**, escolha **GitHub Actions**.
3. Em **Settings > Secrets and variables > Actions**, use **New repository secret** para criar os cinco segredos:

| Nome | O que colocar |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | O Access Token do passo 1.4 |
| `SUPABASE_DB_PASSWORD` | A senha do banco |
| `SUPABASE_PROJECT_ID` | O Project ID |
| `CODIGO_INSTALACAO` | Um código inventado por você, com 8 caracteres ou mais |
| `CHAVE_REALTIME` | A linha gerada no passo 1.5, igual à colada no Supabase |

Nunca escreva esses valores nos arquivos nem envie por mensagem.

### 3. Enviar os arquivos
1. No repositório, clique em **Add file > Upload files**.
2. Arraste **tudo o que está dentro** desta pasta, inclusive a pasta `.github`, e clique em **Commit changes**.
3. Abra a aba **Actions** e espere "Publicar" ficar verde. Se ficar vermelho, clique nele para ver a mensagem.

### 4. Primeiro acesso
1. O endereço do sistema aparece em **Settings > Pages**, no formato `https://seu-usuario.github.io/nome-do-repositorio/`.
2. Abra logo após publicar, informe o `CODIGO_INSTALACAO` e crie o acesso da administração.

## Demonstração

`site/demo.html` abre no endereço do sistema com `demo.html` no final. Roda inteira no navegador, com pessoas fictícias e ônibus simulado: não usa o Supabase, não lê nem grava nada do sistema de verdade e volta ao início quando a página é fechada. Para tirar do ar, apague o arquivo no GitHub.

## Rastreamento do ônibus

**Como funciona.** O rastreamento funciona só nas voltas. O motorista escolhe a volta de hoje (Manhã, Tarde ou Noite) e toca em **Iniciar rastreamento**. O celular envia a posição na hora e depois a cada 30 segundos. Quem está na lista daquela viagem recebe a notificação **Seu ônibus saiu** (uma por viagem) e vê o ônibus em **Ônibus**; a administração vê em **Viagens > Ver no mapa** e pode encerrar.

| Parte | Onde está |
|---|---|
| Regras e rotas do servidor | `supabase/functions/transporte/rastreio.js` |
| Tabela, índices e travas | `supabase/migrations/20261228130000_rastreamento.sql` |
| Regra de quem recebe ao vivo (RLS) | `supabase/migrations/20261228130100_realtime.sql` |
| GPS do motorista e mapa | `site/rastreio.js` |
| Bibliotecas | `site/bibliotecas`: Leaflet 1.9.4 e supabase-js 2.121.0 |
| Testes | `test/rastreio.test.js` |

**Segurança**
- `rastreamento_viagens` tem RLS ligada e nenhuma permissão: as telas não leem nem gravam nela. O servidor confere quem é o motorista, a viagem, as coordenadas e a situação.
- O aluno recebe um passe assinado, válido por 10 minutos, que só abre o canal da viagem dele. A única regra em `realtime.messages` é de leitura (select), então nenhuma tela publica posição falsa.
- O banco recusa duas viagens ativas iguais e qualquer mudança em viagem encerrada.

**Privacidade.** Só a última posição existe, e é apagada ao encerrar. Motorista, viagem e horários ficam por 30 dias. O Supabase guarda as mensagens do Realtime por até alguns dias antes de apagá-las.

**Prazos.** Mais de 45 segundos sem atualização: "possivelmente desatualizada". Mais de 2 minutos: "sem localização recente". Mais de 15 minutos: o servidor encerra e anota o motivo (muda em Ajustes; como a rotina roda a cada 5 minutos, pode levar até 5 a mais).

**Limitações**
- Com a tela bloqueada ou em outro aplicativo, o navegador pode suspender o GPS. O sistema tenta manter a tela acesa; use suporte e carregador.
- Sem uma leitura nova do GPS, nada é enviado: posição antiga nunca é repetida como atual.
- Os mapas vêm dos servidores gratuitos do OpenStreetMap, que não garantem disponibilidade e podem bloquear uso pesado.

### Teste com dois celulares (obrigatório antes de usar)
1. Cadastre um motorista e um aluno de teste, e programe o aluno para uma volta de hoje.
2. **Motorista:** inicie, permita a localização e confira **GPS ATIVO** e o horário da última transmissão, que deve mudar a cada 30 segundos.
3. **Aluno:** abra **Ônibus**. O marcador deve aparecer e andar sem tocar em nada. Mexa no mapa e teste o **botão redondo** que centraliza no ônibus.
4. Deixe o motorista em modo avião por 1 minuto e depois por mais de 2: confira os dois avisos no aluno. Religue e veja se volta sozinho.
5. Faça o mesmo com a internet do aluno.
6. Bloqueie a tela do motorista por 2 minutos e anote o que acontece no Android e no iPhone.
7. Com outro motorista, tente iniciar a mesma viagem: deve ser recusado.
8. Com um aluno fora da lista, confira que o ônibus não aparece.
9. Encerre e confira a mensagem no aluno.

Se o ônibus só aparecer ao tocar em **Atualizar agora**, falta o segredo `CHAVE_REALTIME`. Se aparecer "Conexão perdida" o tempo todo, confira se a chave foi importada e se **Rotate key** foi feito.

## Bom saber

- **Aluno fora do prazo:** a administração inclui em Viagens, no dia escolhido, no botão **Incluir aluno**. Vale só para aquele dia e o aluno é avisado.
- **Nunca envie a pasta `dados`** do sistema de computador para o GitHub. Esta pasta não tem nenhum dado.
- **Os dados começam vazios.** Os cadastros do computador não são copiados.
- **Pausa no plano gratuito:** o Supabase pausa projetos com pouca atividade por uma semana. O sistema se movimenta a cada 5 minutos, o que deve evitar a pausa, mas isso não é garantido. Se acontecer, reative no painel do Supabase.
- **Economia do plano gratuito:** o servidor lê só os dias necessários, as telas conferem avisos a cada 3 minutos (e na hora, quando chega notificação) e o registro do agendador guarda 7 dias. O consumo aparece no painel do Supabase, em **Usage**.
- **Quando publica:** só quando muda algo em `site`, `supabase` ou no `publicar.yml`. Para publicar sem mudar nada, use Actions > Publicar > **Run workflow**.
- **Cópias de segurança:** o sistema faz uma por dia e guarda as duas mais recentes; ao chegar uma nova, a mais antiga é apagada, para não encher o banco. Elas ficam dentro do próprio Supabase: se o projeto for apagado, vão junto. Em **Ajustes > Dados**, o Master pode baixar uma cópia. Faça isso de vez em quando e guarde em lugar seguro, porque o arquivo tem CPF e telefone de todos. Nunca envie esse arquivo ao GitHub.
- **Senhas perdidas:** o Master gera uma senha nova para qualquer pessoa. Se for o próprio Master que esqueceu, outro administrador precisa assumir: no Supabase, abra **SQL Editor** e rode a linha abaixo com o CPF desse administrador, só números. Depois ele gera uma senha nova para o Master antigo, em Pessoas. Por isso, cadastre pelo menos dois acessos de administração.

  ```sql
  insert into transporte.config(chave, valor) select 'master', id::text from transporte.usuarios where cpf = '00000000000' and papel = 'admin' on conflict (chave) do update set valor = excluded.valor;
  ```

- **Domínio próprio:** configure em Settings > Pages e rode "Publicar" de novo, para o servidor aceitar o novo endereço.

## Segurança

- As tabelas ficam em um esquema fechado (`transporte`), fora da API pública do Supabase, e com RLS ligada sem nenhuma permissão. Só o servidor lê e grava.
- PINs e senhas são guardados embaralhados (scrypt). Cinco erros seguidos bloqueiam o CPF por 15 minutos.
- O servidor só responde às telas publicadas no seu endereço.

## Para quem for mexer no código

A letra das telas é a Overpass (licença SIL OFL 1.1, em `overpass-LICENCA.txt`) e fica junto dos arquivos: nada é buscado em outro site.

`npm install` e `npm test` rodam os testes em um PostgreSQL de verdade, na memória (PGlite). Não envie a pasta `node_modules` ao GitHub.
Mudanças no banco entram como um arquivo novo em `supabase/migrations`; não altere os que já foram publicados.
