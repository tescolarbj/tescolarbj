import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { criarBanco, CONFIG_PADRAO } from "../supabase/functions/transporte/banco.js";
import { criarApp } from "../supabase/functions/transporte/app.js";
import { cpfValido, feriado, limite } from "../supabase/functions/transporte/regras.js";
import { endpointValido } from "../supabase/functions/transporte/push.js";

const CPF = ["52998224725", "11144477735", "12345678909", "98765432100"];
const ESQUEMA = readFileSync(new URL("../supabase/migrations/20261228120000_inicial.sql", import.meta.url), "utf8") + ["20261228130000_rastreamento", "20261229120000_turnos"].map(n => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), "utf8")).join("");
const pg = new PGlite();
test.after(() => pg.close());
// Nenhum aviso sai de verdade durante os testes.
const saidas = [], fetchReal = globalThis.fetch;
globalThis.fetch = async (u, o) => /^https:/.test(u) ? (saidas.push([String(u), o]), new Response(null, { status: 201 })) : fetchReal(u, o);

async function montar(t, quando = "2026-12-21T09:00:00-03:00") {
  await pg.exec("DROP SCHEMA IF EXISTS transporte CASCADE;" + ESQUEMA);
  const s = { agora: Date.parse(quando) };
  const banco = criarBanco(async (c, p) => (await pg.query(c, p)).rows, fn => pg.transaction(tx => fn(async (c, p) => (await tx.query(c, p)).rows)));
  const db = { prepare: c => ({ get: (...p) => banco.um(c, ...p), run: (...p) => banco.run(c, ...p) }), exec: c => banco.q(c) };
  const app = criarApp({ db: banco, relogio: () => s.agora, codigo: "codigo-teste", site: "https://exemplo.github.io/transporte" });
  const cliente = () => {
    let ck = "";
    return async (m, u, b, extra = {}) => {
      const r = await app.atender(new Request("https://x.supabase.co/transporte" + u, { method: m, headers: { "Content-Type": "application/json", ...(ck && { "x-sessao": ck }), ...extra }, body: b && JSON.stringify(b) }));
      const sc = r.headers.get("x-sessao");
      if (sc !== null) ck = sc;
      const x = await r.text();
      let j; try { j = JSON.parse(x); } catch { j = x; }
      return { s: r.status, j, r };
    };
  };
  const adm = cliente();
  assert.equal((await adm("POST", "/api/configurar", { codigo: "codigo-teste", nome: "Adm", cpf: CPF[0], senha: "senha-bem-longa" })).s, 200);
  const novo = async (nome, cpf, periodos = ["Manhã", "Noite"], papel = "aluno") => {
    const r = await adm("POST", "/api/admin/pessoas", { papel, nome, cpf, tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos });
    assert.equal(r.s, 200, r.j.erro);
    const c = cliente();
    assert.equal((await c("POST", "/api/entrar", { cpf, senha: r.j.pin ?? cpf.slice(0, 6) })).s, 200);
    assert.equal((await c("GET", "/api/avisos")).s, 403, "obriga a trocar o PIN");
    assert.equal((await c("POST", "/api/trocar-pin", { novo: "739251", ciente: true })).s, 200);
    return Object.assign(c, { id: r.j.id });
  };
  const conta = async (dia, turno = "Manhã", dir = "ida") => (await adm("GET", "/api/admin/dia?dia=" + dia)).j.viagens[turno][dir].length;
  const entrarAdm = async () => assert.equal((await adm("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" })).s, 200);
  return { s, db, app, adm, novo, conta, cliente, entrarAdm };
}
const prog = (dias, o = {}) => ({ dias, op: 0, ida: "Manhã", volta: "Noite", ...o });
const ok = r => assert.equal(r.s, 200, JSON.stringify(r.j));

test("regras básicas", () => {
  assert.ok(CPF.every(cpfValido));
  assert.ok(!cpfValido("11111111111") && !cpfValido("52998224724"));
  assert.equal(feriado("2027-03-26"), "Sexta-feira Santa");
  assert.equal(feriado("2026-12-24"), null);
  assert.equal(limite("2027-01-01", "Manhã", "ida", CONFIG_PADRAO.prazos), "2026-12-31T18:00");
  assert.ok(endpointValido("https://fcm.googleapis.com/fcm/send/x"));
  assert.ok(!endpointValido("https://127.0.0.1/x") && !endpointValido("https://fcm.googleapis.com.mau.com/x"));
});

test("aluno e administração veem o mesmo", async t => {
  const { adm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]);
  let d = (await adm("GET", "/api/admin/dia?dia=2026-12-23")).j;
  assert.equal(d.naoInformados.length, 1);
  ok(await a("POST", "/api/programar", prog(["2026-12-23"], { repetir: "semana", ate: "2027-06-30" })));
  assert.equal(await conta("2026-12-23"), 1);
  assert.equal(await conta("2026-12-30"), 1, "repetição contada");
  assert.equal(await conta("2026-12-30", "Noite", "volta"), 1, "turno da volta preservado");
  assert.equal(await conta("2026-12-24"), 0);
  ok(await a("POST", "/api/programar", { dias: ["2026-12-30"], op: 3 }));
  assert.equal(await conta("2026-12-30"), 0, "cancelamento chega à administração");
  ok(await a("POST", "/api/desfazer", { dias: ["2026-12-30"] }));
  assert.equal(await conta("2026-12-30"), 1, "desfazer volta para a repetição");
  const m = (await adm("GET", "/api/admin/uso?de=2026-12-01&ate=2026-12-31")).j;
  assert.deepEqual([m.porTurno.Manhã.ida, m.porTurno.Noite.volta], [2, 2]);
  assert.match((await adm("GET", "/api/admin/uso.csv?de=2026-12-01&ate=2026-12-31")).j, /"Ana";"UFRN";"Aluno";"2";"2"/);
});

test("administração inclui o aluno depois do prazo", async t => {
  const { s, adm, novo, conta } = await montar(t, "2026-12-21T14:20:00-03:00"), a = await novo("Ana", CPF[1]), D = "2026-12-21";
  const inc = (o, quem = adm) => quem("POST", "/api/admin/incluir", { id: a.id, dia: D, ...o });
  assert.equal((await a("POST", "/api/programar", prog([D], { ida: "Noite" }))).s, 409, "o aluno não consegue");
  assert.equal((await inc({ ida: "Noite" }, a)).s, 403, "só a administração inclui");
  assert.equal((await inc({})).s, 400);
  assert.equal((await inc({ ida: "Tarde" })).s, 400, "turno fora do cadastro");
  assert.equal((await inc({ ida: "Noite", dia: "2026-12-18" })).s, 400, "passado");
  assert.equal((await inc({ ida: "Noite", dia: "2026-12-25" })).s, 409, "feriado");
  ok(await inc({ ida: "Noite" }));
  assert.deepEqual([await conta(D, "Noite"), await conta(D, "Noite", "volta")], [1, 0]);
  ok(await inc({ volta: "Noite" }));
  assert.deepEqual([await conta(D, "Noite"), await conta(D, "Noite", "volta")], [1, 1], "mantém a ida");
  assert.equal((await a("GET", "/api/inicio")).j.hoje.op, 0);
  const av = (await a("GET", "/api/avisos")).j[0];
  assert.equal(av.titulo, "Viagem incluída pela administração"); assert.match(av.corpo, /21\/12\/2026: volta, Noite/);
  assert.ok((await adm("GET", "/api/admin/auditoria")).j.some(x => x.acao === "Incluiu na viagem"));
  const r = await adm("POST", "/api/admin/pessoas", { papel: "aluno", nome: "Ana", cpf: CPF[1], tel: "84999990000", instituicao: "IFRN", categoria: "Aluno", periodos: ["Noite"] });
  assert.equal((await inc({ id: r.j.id, ida: "Noite" })).s, 409, "não duplica a pessoa na mesma viagem");
  ok(await adm("POST", `/api/admin/pessoas/${a.id}/renovar`, { ate: "2026-12-22" }));
  assert.equal((await inc({ ida: "Noite", dia: "2026-12-23" })).s, 409, "cadastro vencido na data");
  ok(await adm("POST", `/api/admin/pessoas/${a.id}/ativo`, { ativo: false }));
  assert.equal((await inc({ ida: "Manhã" })).s, 409, "desativado");
});

test("encerrar uma repetição não afeta as outras nem o passado", async t => {
  const { s, adm, entrarAdm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]);
  ok(await a("POST", "/api/programar", prog(["2026-12-22"], { repetir: "todos", ate: "2027-02-26" })));
  ok(await a("POST", "/api/programar", prog(["2026-12-28"], { op: 3, repetir: "semana", ate: "2027-02-26" })));
  assert.equal(await conta("2027-01-04"), 0);
  s.agora = Date.parse("2026-12-29T09:00:00-03:00");
  assert.equal((await adm("GET", "/api/admin/pessoas")).s, 401, "sessão da administração expira");
  await entrarAdm();
  const dia = (await a("GET", "/api/agenda?mes=2027-01")).j.find(d => d.dia === "2027-01-04");
  assert.equal(dia.repeticoes.length, 2);
  ok(await a("POST", "/api/encerrar", { id: dia.repeticoes[1].id, dia: "2027-01-04" }));
  assert.equal(await conta("2027-01-04"), 1);
  assert.equal(await conta("2027-01-05"), 1);
  ok(await a("POST", "/api/encerrar", { id: dia.repeticoes[0].id, dia: "2027-01-04" }));
  assert.equal(await conta("2027-01-05"), 0);
  assert.equal(await conta("2026-12-23"), 1, "histórico mantido");
});

test("prazos valem no servidor", async t => {
  const { s, adm, novo, conta } = await montar(t, "2026-12-21T17:59:00-03:00"), a = await novo("Ana", CPF[1]);
  ok(await a("POST", "/api/programar", prog(["2026-12-22"], { op: 1 })));
  s.agora += 60e3;
  let r = await a("POST", "/api/programar", { dias: ["2026-12-22"], op: 3 });
  assert.equal(r.s, 409);
  assert.match(r.j.erro, /21\/12\/2026 às 18:00/);
  assert.equal(await conta("2026-12-22"), 1, "nada mudou");
  ok(await a("POST", "/api/programar", prog(["2026-12-22"])));
  assert.equal(await conta("2026-12-22", "Noite", "volta"), 1, "volta noturna ainda no prazo");
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-23"], { repetir: "todos", ate: "2026-12-22" }))).s, 400);
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-18"]))).s, 400);
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-25"]))).s, 400);
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-23"], { ida: "Tarde" }))).s, 400);
  const cfg = (await adm("GET", "/api/admin/config")).j;
  Object.assign(cfg, { responsavel: "X", contato: "Y" });
  cfg.prazos.Manhã.ida.hora = "20:00";
  ok(await adm("PUT", "/api/admin/config", cfg));
  assert.equal((await adm("GET", "/api/admin/config")).j.prazos.Manhã.ida.hora, "20:00");
  ok(await a("POST", "/api/desfazer", { dias: ["2026-12-22"] }));
});

test("não há limite de passageiros", async t => {
  const { db, adm, novo } = await montar(t), a = await novo("Ana", CPF[1]), b = await novo("Bia", CPF[2]);
  // Um limite gravado por versão antiga é ignorado e some ao salvar os ajustes.
  const cfg = (await adm("GET", "/api/admin/config")).j, gravado = async () => (await db.prepare("SELECT valor FROM config WHERE chave='geral'").get()).valor;
  await db.prepare("INSERT INTO config(chave,valor) VALUES('geral',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor").run(JSON.stringify({ ...cfg, vagas: { Manhã: { ida: 1, volta: 1 } } }));
  ok(await a("POST", "/api/programar", prog(["2027-01-06"])));
  ok(await b("POST", "/api/programar", prog(["2027-01-06"])));
  const d = (await adm("GET", "/api/admin/dia?dia=2027-01-06")).j;
  assert.equal(d.viagens.Manhã.ida.length, 2);
  assert.equal("vagas" in d || "vagas" in (await adm("GET", "/api/admin/config")).j, false);
  ok(await adm("PUT", "/api/admin/config", { ...cfg, responsavel: "X", contato: "Y" }));
  assert.doesNotMatch(await gravado(), /vagas/);
});

test("bloqueio tira da lista, avisa e devolve", async t => {
  const { adm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]), b = await novo("Bia", CPF[2]);
  ok(await a("POST", "/api/programar", prog(["2026-12-28"])));
  assert.equal((await adm("POST", "/api/admin/bloqueios", { de: "2026-12-28", ate: "2027-01-10", motivo: "Recesso" })).j.avisados, 2, "avisa também quem não programou");
  assert.equal(await conta("2026-12-28"), 0);
  assert.equal((await a("GET", "/api/avisos")).j[0].titulo, "Sem transporte");
  assert.equal((await b("GET", "/api/avisos")).j.length, 1);
  assert.equal((await adm("POST", "/api/admin/bloqueios", { de: "2027-01-16", ate: "2027-01-17", motivo: "x" })).j.avisados, 0, "fim de semana não gera aviso");
  ok(await adm("DELETE", "/api/admin/bloqueios/2"));
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-29"]))).s, 400);
  const l = (await adm("GET", "/api/admin/bloqueios")).j;
  assert.equal(l.length, 1);
  ok(await adm("DELETE", "/api/admin/bloqueios/" + l[0].id));
  assert.equal(await conta("2026-12-28"), 1);
});

test("datas anuais e feriados alterados", async t => {
  const { s, adm, entrarAdm, novo } = await montar(t), a = await novo("Ana", CPF[1]);
  const fer = async nome => (await adm("GET", "/api/admin/feriados")).j.find(o => o.nome === nome), dia = async d => (await a("GET", "/api/agenda?mes=" + d.slice(0, 7))).j.find(x => x.dia === d);
  const mudar = async (nome, o) => { const f = await fer(nome); return adm("PUT", "/api/admin/feriados", { chave: f.chave, ano: f.ano, nome, de: f.de, ate: f.ate, ativo: true, todos: false, ...o }); };
  const ultimo = async () => (await a("GET", "/api/avisos")).j[0];
  // Anual criado pela administração
  assert.equal((await adm("POST", "/api/admin/bloqueios", { de: "2027-01-06", motivo: "Padroeiro", anual: true })).j.avisados, 1);
  assert.equal((await ultimo()).corpo, "Não haverá ônibus em 06/01/2027: Padroeiro.");
  for (const d of ["2027-01-06", "2028-01-06", "2031-01-06"]) assert.equal((await dia(d)).motivo, "Padroeiro", d);
  assert.equal((await dia("2026-01-06")).motivo, undefined, "não vale para trás");
  assert.equal((await a("GET", "/api/bloqueios")).j[0].motivo, "Padroeiro");
  assert.equal((await adm("POST", "/api/admin/bloqueios", { de: "2027-01-06", motivo: "x", anual: true })).s, 409);
  ok(await adm("POST", "/api/admin/bloqueios", { de: "2027-01-07", motivo: "Obra" }));
  assert.equal((await dia("2028-01-07")).motivo, undefined, "bloqueio comum não se repete");
  assert.equal((await a("POST", "/api/programar", prog(["2027-01-06"]))).s, 400);
  // Fim de semana não informa o feriado
  assert.equal((await dia("2027-10-03")).motivo, "Fim de semana");
  assert.equal((await dia("2027-05-01")).motivo, "Fim de semana");
  // Só um ano
  assert.equal((await mudar("Tiradentes", { de: "2027-04-22", ate: "2027-04-22" })).j.avisados, 1);
  assert.equal((await ultimo()).titulo, "Data sem transporte mudou");
  assert.deepEqual([(await dia("2027-04-21")).motivo, (await dia("2027-04-22")).motivo, (await dia("2028-04-21")).motivo, (await dia("2028-04-24")).motivo], [undefined, "Tiradentes", "Tiradentes", undefined]);
  // Todos os anos
  ok(await mudar("Finados", { ativo: false, todos: true }));
  assert.equal((await ultimo()).titulo, "Haverá transporte");
  assert.deepEqual([(await dia("2026-11-02")).motivo, (await dia("2027-11-02")).motivo, (await dia("2028-11-02")).motivo], ["Finados", undefined, undefined], "o passado não muda");
  ok(await mudar("Finados", { todos: true }));
  assert.equal((await dia("2028-11-02")).motivo, "Finados", "dá para voltar atrás");
  // Sexta-feira Santa continua móvel
  assert.equal((await mudar("Sexta-feira Santa", { de: "2027-03-25", ate: "2027-03-25", todos: true })).s, 400);
  ok(await mudar("Sexta-feira Santa", { ativo: false }));
  assert.deepEqual([(await dia("2027-03-26")).motivo, (await dia("2028-04-14")).motivo], [undefined, "Sexta-feira Santa"]);
  // Remover só um ano e depois de vez
  ok(await mudar("Padroeiro", { ativo: false }));
  assert.deepEqual([(await dia("2027-01-06")).motivo, (await dia("2028-01-06")).motivo], [undefined, "Padroeiro"]);
  ok(await mudar("Padroeiro", { ativo: false, todos: true }));
  assert.equal((await dia("2028-01-06")).motivo, undefined);
  assert.equal(await fer("Padroeiro"), undefined, "sai da lista");
  // Período que atravessa o ano e 29 de fevereiro
  ok(await adm("POST", "/api/admin/bloqueios", { de: "2027-12-20", ate: "2028-01-07", motivo: "Recesso", anual: true }));
  for (const d of ["2027-12-21", "2028-01-05", "2029-01-04"]) assert.equal((await dia(d)).motivo, "Recesso", d);
  s.agora = Date.parse("2028-01-10T09:00:00-03:00"); await entrarAdm();
  ok(await adm("POST", "/api/admin/bloqueios", { de: "2028-02-29", motivo: "Dia extra", anual: true }));
  assert.ok(await a("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" }));
  assert.deepEqual([(await dia("2028-02-29")).motivo, (await dia("2029-02-28")).motivo, (await dia("2029-03-01")).motivo], ["Dia extra", undefined, undefined]);
  // Permissões e pergunta obrigatória
  assert.equal((await mudar("Natal", { todos: undefined })).s, 400);
  assert.equal((await mudar("Natal", { ano: 2020 })).s, 409);
  assert.equal((await adm("PUT", "/api/admin/feriados", { chave: "zz", ano: 2028 })).s, 404);
  assert.equal((await a("PUT", "/api/admin/feriados", { chave: "12-25" })).s, 403);
});

test("números do painel e do relatório", async t => {
  const { s, adm, entrarAdm, novo } = await montar(t), a = await novo("Ana", CPF[1]), b = await novo("Bia", CPF[2]);
  ok(await a("POST", "/api/programar", prog(["2026-12-22"], { repetir: "todos", ate: "2027-01-08" })));
  ok(await b("POST", "/api/programar", prog(["2026-12-23"], { op: 1 })));
  s.agora = Date.parse("2026-12-22T08:00:00-03:00"); await entrarAdm();
  ok(await adm("POST", "/api/embarque", { dia: "2026-12-22", dir: "ida", id: a.id, embarcou: false }));
  const r = (await adm("GET", "/api/admin/uso?de=2026-12-21&ate=2027-01-10")).j, dia = d => r.dias.find(x => x.dia === d);
  assert.deepEqual([dia("2026-12-22").alunos, dia("2026-12-23").alunos, dia("2026-12-25").motivo, dia("2026-12-26").alunos], [1, 2, "Natal", 0]);
  assert.deepEqual(r.meses, [{ mes: "2026-12", ida: 8, volta: 7 }, { mes: "2027-01", ida: 5, volta: 5 }]);
  assert.deepEqual(r.instituicoes, [{ nome: "UFRN", alunos: 2, ida: 13, volta: 12, embarques: 0, faltas: 1 }]);
  const o = r.porViagem.find(o => o.turno === "Manhã" && o.dir === "ida");
  assert.deepEqual([o.pico, o.diaPico, o.dias], [2, "2026-12-23", 12]);
  assert.equal((await adm("GET", "/api/admin/uso?de=2026-12-21&ate=2026-12-20")).s, 400);
  assert.equal((await adm("GET", "/api/admin/uso?de=2026-01-01&ate=2027-12-20")).s, 400);
  assert.equal((await a("GET", "/api/admin/uso?de=2026-12-21&ate=2026-12-22")).s, 403);
});

test("restaurar uma cópia", async t => {
  const { db, adm, entrarAdm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]);
  ok(await a("POST", "/api/programar", prog(["2026-12-22"])));
  ok(await a("POST", "/api/push", { endpoint: "https://fcm.googleapis.com/fcm/send/x" }));
  const nome = (await adm("POST", "/api/admin/copias")).j[0].nome;
  ok(await a("POST", "/api/programar", { dias: ["2026-12-22"], op: 3 }));
  const b = await novo("Bia", CPF[2]);
  assert.equal(await conta("2026-12-22"), 0);
  const restaurar = (nome, senha) => adm("POST", "/api/admin/copias/restaurar", { nome, senha });
  assert.equal((await restaurar(nome, "errada")).s, 403);
  assert.equal((await restaurar("../transporte.db", "senha-bem-longa")).s, 404);
  assert.equal((await a("POST", "/api/admin/copias/restaurar", { nome })).s, 403);
  ok(await restaurar(nome, "senha-bem-longa"));
  assert.equal((await adm("GET", "/api/admin/pessoas")).s, 401, "todos entram de novo");
  await entrarAdm();
  assert.equal(await conta("2026-12-22"), 1, "a programação voltou");
  assert.deepEqual((await adm("GET", "/api/admin/pessoas")).j.map(p => p.nome), ["Adm", "Ana"]);
  assert.equal((await db.prepare("SELECT usuario FROM inscricoes").get()).usuario, a.id, "aparelho mantido");
  assert.equal((await adm("GET", "/api/admin/auditoria")).j.some(x => x.acao === "Restaurou uma cópia de segurança"), true);
  assert.ok((await novo("Caio", CPF[2])).id > b.id, "número de cadastro não é reaproveitado");
  const antes = (await adm("GET", "/api/admin/copias")).j.find(c => c.tipo === "Antes de uma restauração");
  ok(await restaurar(antes.nome, "senha-bem-longa")); await entrarAdm();
  assert.ok((await adm("GET", "/api/admin/pessoas")).j.some(p => p.nome === "Bia"), "dá para voltar atrás");
  await db.exec("UPDATE copias SET dados='{\"usuarios\":[]}' ");
  const [ruim] = (await adm("GET", "/api/admin/copias")).j;
  assert.equal((await restaurar(ruim.nome, "senha-bem-longa")).s, 409);
  assert.deepEqual((await adm("GET", "/api/admin/copias")).j[0].nome, ruim.nome, "a tentativa que falhou não deixa outra cópia");
  assert.ok((await adm("GET", "/api/admin/pessoas")).j.some(p => p.nome === "Bia"), "nada muda se a cópia estiver ruim");
});

test("edição de bloqueio", async t => {
  const { db, adm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]), titulos = async () => (await a("GET", "/api/avisos")).j.map(x => x.titulo);
  ok(await a("POST", "/api/programar", prog(["2026-12-28"])));
  ok(await adm("POST", "/api/admin/bloqueios", { de: "2026-12-28", ate: "2026-12-30", motivo: "Receso" }));
  const id = (await adm("GET", "/api/admin/bloqueios")).j[0].id, put = b => adm("PUT", "/api/admin/bloqueios/" + id, b);
  assert.equal((await put({ de: "2026-12-28", ate: "2026-12-30", motivo: "Recesso" })).j.avisados, 0, "corrigir o motivo não avisa");
  assert.equal((await a("GET", "/api/bloqueios")).j[0].motivo, "Recesso");
  assert.equal((await put({ de: "2026-12-29", ate: "2026-12-30", motivo: "Recesso" })).j.avisados, 1);
  assert.deepEqual(await titulos(), ["Datas sem transporte mudaram", "Sem transporte"]);
  assert.equal(await conta("2026-12-28"), 1, "o dia liberado volta a valer");
  assert.equal((await put({ de: "2026-12-30", ate: "2026-12-29", motivo: "x" })).s, 400);
  assert.equal((await put({ de: "2020-01-01", ate: "2026-12-30", motivo: "x" })).s, 400);
  assert.equal((await a("PUT", "/api/admin/bloqueios/" + id, { de: "2026-12-29", motivo: "x" })).s, 403);
  assert.equal((await adm("PUT", "/api/admin/bloqueios/999", { de: "2026-12-29", motivo: "x" })).s, 404);
  ok(await adm("POST", "/api/admin/bloqueios", { de: "2027-01-16", ate: "2027-01-17", motivo: "Obra" }));
  const fds = (await adm("GET", "/api/admin/bloqueios")).j.find(b => b.motivo === "Obra").id;
  assert.equal((await adm("PUT", "/api/admin/bloqueios/" + fds, { de: "2027-01-16", ate: "2027-01-18", motivo: "Obra" })).j.avisados, 1, "um só aviso para quem ainda não sabia");
  assert.equal((await titulos())[0], "Sem transporte");
  await db.exec("INSERT INTO bloqueios(id,de,ate,motivo) VALUES(50,'2026-12-01','2026-12-23','Greve'),(51,'2026-11-02','2026-11-03','Antigo')");
  assert.equal((await adm("PUT", "/api/admin/bloqueios/50", { de: "2026-12-02", ate: "2026-12-23", motivo: "Greve" })).s, 400, "já começou: data inicial fixa");
  ok(await adm("PUT", "/api/admin/bloqueios/50", { de: "2026-12-01", ate: "2026-12-24", motivo: "Greve" }));
  assert.equal((await adm("PUT", "/api/admin/bloqueios/51", { de: "2026-12-29", motivo: "x" })).s, 400, "encerrado não muda");
});

test("bloqueio antigo sem aviso e aluno cadastrado depois", async t => {
  const { db, app, adm, novo } = await montar(t), a = await novo("Ana", CPF[1]);
  await db.exec("INSERT INTO bloqueios(de,ate,motivo) VALUES('2026-12-24','2026-12-31','Recesso')");
  await app.rotina(); await app.rotina();
  assert.equal((await a("GET", "/api/avisos")).j.filter(x => x.titulo === "Sem transporte").length, 1);
  assert.equal((await adm("POST", "/api/admin/bloqueios", { de: "2027-01-11", motivo: "Obra" })).j.avisados, 1);
  await app.rotina();
  assert.equal((await a("GET", "/api/avisos")).j.length, 2, "não repete");
  const b = await novo("Bia", CPF[2]);
  assert.equal((await b("GET", "/api/bloqueios")).j.length, 2);
  await app.rotina();
  assert.equal((await b("GET", "/api/avisos")).j.length, 2);
  assert.equal((await a("GET", "/api/avisos")).j.length, 2);
});

test("lembretes uma única vez", async t => {
  const { s, app, novo } = await montar(t, "2026-12-21T09:00:00-03:00"), a = await novo("Ana", CPF[1]);
  await app.rotina();
  assert.equal((await a("GET", "/api/avisos")).j.length, 0);
  s.agora = Date.parse("2026-12-21T16:00:00-03:00");
  await app.rotina(); await app.rotina();
  assert.deepEqual((await a("GET", "/api/avisos")).j.map(x => x.titulo), ["Programe seu transporte"]);
  const n = (await a("GET", "/api/avisos")).j[0];
  assert.deepEqual([n.dia, n.usuario], ["2026-12-22", a.id], "o aviso leva ao dia e ao cadastro certos");
});

test("acesso", async t => {
  const { s, adm, novo, cliente } = await montar(t), a = await novo("Ana", CPF[1]);
  assert.equal((await a("GET", "/api/admin/pessoas")).s, 403);
  assert.equal((await cliente()("GET", "/api/admin/pessoas")).s, 401);
  assert.equal((await cliente()("POST", "/api/configurar", { codigo: "abc" })).s, 409);
  assert.ok(!JSON.stringify((await a("GET", "/api/meus-dados")).j).includes("hash"));
  assert.ok(!JSON.stringify((await adm("GET", "/api/admin/pessoas")).j).includes(CPF[1]), "CPF mascarado");
  const x = cliente();
  const rs = await Promise.all(Array.from({ length: 8 }, () => x("POST", "/api/entrar", { cpf: CPF[1], senha: "000000" })));
  assert.equal(rs.filter(r => r.s === 401).length, 5, "tentativas simultâneas também contam");
  assert.equal((await x("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" })).s, 429);
  s.agora += 16 * 60e3;
  ok(await x("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" }));
  assert.equal((await x("POST", "/api/trocar-pin", { atual: "739251", novo: "123456" })).s, 400);
  ok(await adm("POST", `/api/admin/pessoas/${a.id}/ativo`, { ativo: false }));
  assert.equal((await x("GET", "/api/inicio")).s, 401, "sessão encerrada ao desativar");
  assert.equal((await x("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" })).s, 401);
});

test("motorista, presença, edição e exclusão", async t => {
  const { s, db, adm, entrarAdm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]), m = await novo("Zé", CPF[3], [], "motorista");
  ok(await a("POST", "/api/programar", prog(["2026-12-22"], { repetir: "todos", ate: "2027-01-29" })));
  s.agora = Date.parse("2026-12-22T06:00:00-03:00");
  ok(await m("POST", "/api/entrar", { cpf: CPF[3], senha: "739251" }));
  await entrarAdm();
  const l = (await m("GET", "/api/embarque")).j;
  assert.equal(l.viagens.Manhã.ida[0].embarcou, null);
  assert.ok(!("cpf" in l.viagens.Manhã.ida[0]) && !("naoInformados" in l));
  ok(await m("POST", "/api/embarque", { dia: "2026-12-22", dir: "ida", id: a.id, embarcou: true }));
  assert.equal((await m("POST", "/api/embarque", { dia: "2026-12-23", dir: "ida", id: a.id, embarcou: true })).s, 409);
  assert.equal((await m("GET", "/api/embarque?dia=2026-12-10")).s, 403);
  assert.equal((await adm("GET", "/api/admin/uso?de=2026-12-01&ate=2026-12-31")).j.pessoas[0].embarques, 1);
  s.agora = Date.parse("2026-12-23T06:00:00-03:00");
  await entrarAdm();
  ok(await adm("PUT", `/api/admin/pessoas/${a.id}`, { nome: "Ana B", tel: "84999990000", instituicao: "IFRN", categoria: "Aluno", periodos: ["Tarde"] }));
  assert.equal(await conta("2026-12-28"), 0, "turno retirado sai do futuro");
  assert.equal(await conta("2026-12-22"), 1, "e fica no passado");
  assert.equal((await a("GET", "/api/avisos")).j[0].titulo, "Seu cadastro mudou");
  ok(await adm("DELETE", `/api/admin/pessoas/${a.id}`));
  for (const tab of ["excecoes", "repeticoes", "presencas", "notificacoes", "sessoes"])
    assert.equal((await db.prepare(`SELECT COUNT(*)::int n FROM ${tab} WHERE usuario=?`).get(a.id)).n, 0, tab);
});

test("vários cadastros com o mesmo CPF", async t => {
  const { s, adm, novo, conta, cliente } = await montar(t), a = await novo("Ana", CPF[1]);
  ok(await adm("PUT", "/api/admin/config", { pinInicial: "cpf" }));
  const add = (o = {}) => adm("POST", "/api/admin/pessoas", { papel: "aluno", nome: "Ana", cpf: CPF[1], tel: "84999990000", instituicao: "IFRN", categoria: "Aluno", periodos: ["Manhã", "Tarde"], ...o });
  assert.equal((await add({ instituicao: "UFRN" })).s, 409);
  const r = await add();
  ok(r); assert.equal(r.j.pin, null);
  assert.equal((await add()).s, 409);
  assert.equal((await adm("PUT", "/api/admin/pessoas/" + r.j.id, { nome: "Ana", tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Manhã"] })).s, 409);
  ok(await add({ papel: "motorista" }));
  const adm2 = await add({ papel: "admin" });
  assert.match(adm2.j.pin, /^\d{6}$/); assert.equal(adm2.j.padrao, false, "a administração não usa o padrão");
  let e = (await a("GET", "/api/estado")).j;
  assert.equal(e.perfis.length, 3, "administração fica fora da troca");
  assert.equal((await a("POST", "/api/perfil", { id: adm2.j.id })).s, 404);
  ok(await a("POST", "/api/programar", prog(["2026-12-23"])));
  ok(await a("POST", "/api/perfil", { id: r.j.id }));
  assert.equal((await a("GET", "/api/estado")).j.eu.instituicao, "IFRN");
  const dup = await a("POST", "/api/programar", prog(["2026-12-23"], { volta: "Tarde" }));
  assert.equal(dup.s, 409); assert.match(dup.j.erro, /cadastro UFRN/);
  ok(await a("POST", "/api/programar", prog(["2026-12-23"], { op: 2, volta: "Tarde" })));
  assert.equal(await conta("2026-12-23"), 1);
  assert.equal(await conta("2026-12-23", "Tarde", "volta"), 1);
  assert.equal((await adm("POST", "/api/admin/comunicados", { dest: "Todos", titulo: "Oi", texto: "Olá" })).j.enviados, 1);
  assert.equal((await a("GET", "/api/avisos")).j.length, 1);
  const x = cliente();
  ok(await x("POST", "/api/entrar", { cpf: CPF[1], senha: adm2.j.pin }));
  assert.equal((await x("GET", "/api/estado")).j.eu.papel, "admin");
  const n = (await adm("POST", `/api/admin/pessoas/${a.id}/pin`)).j;
  assert.deepEqual(n, { padrao: true, pin: null });
  const padrao = CPF[1].slice(0, 6);
  assert.equal((await a("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" })).s, 401, "o PIN antigo deixa de valer");
  assert.equal((await a("GET", "/api/estado")).j.eu, null, "novo PIN encerra todos os cadastros");
  ok(await a("POST", "/api/entrar", { cpf: CPF[1], senha: padrao }));
  assert.equal((await a("GET", "/api/avisos")).s, 403, "precisa criar outro PIN");
  assert.equal((await a("POST", "/api/trocar-pin", { novo: padrao, ciente: true })).s, 400, "não pode manter o padrão");
  ok(await a("POST", "/api/trocar-pin", { novo: "846203", ciente: true }));
  assert.equal((await a("POST", "/api/trocar-pin", { novo: "591738" })).s, 403, "depois do primeiro acesso, exige o PIN atual");
  assert.equal((await a("POST", "/api/trocar-pin", { atual: "846203", novo: "846203" })).s, 400);
  assert.equal((await x("POST", "/api/trocar-pin", { novo: "outra-senha-longa", ciente: true })).s, 200, "senha provisória também não é pedida de novo");
  e = (await a("GET", "/api/estado")).j;
  assert.ok(e.perfis.every(p => !p.trocar));
  ok(await adm("DELETE", "/api/admin/pessoas/" + r.j.id));
  ok(await a("POST", "/api/entrar", { cpf: CPF[1], senha: "846203" }));
  assert.equal((await a("GET", "/api/estado")).j.perfis.length, 2);
});

test("validade do cadastro", async t => {
  const { s, app, adm, entrarAdm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]), renovar = (ate, id = a.id) => adm("POST", `/api/admin/pessoas/${id}/renovar`, { ate });
  const titulos = async () => (await a("GET", "/api/avisos")).j.map(x => x.titulo);
  ok(await a("POST", "/api/programar", prog(["2026-12-22"], { repetir: "todos", ate: "2027-03-31" })));
  assert.equal((await renovar("2026-12-20")).s, 400);
  assert.equal((await a("POST", `/api/admin/pessoas/${a.id}/renovar`, { ate: "2027-12-20" })).s, 403, "o aluno não renova");
  ok(await renovar("2026-12-29"));
  assert.equal(await conta("2026-12-29"), 1, "vale no último dia");
  assert.equal(await conta("2026-12-30"), 0, "sai da lista depois");
  const r = await a("POST", "/api/programar", prog(["2026-12-30"]));
  assert.equal(r.s, 409); assert.match(r.j.erro, /29\/12\/2026/);
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-28"], { repetir: "todos", ate: "2027-01-10" }))).s, 400);
  assert.equal((await a("GET", "/api/agenda?mes=2026-12")).j.find(d => d.dia === "2026-12-30").estado, "vencido");
  await app.rotina(); await app.rotina();
  assert.deepEqual(await titulos(), ["Renove seu cadastro"]);
  s.agora = Date.parse("2026-12-23T09:00:00-03:00"); await app.rotina(); await app.rotina();
  assert.equal((await titulos()).filter(x => x === "Seu cadastro está vencendo").length, 1);
  s.agora = Date.parse("2027-01-05T16:00:00-03:00"); await app.rotina(); await app.rotina();
  assert.equal((await titulos())[0], "Seu cadastro venceu");
  assert.ok(!(await titulos()).includes("Programe seu transporte"), "vencido não recebe lembrete");
  await entrarAdm();
  ok(await renovar("2027-06-30"));
  assert.equal((await titulos())[0], "Cadastro renovado");
  assert.equal(await conta("2027-01-04"), 0, "dias vencidos não viram viagem");
  assert.equal(await conta("2027-01-07"), 0, "precisa programar de novo");
  assert.equal(await conta("2026-12-28"), 1, "histórico mantido");
  ok(await a("POST", "/api/programar", prog(["2027-01-07"])));
  assert.equal((await adm("POST", "/api/admin/pessoas", { papel: "aluno", nome: "Bia", cpf: CPF[2], tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Manhã"], valido_ate: "2020-01-01" })).s, 400);
  ok(await adm("POST", "/api/admin/pessoas", { papel: "aluno", nome: "Bia", cpf: CPF[2], tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Manhã"], valido_ate: "2027-06-30" }));
  assert.equal((await adm("GET", "/api/admin/pessoas")).j.find(p => p.nome === "Bia").valido_ate, "2027-06-30");
});

test("termo de responsabilidade", async t => {
  const { adm, novo } = await montar(t), a = await novo("Ana", CPF[1]), m = await novo("Zé", CPF[3], [], "motorista");
  ok(await a("GET", "/api/inicio"));
  const cfg = { ...(await adm("GET", "/api/admin/config")).j, responsavel: "X", contato: "Y" }, publicar = termo => adm("PUT", "/api/admin/config", { ...cfg, termo });
  ok(await publicar("Regras 1"));
  assert.equal((await a("GET", "/api/inicio")).s, 428);
  ok(await m("GET", "/api/embarque"));
  let e = (await a("GET", "/api/estado")).j;
  assert.deepEqual([e.termo.pendente, e.termo.texto], [true, "Regras 1"]);
  assert.equal((await a("POST", "/api/termo", { versao: e.termo.versao })).s, 400);
  assert.equal((await a("POST", "/api/termo", { aceito: true, versao: e.termo.versao + 1 })).s, 409);
  ok(await a("POST", "/api/termo", { aceito: true, versao: e.termo.versao }));
  ok(await a("GET", "/api/inicio"));
  assert.equal((await adm("GET", "/api/admin/pessoas")).j.find(p => p.id === a.id).termo.em, "2026-12-21T09:00");
  ok(await publicar("Regras 1"));
  ok(await a("GET", "/api/inicio"));
  ok(await publicar("Regras 2"));
  assert.equal((await a("GET", "/api/inicio")).s, 428, "texto novo pede novo aceite");
  ok(await publicar(""));
  ok(await a("GET", "/api/inicio"));
});

test("aviso de atraso", async t => {
  const { s, adm, entrarAdm, novo } = await montar(t), a = await novo("Ana", CPF[1]), b = await novo("Bia", CPF[2]), m = await novo("Zé", CPF[3], [], "motorista");
  ok(await a("POST", "/api/programar", prog(["2026-12-22"])));
  const aviso = { turno: "Manhã", dir: "ida", min: 15, motivo: "pneu furado." };
  assert.equal((await m("POST", "/api/atraso", aviso)).s, 409, "ninguém hoje");
  s.agora = Date.parse("2026-12-22T06:00:00-03:00");
  ok(await m("POST", "/api/entrar", { cpf: CPF[3], senha: "739251" })); await entrarAdm();
  assert.equal((await a("POST", "/api/atraso", aviso)).s, 403);
  assert.equal((await m("POST", "/api/atraso", { ...aviso, min: 7 })).s, 400);
  assert.equal((await m("POST", "/api/atraso", aviso)).j.avisados, 1);
  assert.equal((await a("GET", "/api/avisos")).j[0].corpo, "A ida da manhã de hoje, 22/12, vai atrasar cerca de 15 minutos. Motivo: pneu furado.");
  assert.equal((await b("GET", "/api/avisos")).j.length, 0);
  ok(await adm("POST", "/api/atraso", { turno: "Noite", dir: "volta", min: 0 }));
  assert.equal((await a("GET", "/api/avisos")).j[0].corpo, "A volta da noite de hoje, 22/12, vai atrasar. Ainda não há previsão.");
});

test("comunicado chega só aos destinatários", async t => {
  const { adm, novo } = await montar(t), a = await novo("Ana", CPF[1]), b = await novo("Bia", CPF[2], ["Tarde"]);
  assert.equal((await adm("POST", "/api/admin/comunicados", { dest: "Tarde", titulo: "Oi", texto: "Olá" })).j.enviados, 1);
  assert.equal((await a("GET", "/api/avisos")).j.length, 0);
  const n = (await b("GET", "/api/avisos")).j;
  assert.equal(n.length, 1);
  assert.equal((await b("GET", "/api/estado")).j.naoLidas, 1);
  ok(await b("POST", "/api/avisos/lidos", { ate: n[0].id }));
  assert.equal((await b("GET", "/api/estado")).j.naoLidas, 0);
});

test("entrada pela internet", async t => {
  const { s, adm, novo, app, cliente } = await montar(t), a = await novo("Ana", CPF[1]);
  const { r } = await adm("GET", "/api/estado");
  assert.equal(r.headers.get("access-control-allow-origin"), "https://exemplo.github.io", "só as telas do sistema leem as respostas");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await app.atender(new Request("https://x.supabase.co/transporte/api/entrar", { method: "OPTIONS" }))).status, 204);
  assert.equal((await cliente()("GET", "/api/admin/pessoas", undefined, { "x-sessao": "f".repeat(64) })).s, 401, "sessão inventada");
  assert.equal((await cliente()("GET", "/outra")).s, 404);
  ok(await a("POST", "/api/sair"));
  assert.equal((await a("GET", "/api/inicio")).s, 401);
  await adm("POST", "/api/admin/instituicoes", { nome: "ufrn" });
  assert.deepEqual((await adm("GET", "/api/admin/instituicoes")).j.sort(), ["Estácio", "IFRN", "UFRN"], "não repete instituição");
  const csv = await adm("GET", "/api/admin/uso.csv?de=2026-12-01&ate=2026-12-31");
  assert.match(csv.r.headers.get("content-disposition"), /filename="transporte-/);
});

test("rotina agendada, cópia diária e notificação", async t => {
  const { s, db, adm, novo, cliente, entrarAdm } = await montar(t), a = await novo("Ana", CPF[1]), x = cliente();
  assert.equal((await x("POST", "/api/rotina", {})).s, 404);
  assert.equal((await x("POST", "/api/rotina", {}, { "x-rotina": "errada" })).s, 404);
  const { valor } = await db.prepare("SELECT valor FROM config WHERE chave='rotina'").get();
  for (let i = 0; i < 3; i++) ok(await x("POST", "/api/rotina", {}, { "x-rotina": valor }));
  assert.equal((await adm("GET", "/api/admin/copias")).j.filter(c => c.tipo === "Automática").length, 1);
  s.agora += 864e5;
  ok(await x("POST", "/api/rotina", {}, { "x-rotina": valor }));
  assert.equal((await db.prepare("SELECT COUNT(*)::int n FROM copias").get()).n, 2);
  assert.equal((await adm("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" })).s, 200);
  ok(await adm("POST", "/api/admin/copias")); ok(await x("POST", "/api/rotina", {}, { "x-rotina": valor }));
  assert.deepEqual((await adm("GET", "/api/admin/copias")).j.map(c => c.tipo), ["Feita pela administração", "Automática"], "ficam as duas mais recentes, e a automática não se repete no dia");
  const chave = (await a("GET", "/api/push")).j.chave;
  assert.equal(Buffer.from(chave, "base64url").length, 65);
  assert.equal((await a("GET", "/api/push")).j.chave, chave, "a chave não muda");
  ok(await a("POST", "/api/push", { endpoint: "https://fcm.googleapis.com/fcm/send/abc" }));
  saidas.length = 0;
  await entrarAdm();
  ok(await adm("POST", "/api/admin/comunicados", { dest: "Todos", titulo: "Oi", texto: "Olá" }));
  for (let i = 0; i < 40 && !saidas.length; i++) await new Promise(r => setTimeout(r, 25));
  assert.equal(saidas.length, 1);
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(saidas[0][1].headers.Authorization), [h, c, ass] = jwt.split("."), b = Buffer.from(k, "base64url");
  const pub = await crypto.subtle.importKey("raw", b, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, Buffer.from(ass, "base64url"), Buffer.from(h + "." + c)), "assinatura válida");
  assert.equal(saidas[0][1].body, undefined, "nenhum dado pessoal vai junto");
});

test("aviso e desativação de várias pessoas de uma vez", async t => {
  const { adm, novo, conta } = await montar(t), a = await novo("Ana", CPF[1]), b = await novo("Bia", CPF[2]), m = await novo("Moto", CPF[3], [], "motorista");
  const eu = (await adm("GET", "/api/estado")).j.eu.id, U = "/api/admin/pessoas/desativar", C = "/api/admin/comunicados", x = { titulo: "Oi", texto: "Olá" };
  assert.equal((await adm("POST", C, { ...x, ids: [a.id, m.id] })).j.enviados, 1, "só alunos recebem");
  assert.equal((await a("GET", "/api/avisos")).j.length, 1);
  assert.equal((await b("GET", "/api/avisos")).j.length, 0);
  assert.equal((await adm("GET", C)).j[0].dest, "Pessoas escolhidas");
  assert.equal((await adm("POST", C, { ...x, ids: [m.id] })).s, 400);
  for (const ids of [[], "1", ["1"], [1.5]]) { assert.equal((await adm("POST", C, { ...x, ids })).s, 400); assert.equal((await adm("POST", U, { ids })).s, 400); }
  assert.equal((await a("POST", U, { ids: [b.id] })).s, 403, "só a administração");
  ok(await a("POST", "/api/programar", prog(["2026-12-23"])));
  assert.equal((await adm("POST", U, { ids: [a.id, eu] })).s, 400);
  assert.equal(await conta("2026-12-23"), 1, "nada muda quando a lista é recusada");
  assert.equal((await adm("POST", U, { ids: [a.id, m.id] })).j.desativados, 2);
  assert.equal(await conta("2026-12-23"), 0, "viagem futura cancelada");
  assert.equal((await a("GET", "/api/avisos")).s, 401, "perde o acesso");
  ok(await b("GET", "/api/avisos"));
  assert.equal((await adm("POST", U, { ids: [a.id, b.id] })).j.desativados, 1, "quem já estava desativado não conta");
});

test("nomes antigos dos turnos são trocados na atualização e ao restaurar uma cópia antiga", async t => {
  const { adm, novo, db, entrarAdm } = await montar(t), a = await novo("Ana", CPF[1]), q = async c => (await pg.query(c)).rows;
  ok(await a("POST", "/api/programar", prog(["2026-12-23"], { repetir: "semana", ate: "2027-02-01" }))); ok(await a("POST", "/api/programar", prog(["2026-12-24"])));
  const antigo = "(replace(replace(replace(X,'Manhã','Matutino'),'Tarde','Vespertino'),'Noite','Noturno'))", velho = c => `${c}=${antigo.replace("X", c)}`;
  await pg.exec(`UPDATE transporte.usuarios SET ${["periodos", "per_ida", "per_volta"].map(velho)}; UPDATE transporte.excecoes SET ${["ida", "volta"].map(velho)}; UPDATE transporte.repeticoes SET ${["ida", "volta"].map(velho)};
    INSERT INTO transporte.presencas VALUES(${a.id},'2026-12-10','ida','Vespertino',1); INSERT INTO transporte.comunicados(dest,titulo,texto,criado,enviados) VALUES('Noturno','Oi','Turno Noturno','2026-12-01',1);
    INSERT INTO transporte.config VALUES('geral','{"prazos":{"Matutino":1},"contato":"Setor Matutino"}') ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor;`);
  await db.exec(`INSERT INTO copias(nome,quando,tipo,dados) SELECT 'antiga','2026-12-20T00:00','manual', json_build_object(${["usuarios", "termos", "excecoes", "repeticoes", "bloqueios", "feriados", "presencas", "comunicados", "notificacoes", "instituicoes"].map(x => `'${x}',(SELECT COALESCE(json_agg(x),'[]'::json) FROM ${x} x)`)}, 'config',(SELECT json_agg(x) FROM config x WHERE x.chave='geral'))::text`);
  const conferir = async () => {
    assert.deepEqual((await q(`SELECT periodos,per_ida,per_volta FROM transporte.usuarios WHERE id=${a.id}`))[0], { periodos: '["Manhã","Noite"]', per_ida: "Manhã", per_volta: "Manhã" });
    for (const x of ["excecoes", "repeticoes"]) assert.deepEqual(await q("SELECT ida,volta FROM transporte." + x), [{ ida: "Manhã", volta: "Noite" }], x);
    assert.equal((await q("SELECT turno FROM transporte.presencas"))[0].turno, "Tarde");
    assert.deepEqual((await q("SELECT dest,texto FROM transporte.comunicados"))[0], { dest: "Noite", texto: "Turno Noturno" });
    assert.deepEqual(JSON.parse((await q("SELECT valor FROM transporte.config WHERE chave='geral'"))[0].valor), { prazos: { Manhã: 1 }, contato: "Setor Matutino" });
  };
  await pg.query("SELECT transporte.converter_turnos()"); await conferir();
  await pg.exec("DELETE FROM transporte.excecoes; DELETE FROM transporte.config WHERE chave='geral'");
  await entrarAdm(); ok(await adm("POST", "/api/admin/copias/restaurar", { nome: "antiga", senha: "senha-bem-longa" })); await conferir();
});

test("repetição nova substitui a anterior e a volta a confirmar não é mais aceita", async t => {
  const { novo, conta, db } = await montar(t), a = await novo("Ana", CPF[1]);
  ok(await a("POST", "/api/programar", prog(["2026-12-28"], { repetir: "todos", ate: "2027-03-31" })));
  ok(await a("POST", "/api/programar", prog(["2027-01-04"], { op: 1, repetir: "todos", ate: "2027-01-29" })));
  assert.equal(await conta("2026-12-30", "Noite", "volta"), 1, "antes da troca vale a primeira");
  assert.deepEqual([await conta("2027-01-13"), await conta("2027-01-13", "Noite", "volta")], [1, 0], "depois vale a nova");
  assert.equal(await conta("2027-02-03"), 0, "a anterior não reaparece quando a nova acaba");
  assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM repeticoes").get()).n), 2);
  assert.equal((await a("POST", "/api/programar", prog(["2026-12-23"], { op: 4 }))).s, 400);
});

test("consulta do CPF na tela de entrada", async t => {
  const { s, adm, novo, cliente } = await montar(t), a = await novo("Ana", CPF[1]), x = cliente(), ve = async cpf => { const r = await x("POST", "/api/cpf", { cpf }); ok(r); return r.j; };
  assert.deepEqual(await ve("111.444.777-35"), { cadastrado: true }, "só diz se existe, sem nome nem papel");
  assert.deepEqual(await ve(CPF[2]), { cadastrado: false });
  assert.deepEqual(await ve("11144477734"), { cadastrado: false });
  ok(await adm("POST", "/api/admin/pessoas/" + a.id + "/ativo", { ativo: false }));
  assert.deepEqual(await ve(CPF[1]), { cadastrado: false }, "cadastro desativado não entra");
  for (let i = 0; i < 27; i++) await ve(CPF[2]);
  assert.equal((await x("POST", "/api/cpf", { cpf: CPF[0] })).s, 429, "a lista de CPFs não pode ser testada");
  ok(await x("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" }));
  s.agora += 16 * 60e3;
  assert.deepEqual(await ve(CPF[0]), { cadastrado: true });
});

test("tempo para desconectar definido nos ajustes", async t => {
  const { s, adm, novo, cliente, entrarAdm, db } = await montar(t), H = 36e5, a = await novo("Ana", CPF[1]), m = await novo("Beto", CPF[2], [], "motorista");
  const c = (await adm("GET", "/api/admin/config")).j, salvar = acesso => adm("PUT", "/api/admin/config", { ...c, responsavel: "R", contato: "C", acesso }), dentro = async x => !!(await x("GET", "/api/estado")).j.eu;
  assert.deepEqual(c.acesso, { admin: 12, motorista: 12, aluno: 720 }, "começa com os tempos de sempre");
  for (const ruim of [{ admin: 0 }, { admin: 721 }, { motorista: 1.5 }, { motorista: "12" }, { aluno: 2161 }, { aluno: null }]) assert.equal((await salvar({ ...c.acesso, ...ruim })).s, 400, JSON.stringify(ruim));
  assert.equal((await a("PUT", "/api/admin/config", {})).s, 403, "só o administrador altera");
  // Diminuir vale para quem já está conectado, sem derrubar ninguém na hora.
  ok(await salvar({ admin: 2, motorista: 3, aluno: 48 }));
  assert.ok(await dentro(adm) && await dentro(m) && await dentro(a));
  s.agora += 2 * H - 1000; assert.ok(await dentro(adm));
  s.agora += 2000; assert.ok(!(await dentro(adm)), "administrador sai em 2 horas"); assert.ok(await dentro(m));
  assert.equal((await adm("GET", "/api/admin/config")).s, 401);
  s.agora += H; assert.ok(!(await dentro(m)), "motorista sai em 3 horas"); assert.ok(await dentro(a));
  s.agora += 45 * H; assert.ok(!(await dentro(a)), "aluno sai em 2 dias");
  // Aumentar vale só na próxima entrada.
  await entrarAdm(); const b = cliente(); ok(await b("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" }));
  ok(await salvar({ admin: 2, motorista: 3, aluno: 2160 }));
  s.agora += 49 * H; assert.ok(!(await dentro(b)));
  ok(await b("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" })); s.agora += 2159 * H; assert.ok(await dentro(b)); s.agora += 2 * H; assert.ok(!(await dentro(b)));
  // Tela antiga, sem os tempos: mantém os atuais.
  await entrarAdm(); ok(await salvar(undefined));
  assert.deepEqual((await adm("GET", "/api/admin/config")).j.acesso, { admin: 2, motorista: 3, aluno: 2160 });
  // Motorista em viagem não é desconectado no meio do caminho.
  ok(await salvar({ admin: 12, motorista: 12, aluno: 720 })); ok(await m("POST", "/api/entrar", { cpf: CPF[2], senha: "739251" }));
  await db.prepare("INSERT INTO rastreamento_viagens(motorista_id,dia,turno,dir,latitude,longitude,iniciada_em,atualizado_em) VALUES(?,'2027-04-01','Noite','volta',-5.9,-35.5,now(),now())").run(m.id);
  ok(await salvar({ admin: 12, motorista: 1, aluno: 720 })); s.agora += 5 * H; assert.ok(await dentro(m)); s.agora += 2 * H; assert.ok(!(await dentro(m)));
});

test("ajustes sem os campos de privacidade mantêm o que estava salvo", async t => {
  const { adm } = await montar(t), ler = async () => (await adm("GET", "/api/admin/config")).j, c = await ler();
  ok(await adm("PUT", "/api/admin/config", { prazos: c.prazos, acesso: c.acesso, termo: c.termo }));
  let d = await ler(); assert.deepEqual([d.responsavel, d.contato, d.retencaoMeses], ["", "", 12], "sistema novo, nunca preenchido");
  ok(await adm("PUT", "/api/admin/config", { ...c, responsavel: "R", contato: "C", retencaoMeses: 24 }));
  ok(await adm("PUT", "/api/admin/config", { prazos: c.prazos, acesso: c.acesso, termo: c.termo }));
  d = await ler(); assert.deepEqual([d.responsavel, d.contato, d.retencaoMeses], ["R", "C", 24]);
});

test("só o Master cria, altera ou remove administradores", async t => {
  const { adm, novo, cliente, entrarAdm } = await montar(t), a = await novo("Ana", CPF[1]), eu = async x => (await x("GET", "/api/estado")).j.eu, P = "/api/admin/pessoas";
  const cria = (x, cpf, papel = "admin") => x("POST", P, { papel, nome: "Pessoa " + cpf.slice(0, 3), cpf, tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Noite"] });
  const master = await eu(adm); assert.equal(master.master, true); assert.equal((await eu(a)).master, false);
  const r = await cria(adm, CPF[2]); ok(r); const b = cliente();
  ok(await b("POST", "/api/entrar", { cpf: CPF[2], senha: r.j.pin })); ok(await b("POST", "/api/trocar-pin", { novo: "outra-senha-longa", ciente: true }));
  const adm2 = await eu(b); assert.equal(adm2.master, false);
  const r3 = await cria(adm, CPF[3]); ok(r3);
  // O administrador não cria outro nem mexe no Master ou em outro administrador, por nenhum caminho.
  assert.equal((await cria(b, "39053344705")).s, 403);
  for (const id of [master.id, r3.j.id]) {
    for (const [m, u, c] of [["PUT", "/" + id, { nome: "X Y", tel: "84999990000" }], ["POST", "/" + id + "/pin", {}], ["POST", "/" + id + "/ativo", { ativo: false }], ["DELETE", "/" + id], ["POST", "/desativar", { ids: [a.id, id] }]]) {
      const x = await b(m, P + u, c); assert.equal(x.s, 403, m + u); assert.match(x.j.erro, /Só o Master/);
    }
  }
  const lista = (await b("GET", P)).j; assert.deepEqual(lista.filter(p => p.master).map(p => p.id), [master.id]); assert.ok(lista.every(p => !p.inativo), "nada mudou, nem no lote misturado");
  // No resto, trabalha normalmente.
  const al = await cria(b, "39053344705", "aluno"); ok(al); ok(await b("POST", P + "/" + al.j.id + "/pin", {})); ok(await b("DELETE", P + "/" + al.j.id));
  ok(await b("PUT", P + "/" + adm2.id, { nome: "Meu Nome", tel: "84999990000" }));
  // O Master altera e remove; ninguém herda o lugar dele.
  ok(await adm("POST", P + "/" + r3.j.id + "/pin", {})); ok(await adm("POST", P + "/" + r3.j.id + "/ativo", { ativo: false })); ok(await adm("POST", P + "/" + r3.j.id + "/ativo", { ativo: true })); ok(await adm("DELETE", P + "/" + r3.j.id));
  assert.equal((await eu(adm)).master, true); ok(await adm("DELETE", P + "/" + adm2.id)); assert.equal((await b("GET", P)).s, 401);
});

// Master, um Administrador já com senha própria e um atalho para os Ajustes.
async function comando(t, ...x) {
  const m = await montar(t, ...x), { adm, cliente } = m, b = cliente(), A = "/api/admin/";
  const r = await adm("POST", A + "pessoas", { papel: "admin", nome: "Bento", cpf: CPF[2], tel: "84999990000" }); ok(r);
  ok(await b("POST", "/api/entrar", { cpf: CPF[2], senha: r.j.pin })); ok(await b("POST", "/api/trocar-pin", { novo: "outra-senha-longa", ciente: true }));
  return { ...m, b, idB: r.j.id, A, eu: async x => (await x("GET", "/api/estado")).j.eu, ajustar: c => adm("PUT", A + "config", c), ler: async () => (await adm("GET", A + "config")).j };
}

test("os Ajustes são só do Master e cada parte salva só o seu", async t => {
  const { adm, b, A, ajustar, ler, novo } = await comando(t), a = await novo("Ana", CPF[1]);
  for (const [m, u] of [["GET", "config"], ["PUT", "config"], ["GET", "auditoria"], ["GET", "copias"], ["POST", "copias"], ["POST", "copias/restaurar"], ["POST", "copias/baixar"], ["GET", "acessos"], ["POST", "acessos/encerrar"], ["POST", "desconectar"], ["POST", "master"]]) {
    const r = await b(m, A + u, m === "GET" ? undefined : {}); assert.equal(r.s, 403, m + u); assert.match(r.j.erro, /Só o Master/);
    assert.equal((await a(m, A + u, m === "GET" ? undefined : {})).s, 403);
  }
  ok(await ajustar({ retencaoMeses: 24 })); ok(await ajustar({ acesso: { admin: 5, motorista: 6, aluno: 100 } }));
  const c = await ler(); assert.equal(c.retencaoMeses, 24); assert.equal(c.acesso.admin, 5); assert.equal(c.prazos.Tarde.ida.hora, "10:00"); assert.equal(c.pinInicial, "sorteado");
  ok(await ajustar({ prazos: { ...c.prazos, Tarde: { ...c.prazos.Tarde, ida: { hora: "09:00", vespera: false } } } })); assert.equal((await ler()).retencaoMeses, 24);
  assert.equal((await ajustar({ prazos: { Manhã: {} } })).s, 400); assert.equal((await ajustar({ pinInicial: "x" })).s, 400); assert.equal((await ajustar({ permissoes: { excluir: 1 } })).s, 400);
  assert.match((await adm("GET", A + "auditoria")).j[0].detalhe, /^prazos$/);
});

test("permissões do Administrador", async t => {
  const { adm, b, A, ajustar, novo, eu } = await comando(t), a = await novo("Ana", CPF[1]), per = { excluir: false, renovar: false, bloquear: false, avisar: false, relatorios: false };
  const tudo = async x => [await x("GET", A + "uso.csv?de=2026-12-01&ate=2026-12-31"), await x("POST", A + "comunicados", { dest: "Todos", titulo: "Oi", texto: "Olá" }), await x("POST", A + "pessoas/" + a.id + "/renovar", { ate: "2027-06-30" }), await x("POST", A + "bloqueios", { de: "2027-02-01", motivo: "Teste" })];
  assert.ok((await tudo(b)).every(r => r.s === 200), "começa com tudo liberado"); assert.deepEqual((await eu(b)).pode, Object.fromEntries(Object.keys(per).map(k => [k, true])));
  ok(await ajustar({ permissoes: per })); assert.deepEqual((await eu(b)).pode, per); assert.ok(Object.values((await eu(adm)).pode).every(Boolean));
  const [bl] = (await b("GET", A + "bloqueios")).j; assert.ok(bl, "continua vendo as datas");
  const negados = [...await tudo(b), await b("DELETE", A + "pessoas/" + a.id), await b("PUT", A + "bloqueios/" + bl.id, { de: bl.de, ate: bl.ate, motivo: "Outro" }), await b("DELETE", A + "bloqueios/" + bl.id), await b("PUT", A + "feriados", {})];
  for (const r of negados) { assert.equal(r.s, 403); assert.match(r.j.erro, /Master não liberou/); }
  ok(await b("PUT", A + "pessoas/" + a.id, { nome: "Ana Lima", tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Manhã", "Noite"] }));
  assert.equal((await a("GET", "/api/estado")).j.eu.pode, undefined);
  ok(await adm("DELETE", A + "bloqueios/" + bl.id)); ok(await adm("DELETE", A + "pessoas/" + a.id));
});

test("passar o Master", async t => {
  const { adm, b, idB, A, eu, cliente, novo, db } = await comando(t), senha = "senha-bem-longa", passar = (id, s = senha) => adm("POST", A + "master", { id, senha: s }), m = (await novo("Mário", CPF[1], [], "motorista")).id, meu = (await eu(adm)).id;
  assert.equal((await passar(m)).s, 400); assert.equal((await passar(meu)).s, 400); assert.equal((await passar(idB, "errada")).s, 403); assert.equal((await eu(b)).master, false);
  const n = await adm("POST", A + "pessoas", { papel: "admin", nome: "Novo", cpf: CPF[3], tel: "84999990000" }); assert.equal((await passar(n.j.id)).s, 409, "ainda não criou a senha");
  ok(await passar(idB)); assert.equal((await eu(b)).master, true); assert.equal((await eu(adm)).master, false);
  assert.equal((await adm("GET", A + "config")).s, 403); assert.equal((await adm("DELETE", A + "pessoas/" + n.j.id)).s, 403); ok(await b("DELETE", A + "pessoas/" + n.j.id));
  assert.equal((await b("GET", A + "auditoria?nome=bento")).j.some(x => x.acao === "Passou o Master"), true);
  assert.deepEqual((await b("GET", A + "pessoas")).j.filter(p => p.master).map(p => p.id), [idB]);
  // Senha do Master perdida: o comando do LEIA-ME passa o Master a outro administrador.
  await db.exec(readFileSync(new URL("../LEIA-ME.md", import.meta.url), "utf8").match(/insert into transporte\.config.+/)[0].replace("00000000000", CPF[0])); assert.equal((await eu(adm)).master, true); assert.equal((await eu(b)).master, false);
});

test("acessos abertos e desconectar", async t => {
  const { s, adm, b, idB, A, novo, eu, cliente } = await comando(t), a = await novo("Ana", CPF[1]), a2 = cliente(), adm2 = cliente();
  ok(await a2("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" })); ok(await adm2("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" }));
  let l = (await adm("GET", A + "acessos")).j; assert.deepEqual(l.map(x => [x.nome, x.aparelhos]), [["Adm", 2], ["Bento", 1], ["Ana", 2]]); assert.match(l[2].ate, /^2027-01-20T/); assert.ok(!JSON.stringify(l).includes("token"));
  assert.equal((await adm("POST", A + "acessos/encerrar", { id: l[0].id })).s, 400); ok(await adm("POST", A + "acessos/encerrar", { id: a.id })); assert.equal(await eu(a), null); assert.equal(await eu(a2), null); assert.ok(await eu(b));
  ok(await a("POST", "/api/entrar", { cpf: CPF[1], senha: "739251" }));
  const r = await adm("POST", A + "desconectar"); ok(r); assert.equal(r.j.pessoas, 3); for (const x of [a, b, adm2]) assert.equal(await eu(x), null); assert.ok(await eu(adm), "quem pediu continua");
  assert.equal((await adm("GET", A + "acessos")).j.length, 1);
});

test("PIN inicial sorteado ou pelo CPF", async t => {
  const { adm, A, ajustar, cliente, novo } = await comando(t), cria = cpf => adm("POST", A + "pessoas", { papel: "aluno", nome: "Ana", cpf, tel: "84999990000", instituicao: "UFRN", categoria: "Aluno", periodos: ["Noite"] }), entra = (cpf, senha) => cliente()("POST", "/api/entrar", { cpf, senha });
  const r = await cria(CPF[1]); ok(r); assert.match(r.j.pin, /^\d{6}$/); assert.equal(r.j.padrao, false);
  if (r.j.pin !== CPF[1].slice(0, 6)) assert.equal((await entra(CPF[1], CPF[1].slice(0, 6))).s, 401); ok(await entra(CPF[1], r.j.pin));
  const n = (await adm("POST", A + "pessoas/" + r.j.id + "/pin")).j; assert.match(n.pin, /^\d{6}$/); ok(await entra(CPF[1], n.pin));
  ok(await ajustar({ pinInicial: "cpf" })); ok(await entra(CPF[1], n.pin)); assert.equal((await adm("GET", "/api/estado")).j.pinCpf, true);
  const q = await cria(CPF[3]); assert.deepEqual([q.j.padrao, q.j.pin], [true, null]); ok(await entra(CPF[3], CPF[3].slice(0, 6)));
});

test("pausa da programação", async t => {
  const { s, app, adm, A, ajustar, novo, conta, db, cliente } = await comando(t), a = await novo("Ana", CPF[1]);
  ok(await a("POST", "/api/programar", prog(["2026-12-23"])));
  assert.equal((await ajustar({ pausa: { ativa: true, recado: " " } })).s, 400); ok(await ajustar({ pausa: { ativa: true, recado: "Férias até fevereiro." } }));
  const i = (await a("GET", "/api/inicio")).j; assert.equal(i.pausa, "Férias até fevereiro."); assert.ok([i.hoje, ...i.proximos].every(d => !d.editavel)); assert.ok((await a("GET", "/api/agenda?mes=2027-01")).j.every(d => !d.editavel));
  for (const [u, c] of [["programar", prog(["2026-12-29"])], ["programar", { dias: ["2026-12-23"], op: 3 }], ["desfazer", { dias: ["2026-12-23"] }]]) { const r = await a("POST", "/api/" + u, c); assert.equal(r.s, 409); assert.match(r.j.erro, /Férias até fevereiro/); }
  assert.equal(await conta("2026-12-23"), 1, "o que estava marcado continua"); ok(await adm("POST", A + "incluir", { id: a.id, dia: "2026-12-29", ida: "Manhã" }));
  s.agora = Date.parse("2026-12-27T16:00:00-03:00"); const antes = (await a("GET", "/api/avisos")).j.length; await app.rotina(); assert.equal((await a("GET", "/api/avisos")).j.length, antes, "sem lembrete durante a pausa");
  await adm("POST", "/api/entrar", { cpf: CPF[0], senha: "senha-bem-longa" }); ok(await ajustar({ pausa: { ativa: false, recado: "Férias até fevereiro." } })); assert.equal((await a("GET", "/api/estado")).j.pausa, null);
  await app.rotina(); assert.ok((await a("GET", "/api/avisos")).j.length > antes); ok(await a("POST", "/api/programar", prog(["2026-12-30"])));
});

test("duas cópias, baixar e registro com busca", async t => {
  const { s, adm, A, novo } = await comando(t), senha = "senha-bem-longa", lista = async () => (await adm("GET", A + "copias")).j;
  await novo("Zélia", CPF[1]); ok(await adm("POST", A + "copias")); const [c1] = await lista(); s.agora += 6e4;
  ok(await adm("POST", A + "copias")); let l = await lista(); assert.equal(l.length, 2); assert.equal(l[1].nome, c1.nome, "a mais recente vem primeiro"); const c2 = l[0].nome; s.agora += 6e4;
  ok(await adm("POST", A + "copias")); l = await lista(); assert.equal(l.length, 2); assert.equal(l[1].nome, c2); assert.ok(l.every(x => x.nome !== c1.nome), "a mais antiga saiu");
  assert.equal((await adm("POST", A + "copias/baixar", { nome: l[0].nome, senha: "errada" })).s, 403); assert.equal((await adm("POST", A + "copias/baixar", { nome: "../x", senha })).s, 404);
  const d = await adm("POST", A + "copias/baixar", { nome: l[0].nome, senha }); ok(d);
  assert.match(d.j.nome, /^transporte-.+\.json$/); assert.ok(JSON.parse(d.j.texto).usuarios.some(u => u.nome === "Zélia"));
  l = await lista(); ok(await adm("POST", A + "copias/restaurar", { nome: l[0].nome, senha })); ok(await adm("POST", "/api/entrar", { cpf: CPF[0], senha }));
  l = await lista(); assert.deepEqual(l.map(x => x.tipo), ["Antes de uma restauração", "Feita pela administração"]); assert.equal((await adm("GET", "/api/estado")).j.eu.master, true);
  const reg = async p => (await adm("GET", A + "auditoria?" + new URLSearchParams(p))).j, z = await reg({ nome: "zelia" });
  assert.ok(z.length && z.every(x => x.quem === "Zélia" || x.alvoNome === "Zélia"), JSON.stringify(z)); assert.equal((await reg({ nome: "ninguém" })).length, 0); assert.equal((await reg({ de: "2026-12-22" })).length, 0); assert.ok((await reg({ de: "2026-12-21", ate: "2026-12-21" })).length > 5); assert.equal((await reg({ ate: "2026-12-20" })).length, 0);
  assert.equal((await adm("GET", A + "auditoria?de=x")).s, 400); const tudo = await reg({}); assert.deepEqual((await reg({ antes: tudo[1].id }))[0], tudo[2]);
});
