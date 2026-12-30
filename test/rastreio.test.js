// Rastreamento do ônibus: regras, permissões, encerramento automático e canal do Realtime.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { criarBanco } from "../supabase/functions/transporte/banco.js";
import { criarApp } from "../supabase/functions/transporte/app.js";

const sql = n => readFileSync(new URL("../supabase/migrations/" + n, import.meta.url), "utf8");
// Imitação mínima do que o Supabase já traz pronto: papel, tabela de mensagens, assunto do canal e envio.
const SUPABASE = `DROP SCHEMA IF EXISTS realtime CASCADE; CREATE SCHEMA realtime;
  DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  CREATE TABLE realtime.messages(id serial, topic text, extension text, payload jsonb, event text, private boolean);
  ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA realtime TO authenticated; GRANT ALL ON realtime.messages TO authenticated;
  GRANT USAGE ON SEQUENCE realtime.messages_id_seq TO authenticated;
  CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic', true) $$;
  CREATE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean) RETURNS void LANGUAGE sql AS $$
    INSERT INTO realtime.messages(topic,extension,payload,event,private) VALUES(topic,'broadcast',payload,event,private) $$;`;
const pg = new PGlite();
test.after(() => pg.close());
const CPF = ["52998224725", "11144477735", "12345678909", "98765432100", "10020030169"];
const ok = r => { assert.equal(r.s, 200, JSON.stringify(r.j)); return r.j; };
const pos = (o = {}) => ({ lat: -5.985, lon: -35.58, precisao: 12, velocidade: 8, direcao: 90, idade: 500, ...o });

async function montar(quando = "2026-12-21T06:00:00-03:00") {
  await pg.exec("DROP SCHEMA IF EXISTS transporte CASCADE;" + SUPABASE + sql("20261228120000_inicial.sql") + sql("20261228130000_rastreamento.sql") + sql("20261228130100_realtime.sql") + sql("20261229120000_turnos.sql"));
  const s = { agora: Date.parse(quando) };
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = { ...await crypto.subtle.exportKey("jwk", par.privateKey), kid: "chave-1" };
  const banco = criarBanco(async (c, p) => (await pg.query(c, p)).rows, fn => pg.transaction(tx => fn(async (c, p) => (await tx.query(c, p)).rows)));
  const app = criarApp({ db: banco, relogio: () => s.agora, codigo: "codigo-teste", realtime: { jwk, publica: "publica", url: "https://x.supabase.co" } });
  const cliente = () => {
    let ck = "";
    return async (m, u, b) => {
      const r = await app.atender(new Request("https://x.supabase.co/transporte" + u, { method: m, headers: { "Content-Type": "application/json", ...(ck && { "x-sessao": ck }) }, body: b && JSON.stringify(b) }));
      ck = r.headers.get("x-sessao") ?? ck;
      return { s: r.status, j: await r.json() };
    };
  };
  const adm = cliente();
  ok(await adm("POST", "/api/configurar", { codigo: "codigo-teste", nome: "Adm", cpf: CPF[0], senha: "senha-bem-longa" }));
  const novo = async (nome, cpf, papel = "aluno") => {
    const { id, pin } = ok(await adm("POST", "/api/admin/pessoas", { papel, nome, cpf, tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Manhã", "Noite"] })), c = cliente();
    ok(await c("POST", "/api/entrar", { cpf, senha: pin }));
    ok(await c("POST", "/api/trocar-pin", { novo: "739251", ciente: true }));
    return Object.assign(c, { id, entrar: async () => ok(await c("POST", "/api/entrar", { cpf, senha: "739251" })) });
  };
  const sinais = async () => (await pg.query("SELECT topic, payload, private FROM realtime.messages ORDER BY id")).rows;
  const linha = async () => (await pg.query("SELECT * FROM transporte.rastreamento_viagens ORDER BY iniciada_em DESC LIMIT 1")).rows[0];
  return { s, app, adm, novo, cliente, sinais, linha, publica: par.publicKey };
}
const VIAGEM = { turno: "Manhã", dir: "volta" };
const programar = (a, dia, o = {}) => a("POST", "/api/programar", { dias: [dia], op: 0, ida: "Manhã", volta: "Noite", ...o });

test("viagem completa: início, posição a cada 30 segundos e encerramento", async () => {
  const { s, novo, sinais, linha } = await montar("2026-12-21T06:00:00-03:00"), m = await novo("Moto", CPF[1], "motorista");
  assert.deepEqual(ok(await m("GET", "/api/rastreio")).viagens.map(x => x.turno + " " + x.dir), ["Manhã volta", "Tarde volta", "Noite volta"]);
  const v = ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() }));
  assert.equal(v.status, "ativa"); assert.equal(v.em, s.agora);
  s.agora += 10e3;
  assert.equal(ok(await m("POST", "/api/rastreio/posicao", { id: v.id, pos: pos({ lat: -5.9 }) })).repetida, true, "antes da hora não grava");
  assert.equal((await linha()).latitude, -5.985);
  s.agora += 20e3;
  assert.equal(ok(await m("POST", "/api/rastreio/posicao", { id: v.id, pos: pos({ lat: -5.9 }) })).em, s.agora);
  assert.equal(Number((await pg.query("SELECT count(*) n FROM transporte.rastreamento_viagens")).rows[0].n), 1, "sem histórico");
  assert.equal(ok(await m("POST", "/api/rastreio/encerrar", { id: v.id })).status, "encerrada");
  const l = await linha();
  assert.deepEqual([l.latitude, l.longitude, l.precisao, l.velocidade, l.direcao], [null, null, null, null, null], "posição apagada");
  s.agora += 60e3;
  assert.equal((await m("POST", "/api/rastreio/posicao", { id: v.id, pos: pos() })).s, 409, "encerrada não recebe posição");
  const x = await sinais();
  assert.deepEqual(x.map(y => y.payload.status), ["ativa", "ativa", "encerrada"]);
  assert.ok(x.every(y => y.private && y.topic === "viagem:2026-12-21:Manhã:volta"));
  assert.ok(!JSON.stringify(x).includes("motorista_id"));
});

test("coordenadas são conferidas no servidor", async () => {
  const { novo } = await montar(), m = await novo("Moto", CPF[1], "motorista");
  for (const p of [undefined, {}, pos({ lat: 91 }), pos({ lon: -181 }), pos({ lat: "1" }), pos({ lat: 0, lon: 0 }), pos({ lat: null }), pos({ precisao: 5000 }), pos({ idade: 60000 }), pos({ idade: -5 })])
    assert.ok([400, 422].includes((await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: p })).s), JSON.stringify(p));
  assert.equal((await m("POST", "/api/rastreio/iniciar", { turno: "Outro", dir: "volta", pos: pos() })).s, 400);
  const ida = await m("POST", "/api/rastreio/iniciar", { turno: "Manhã", dir: "ida", pos: pos() });
  assert.deepEqual([ida.s, ida.j.erro], [400, "O rastreamento funciona só nas voltas."]);
  assert.equal(ok(await m("GET", "/api/rastreio")).minha, null, "nada foi criado");
});

test("uma viagem ativa por ônibus e por motorista, inclusive ao mesmo tempo", async () => {
  const { novo } = await montar(), m = await novo("Moto", CPF[1], "motorista"), n = await novo("Nara", CPF[2], "motorista");
  const r = await Promise.all([m, n].map(x => x("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() })));
  assert.deepEqual(r.map(x => x.s).sort(), [200, 409]);
  const [dono, outro] = r[0].s === 200 ? [m, n] : [n, m], v = r.find(x => x.s === 200).j;
  assert.match((await dono("POST", "/api/rastreio/iniciar", { turno: "Noite", dir: "volta", pos: pos() })).j.erro, /já tem um rastreamento/);
  assert.equal((await outro("POST", "/api/rastreio/posicao", { id: v.id, pos: pos() })).s, 403, "outro motorista não envia");
  assert.equal((await outro("POST", "/api/rastreio/encerrar", { id: v.id })).s, 403, "outro motorista não encerra");
  assert.equal((await outro("POST", "/api/rastreio/posicao", { id: "x' OR 1=1", pos: pos() })).s, 404);
  ok(await dono("POST", "/api/rastreio/encerrar", { id: v.id }));
  ok(await outro("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() }));
  await assert.rejects(pg.query("UPDATE transporte.rastreamento_viagens SET status='ativa' WHERE id=$1", [v.id]), /encerrada/, "nem direto no banco");
});

test("quem pode ver: só quem está na lista da viagem, e a administração", async () => {
  const { s, adm, novo, cliente } = await montar("2026-12-20T09:00:00-03:00");
  const m = await novo("Moto", CPF[1], "motorista"), a = await novo("Ana", CPF[2]), b = await novo("Bia", CPF[3]);
  ok(await programar(a, "2026-12-21", { op: 2, volta: "Manhã" }));
  ok(await programar(b, "2026-12-21", { op: 2, volta: "Noite" }));
  s.agora = Date.parse("2026-12-21T06:00:00-03:00");
  await m.entrar(); ok(await adm("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" }));
  const v = ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() }));
  const da = ok(await a("GET", "/api/onibus"));
  assert.equal(da.viagem.lat, -5.985); assert.equal(da.passe.canal, "viagem:2026-12-21:Manhã:volta");
  const db = ok(await b("GET", "/api/onibus"));
  assert.equal(db.viagem, null, "Bia está em outra viagem"); assert.equal(db.passe.canal, "viagem:2026-12-21:Noite:volta");
  assert.equal((await b("GET", "/api/onibus?viagem=2026-12-21.Manhã.volta")).s, 403);
  assert.equal(ok(await adm("GET", "/api/onibus")).viagem.id, v.id);
  assert.equal((await cliente()("GET", "/api/onibus")).s, 401);
  assert.equal((await cliente()("POST", "/api/rastreio/posicao", { id: v.id, pos: pos() })).s, 401);
  for (const u of ["iniciar", "posicao", "encerrar"]) assert.equal((await a("POST", "/api/rastreio/" + u, { id: v.id, ...VIAGEM, pos: pos() })).s, 403, "aluno: " + u);
  assert.equal((await m("GET", "/api/onibus")).s, 403);
  ok(await adm("POST", "/api/rastreio/encerrar", { id: v.id }));
  const f = ok(await a("GET", "/api/onibus"));
  assert.deepEqual([f.viagem.status, f.viagem.lat], ["encerrada", null]);
});

test("início da rota avisa uma vez só quem está na viagem, no sistema e no celular", async () => {
  const { s, novo } = await montar("2026-12-20T09:00:00-03:00"), saidas = [], real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { saidas.push([u, o]); return new Response(null, { status: 201 }); };
  try {
    const m = await novo("Moto", CPF[1], "motorista"), a = await novo("Ana", CPF[2]), b = await novo("Bia", CPF[3]), c = await novo("Caio", CPF[4]);
    ok(await programar(a, "2026-12-21", { volta: "Manhã" })); ok(await programar(b, "2026-12-21", { op: 2, volta: "Noite" })); ok(await programar(c, "2026-12-21", { op: 3 }));
    for (const [x, n] of [[a, "ana"], [b, "bia"], [c, "caio"]]) ok(await x("POST", "/api/push", { endpoint: "https://fcm.googleapis.com/fcm/send/" + n }));
    s.agora = Date.parse("2026-12-21T06:05:00-03:00"); await m.entrar();
    const saiu = async x => ok(await x("GET", "/api/avisos")).filter(n => n.titulo === "Seu ônibus saiu"), espera = () => new Promise(r => setTimeout(r, 150));
    assert.notEqual((await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos({ lat: 91 }) })).s, 200);
    assert.equal((await saiu(a)).length, 0, "início recusado não avisa");
    const v = ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() })); await espera();
    const l = await saiu(a);
    assert.equal(l.length, 1); assert.equal(l[0].corpo, "A volta da manhã começou às 06:05. Acompanhe no mapa."); assert.equal(l[0].usuario, a.id);
    assert.deepEqual([(await saiu(b)).length, (await saiu(c)).length], [0, 0], "outra viagem e quem não vai");
    assert.deepEqual(saidas.map(x => x[0]), ["https://fcm.googleapis.com/fcm/send/ana"]);
    assert.equal(saidas[0][1].headers.Urgency, "high"); assert.equal(saidas[0][1].body, undefined, "nenhum dado pessoal vai no envio");
    ok(await m("POST", "/api/rastreio/encerrar", { id: v.id })); ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() })); await espera();
    assert.equal((await saiu(a)).length, 1); assert.equal(saidas.length, 1, "reiniciar não repete");
  } finally { globalThis.fetch = real; }
});

test("volta que passa da meia-noite continua visível até encerrar", async () => {
  const { s, novo } = await montar("2026-12-21T09:00:00-03:00"), m = await novo("Moto", CPF[1], "motorista"), a = await novo("Ana", CPF[2]);
  ok(await programar(a, "2026-12-22"));
  s.agora = Date.parse("2026-12-22T23:50:00-03:00");
  await m.entrar();
  const v = ok(await m("POST", "/api/rastreio/iniciar", { turno: "Noite", dir: "volta", pos: pos() }));
  s.agora = Date.parse("2026-12-23T00:10:00-03:00");
  ok(await m("POST", "/api/rastreio/posicao", { id: v.id, pos: pos() }));
  assert.equal(ok(await a("GET", "/api/onibus")).viagem.id, v.id);
  ok(await m("POST", "/api/rastreio/encerrar", { id: v.id }));
  assert.equal(ok(await a("GET", "/api/onibus")).viagem, null);
});

test("abandono, falha curta de sinal e limpeza", async () => {
  const { s, app, adm, novo, linha, sinais } = await montar(), m = await novo("Moto", CPF[1], "motorista");
  const v = ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() }));
  s.agora += 14 * 60e3;
  const chave = (await pg.query("SELECT valor FROM transporte.config WHERE chave='rotina'")).rows[0].valor;
  const rotina = async () => assert.equal((await app.atender(new Request("https://x.supabase.co/transporte/api/rotina", { method: "POST", headers: { "x-rotina": chave } }))).status, 200);
  await rotina();
  assert.equal((await linha()).status, "ativa", "falha temporária não encerra");
  ok(await m("POST", "/api/rastreio/posicao", { id: v.id, pos: pos() }));
  s.agora += 16 * 60e3; await rotina();
  assert.equal((await linha()).status, "encerrada"); assert.match((await linha()).motivo, /sem atualização por 15 minutos/); assert.equal((await linha()).latitude, null);
  assert.equal((await sinais()).at(-1).payload.status, "encerrada", "o aluno é avisado");
  assert.equal((await m("POST", "/api/rastreio/posicao", { id: v.id, pos: pos() })).s, 409);
  s.agora += 31 * 864e5; await rotina();
  assert.equal(await linha(), undefined, "registro antigo apagado");
  // Tolerância configurável (a sessão da administração já venceu: grava direto e confere a leitura).
  await pg.query("INSERT INTO transporte.config VALUES('geral','{\"toleranciaRastreio\":60}') ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor");
  ok(await adm("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" }));
  assert.equal(ok(await adm("GET", "/api/admin/config")).toleranciaRastreio, 60);
});

test("passe do Realtime: assinatura, prazo e RLS do canal", async () => {
  const { s, novo, publica } = await montar("2026-12-20T09:00:00-03:00"), a = await novo("Ana", CPF[2]);
  ok(await programar(a, "2026-12-21", { op: 2, volta: "Manhã" }));
  s.agora = Date.parse("2026-12-21T06:00:00-03:00");
  const { passe } = ok(await a("GET", "/api/onibus")), [c, d, f] = passe.token.split("."), ler = x => JSON.parse(Buffer.from(x, "base64url"));
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publica, Buffer.from(f, "base64url"), Buffer.from(c + "." + d)));
  assert.deepEqual(ler(c), { alg: "ES256", typ: "JWT", kid: "chave-1" });
  assert.equal(ler(d).exp - ler(d).iat, 600); assert.equal(ler(d).role, "authenticated");
  assert.ok(!JSON.stringify(passe).includes('"d"'), "a chave secreta não sai do servidor");
  await pg.query("SELECT realtime.send('{}','posicao','viagem:2026-12-21:Manhã:volta',true)");
  const ver = (canal, token) => pg.transaction(async tx => {
    await tx.query("SELECT set_config('request.jwt.claims',$1,true), set_config('realtime.topic',$2,true)", [token, canal]);
    await tx.exec("SET LOCAL ROLE authenticated");
    return (await tx.query("SELECT * FROM realtime.messages")).rows.length;
  });
  const meu = JSON.stringify(ler(d));
  assert.equal(await ver(passe.canal, meu), 1, "recebe o próprio canal");
  assert.equal(await ver("viagem:2026-12-21:Noite:volta", meu), 0, "não entra no canal de outra viagem");
  assert.equal(await ver(passe.canal, '{"role":"authenticated"}'), 0, "sem canal no passe, nada");
  const comoAluno = q => pg.transaction(async tx => {
    await tx.query("SELECT set_config('request.jwt.claims',$1,true), set_config('realtime.topic',$2,true)", [meu, passe.canal]);
    await tx.exec("SET LOCAL ROLE authenticated"); await tx.query(q);
  });
  await assert.rejects(comoAluno("INSERT INTO realtime.messages(topic,extension) VALUES('viagem:2026-12-21:Manhã:volta','broadcast')"), /row-level security/, "aluno não publica posição");
  await assert.rejects(comoAluno("SELECT * FROM transporte.rastreamento_viagens"), /permission denied/, "tabela fechada");
});

test("ajuste da tolerância é validado e os dados do motorista podem ser baixados", async () => {
  const { adm, novo } = await montar(), m = await novo("Moto", CPF[1], "motorista"), c = ok(await adm("GET", "/api/admin/config"));
  const n = { ...c, responsavel: "Setor", contato: "x" };
  assert.equal((await adm("PUT", "/api/admin/config", { ...n, toleranciaRastreio: 1 })).s, 400);
  ok(await adm("PUT", "/api/admin/config", { ...n, toleranciaRastreio: 30 }));
  assert.equal(ok(await adm("GET", "/api/admin/config")).toleranciaRastreio, 30);
  ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() }));
  assert.equal(ok(await m("GET", "/api/meus-dados")).rastreamentos.length, 1);
});

test("registros antigos do rastreamento recebem os nomes novos e a trava continua", async () => {
  await pg.exec("DROP SCHEMA IF EXISTS transporte CASCADE;" + sql("20261228120000_inicial.sql") + sql("20261228130000_rastreamento.sql"));
  await pg.exec(`INSERT INTO transporte.usuarios(papel,nome,cpf,hash,criado_em) VALUES('motorista','Moto','1','x','2026-12-01');
    INSERT INTO transporte.rastreamento_viagens(motorista_id,dia,turno,dir,status,iniciada_em,atualizado_em,encerrada_em) VALUES(1,'2026-12-20','Noturno','ida','encerrada',now(),now(),now());
    INSERT INTO transporte.rastreamento_viagens(motorista_id,dia,turno,dir,latitude,longitude,iniciada_em,atualizado_em) VALUES(1,'2026-12-21','Matutino','volta',-5.9,-35.5,now(),now());`);
  await pg.exec(sql("20261229120000_turnos.sql"));
  assert.deepEqual((await pg.query("SELECT turno,status FROM transporte.rastreamento_viagens ORDER BY dia")).rows, [{ turno: "Noite", status: "encerrada" }, { turno: "Manhã", status: "ativa" }]);
  await assert.rejects(pg.query("UPDATE transporte.rastreamento_viagens SET turno='Tarde' WHERE status='ativa'"), /não pode mudar/);
  await assert.rejects(pg.query("INSERT INTO transporte.rastreamento_viagens(motorista_id,dia,turno,dir,latitude,longitude,iniciada_em,atualizado_em) VALUES(1,'2026-12-22','Matutino','volta',1,1,now(),now())"), /turno_check/);
});

test("desconectar todos não derruba o motorista que está transmitindo", async () => {
  const { adm, novo } = await montar(), m = await novo("Moto", CPF[1], "motorista"), p = await novo("Parado", CPF[2], "motorista"), a = await novo("Ana", CPF[3]), eu = async x => ok(await x("GET", "/api/estado")).eu;
  const v = ok(await m("POST", "/api/rastreio/iniciar", { ...VIAGEM, pos: pos() }));
  assert.equal(ok(await adm("POST", "/api/admin/desconectar", {})).pessoas, 2);
  assert.ok(await eu(m)); assert.equal(await eu(p), null); assert.equal(await eu(a), null); assert.ok(await eu(adm));
  ok(await m("POST", "/api/rastreio/encerrar", { id: v.id }));
  assert.equal(ok(await adm("POST", "/api/admin/desconectar", {})).pessoas, 1); assert.equal(await eu(m), null);
});
