// Servidor do TRILHUS para o Supabase. Mesmas regras da versão de computador; o banco é o PostgreSQL.
import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { promisify } from "node:util";
import * as R from "./regras.js";
import { lerConfig, gravarConfig, gerirCopias, CONFIG_PADRAO, MODELO_TERMO } from "./banco.js";
import { acordar, chaves, endpointValido } from "./push.js";
import { rastreio } from "./rastreio.js";

const { TURNOS, DIRECOES, OPCOES } = R;
const scryptP = promisify(scrypt);
const JANELA = 15 * 60e3;

class Erro extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const exigir = (cond, msg, status = 400) => { if (!cond) throw new Erro(status, msg); };
const texto = (v, max, nome) => {
  const t = typeof v === "string" ? v.trim() : "";
  exigir(t, `Preencha: ${nome}.`);
  exigir(t.length <= max, `${nome}: use no máximo ${max} caracteres.`);
  return t;
};
const sha = t => createHash("sha256").update(t).digest("hex");

export async function gerarHash(segredo) {
  const sal = randomBytes(16);
  return sal.toString("hex") + ":" + (await scryptP(segredo, sal, 32)).toString("hex");
}
async function confere(segredo, hash) {
  const [sal, h] = hash.split(":");
  return timingSafeEqual(await scryptP(segredo, Buffer.from(sal, "hex"), 32), Buffer.from(h, "hex"));
}
const HASH_FALSO = await gerarHash(randomBytes(16).toString("hex"));
// Todos começam com um PIN ou senha provisória e criam o próprio no primeiro acesso. O PIN é sorteado; o Master pode
// escolher, para alunos e motoristas, os seis primeiros números do CPF. A administração recebe sempre uma senha sorteada.
export const pinPadrao = cpf => cpf.slice(0, 6);
export const novoPin = () => {
  let p;
  do p = String(randomInt(1e6)).padStart(6, "0"); while (R.pinFraco(p));
  return p;
};

const TENTATIVA = `INSERT INTO tentativas(chave,inicio,n) VALUES(?,?,1) ON CONFLICT(chave) DO UPDATE SET
  n=CASE WHEN excluded.inicio-tentativas.inicio>? THEN 1 ELSE tentativas.n+1 END, inicio=CASE WHEN excluded.inicio-tentativas.inicio>? THEN excluded.inicio ELSE tentativas.inicio END`;

// Tudo o que um pedido faz usa a mesma ligação (con) com o banco, dentro de uma transação só.
function nucleo({ con, relogio, codigo, contadas = null, aparelhos = [], sinais = [], realtime = null }) {
  const { q, um, run } = con, copias = gerirCopias(con), demo = false, transacao = fn => fn();

  // Horário do Rio Grande do Norte, independente do fuso do servidor.
  const agora = () => new Date(relogio()).toLocaleString("sv-SE", { timeZone: "America/Fortaleza" }).slice(0, 16).replace(" ", "T");
  const hoje = () => agora().slice(0, 10);
  // Ajustes gravados por versões antigas ainda podem trazer limite de vagas, que não existe mais.
  const config = async () => { const { vagas: _, ...c } = (await lerConfig(con)) || {}; return { ...CONFIG_PADRAO, ...c }; };
  const registrar = async (quem, acao, alvo = null, detalhe = null) =>
    (await run("INSERT INTO auditoria(quando,quem,acao,alvo,detalhe) VALUES(?,?,?,?,?)", agora(), quem, acao, alvo, detalhe));

  const ajustes = async () => (await q("SELECT * FROM feriados"));
  const bloqueiosTodos = () => q("SELECT * FROM bloqueios ORDER BY de");
  // Programação do período pedido, de todos ou de uma pessoa. Ler só o necessário mantém o banco dentro do plano gratuito.
  async function contexto(de, ate, id = null) {
    if (!de || !ate) throw new Error("contexto precisa do período");
    const exc = new Map(), rep = new Map();
    for (const e of (await q("SELECT * FROM excecoes WHERE dia BETWEEN ? AND ? AND (?::int IS NULL OR usuario=?::int)", de, ate, id, id))) exc.set(e.usuario + "|" + e.dia, e);
    for (const r of (await q("SELECT * FROM repeticoes WHERE de<=? AND ate>=? AND (?::int IS NULL OR usuario=?::int) ORDER BY id", ate, de, id, id))) rep.set(r.usuario, [...(rep.get(r.usuario) || []), r]);
    return { bloqueios: (await bloqueiosTodos()), ajustes: (await ajustes()), exc, rep };
  }
  const alunos = async () => (await q("SELECT id,papel,nome,cpf,tel,instituicao,categoria,periodos,per_ida,per_volta,criado_em,inativo_desde,valido_ate FROM usuarios WHERE papel='aluno' ORDER BY lower(nome), id"));
  const vencidoEm = (u, dia) => !!u.valido_ate && dia > u.valido_ate;
  const ativoEm = (u, dia) => dia >= u.criado_em && (!u.inativo_desde || dia < u.inativo_desde) && !vencidoEm(u, dia);

  // Cadastros da mesma pessoa. Aluno e motorista dividem o PIN; a administração tem senha própria.
  const cadastros = async u => (await q("SELECT * FROM usuarios WHERE cpf=? AND (papel='admin')=? ORDER BY papel, instituicao NULLS FIRST", u.cpf, u.papel === "admin"));
  const paraCada = async (u, sql, ...p) => { for (const x of (await cadastros(u))) (await run(sql, ...p, x.id)); };
  // Termo de responsabilidade: vale a última versão publicada; texto vazio desliga a exigência.
  const termo = async () => (await um("SELECT * FROM termos ORDER BY versao DESC LIMIT 1")) || { versao: 0, texto: "" };
  async function situacaoTermo(u) {
    const t = (await termo()), aceito = (await cadastros(u)).filter(x => x.papel === "aluno" && x.termo_em).sort((a, b) => b.termo_versao - a.termo_versao)[0];
    return { versao: t.versao, texto: t.texto, pendente: u.papel === "aluno" && !!t.texto && aceito?.termo_versao !== t.versao, em: aceito?.termo_em || null };
  }
  const escolhidas = async ids => {
    exigir(Array.isArray(ids) && ids.length && ids.length <= 500 && ids.every(Number.isInteger), "Escolha pelo menos uma pessoa.");
    const s = new Set(ids);
    return (await q("SELECT * FROM usuarios")).filter(u => s.has(u.id));
  };
  const desativar = async (autor, u) => {
    await run("UPDATE usuarios SET inativo_desde=? WHERE id=?", hoje(), u.id);
    await run("DELETE FROM sessoes WHERE usuario=?", u.id);
    await run("DELETE FROM inscricoes WHERE usuario=?", u.id);
    await encerrarFuturo(u.id, "");
    await registrar(autor, "Desativou o acesso", u.id);
  };
  const umPorPessoa = l => [...new Map(l.map(u => [u.cpf, u.id])).values()];
  // Todos os alunos ativos, desde que o período tenha algum dia que teria ônibus (ctx sem o bloqueio em questão).
  const avisaveis = async (de, ate, bloqueios) => {
    const aj = (await ajustes());
    for (let d = de; d <= ate; d = R.somaDias(d, 1))
      if (!R.semTransporte(d, bloqueios, aj)) return umPorPessoa((await alunos()).filter(u => !u.inativo_desde));
    return [];
  };
  const DA_PESSOA = "usuario IN (SELECT id FROM usuarios WHERE cpf=? AND (papel='admin')=?)";

  async function notificar(ids, titulo, corpo, chave = null) {
    if (!ids.length) return [];
    const l = (await q(`INSERT INTO notificacoes(usuario,titulo,corpo,criada,chave) SELECT x::int, ?::text, ?::text, ?::text, ?::text
      FROM json_array_elements_text(?::text::json) x ON CONFLICT DO NOTHING RETURNING usuario`, titulo, corpo, agora(), chave, JSON.stringify(ids)));
    return l.map(x => x.usuario);
  }
  // Avisa quem ainda não recebeu o aviso deste bloqueio, inclusive alunos cadastrados depois dele.
  async function avisarBloqueio(b) {
    const chave = "bloqueio-" + b.id, h = hoje(), cpfs = new Map((await alunos()).map(u => [u.id, u.cpf]));
    const ja = new Set((await q("SELECT DISTINCT u.cpf FROM notificacoes n JOIN usuarios u ON u.id=n.usuario WHERE n.chave=? AND u.papel='aluno'", chave)).map(x => x.cpf));
    const ids = (await avisaveis(b.de > h ? b.de : h, b.ate, (await q("SELECT * FROM bloqueios WHERE id<>?", b.id)))).filter(id => !ja.has(cpfs.get(id)));
    return (await notificar(ids, "Sem transporte", `${b.de === b.ate ? "No dia " + R.dataBR(b.de) : `De ${R.dataBR(b.de)} a ${R.dataBR(b.ate)}`} não haverá ônibus: ${b.motivo}.`, chave));
  }
  // Muda os feriados e avisa os alunos dos dias úteis que ganharam ou perderam ônibus no próximo ano.
  async function mudarFeriados(nome, mudar) {
    const blq = (await q("SELECT * FROM bloqueios")), antes = (await ajustes()), h = hoje(), sem = [], com = [];
    await mudar();
    const depois = (await ajustes());
    for (let d = h, i = 0; i <= 366; i++, d = R.somaDias(d, 1)) {
      const a = R.semTransporte(d, blq, antes), b = R.semTransporte(d, blq, depois);
      if (!a && b) sem.push(d);
      if (a && !b) com.push(d);
    }
    if (!sem.length && !com.length) return [];
    // Junta dias seguidos, passando por cima do fim de semana.
    const lista = l => {
      const r = [];
      for (const d of l) {
        const u = r.at(-1), util = u && R.somaDias(u[1], R.diaSemana(u[1]) === 5 ? 3 : 1);
        if (util === d) u[1] = d; else r.push([d, d]);
      }
      return r.map(([x, y]) => x === y ? R.dataBR(x) : `${R.dataBR(x)} a ${R.dataBR(y)}`).join(" e ");
    };
    const [titulo, corpo] = !com.length ? ["Sem transporte", `Não haverá ônibus em ${lista(sem)}: ${nome}.`]
      : !sem.length ? ["Haverá transporte", `Haverá ônibus em ${lista(com)} (${nome}). O que você já tinha programado volta a valer. Confira sua agenda.`]
      : ["Data sem transporte mudou", `${nome}: não haverá ônibus em ${lista(sem)}. Em ${lista(com)}, haverá ônibus. Confira sua agenda.`];
    return (await notificar(umPorPessoa((await alunos()).filter(u => !u.inativo_desde)), titulo, corpo));
  }
  const gravarFeriado = async (chave, ano, todos, { ativo, de, ate, nome }) => {
    // "Todos os anos" vale deste ano em diante e substitui as exceções futuras. O passado não muda.
    if (todos) (await run("DELETE FROM feriados WHERE chave=? AND ano>=?", chave, ano));
    (await run("INSERT INTO feriados(chave,ano,unico,ativo,de,ate,nome) VALUES(?,?,?,?,?,?,?) ON CONFLICT(chave,ano,unico) DO UPDATE SET ativo=excluded.ativo, de=excluded.de, ate=excluded.ate, nome=excluded.nome", chave, ano, +!todos, +ativo, de, ate, nome));
  };
  const empurrar = ids => { if (ids.length) aparelhos.push(...ids); };

  // Aplica a mudança, compara antes/depois e desfaz tudo se um prazo for violado.
  async function alterarProgramacao(eu, dias, mudar) {
    const { pausa } = (await config());
    exigir(!pausa.ativa, "A programação está em pausa. " + pausa.recado, 409);
    return await (await transacao(async () => {
      const h = hoje(), futuro = () => contexto(h, "9999-12-31"), antes = (await futuro()), t = agora(), { prazos } = (await config());
      await mudar(antes);
      const depois = (await futuro());
      const outros = (await alunos()).filter(u => u.cpf === eu.cpf && u.id !== eu.id);
      const fim = [R.somaDias(h, 2), ...dias, ...(depois.rep.get(eu.id) || []).map(r => r.ate)].sort().at(-1);
      for (let d = h; d <= fim; d = R.somaDias(d, 1)) {
        const a = R.resolver(eu.id, d, antes), b = R.resolver(eu.id, d, depois);
        for (const dir of DIRECOES) {
          if (a[dir] === b[dir]) continue;
          for (const turno of [a[dir], b[dir]]) {
            if (!turno) continue;
            const l = R.limite(d, turno, dir, prazos);
            exigir(t < l, `O prazo para alterar a ${dir} (${turno}) de ${R.dataBR(d)} terminou em ${R.dataBR(l.slice(0, 10))} às ${l.slice(11)}. Fale com a administração.`, 409);
          }
          const rep = b[dir] && outros.find(u => ativoEm(u, d) && R.resolver(u.id, d, depois)[dir] === b[dir]);
          exigir(!rep, `Você já está na ${dir} (${b[dir]}) de ${R.dataBR(d)} pelo cadastro ${rep?.instituicao}. Altere por lá ou escolha outro turno.`, 409);
        }
      }
    }));
  }

  async function validarDias(dias, bloqueios) {
    exigir(Array.isArray(dias) && dias.length && dias.length <= 62 && dias.every(R.diaValido), "Escolha ao menos um dia válido.");
    const limiteFim = R.somaDias(hoje(), 366), aj = (await ajustes());
    for (const d of dias) {
      exigir(d >= hoje(), "Não é possível alterar dias passados.");
      exigir(d <= limiteFim, "Programe no máximo um ano à frente.");
      const m = R.semTransporte(d, bloqueios, aj);
      exigir(!m, `Não há transporte em ${R.dataBR(d)}: ${m}.`);
    }
    return [...new Set(dias)].sort();
  }

  function diaDoAluno(eu, dia, ctx, prazos, pausa) {
    let r = R.resolver(eu.id, dia, ctx);
    const t = agora();
    if (r.estado !== "sem-transporte" && vencidoEm(eu, dia)) r = { dia, estado: "vencido", op: null, ida: null, volta: null };
    const editavel = !pausa.ativa && !["sem-transporte", "vencido"].includes(r.estado) && dia >= hoje() &&
      JSON.parse(eu.periodos).some(p => DIRECOES.some(x => t < R.limite(dia, p, x, prazos)));
    return { ...r, editavel, prazoIda: R.limite(dia, r.ida || eu.per_ida, "ida", prazos), prazoVolta: R.limite(dia, r.volta || eu.per_volta, "volta", prazos),
      repeticoes: R.repeticoesDoDia(ctx.rep.get(eu.id) || [], dia) };
  }

  async function movimentoDia(dia) {
    const ctx = (await contexto(dia, dia)), lista = (await alunos()).filter(u => ativoEm(u, dia));
    const pres = new Map((await q("SELECT * FROM presencas WHERE dia=?", dia)).map(p => [p.usuario + p.dir, p]));
    const viagens = Object.fromEntries(TURNOS.map(t => [t, { ida: [], volta: [] }])), naoInformados = [], aConfirmar = [];
    for (const u of lista) {
      const r = R.resolver(u.id, dia, ctx), p = { id: u.id, nome: u.nome, instituicao: u.instituicao, categoria: u.categoria };
      if (r.estado === "nao-informado") naoInformados.push(p);
      if (r.op === R.A_CONFIRMAR) aConfirmar.push({ ...p, turno: u.per_volta });
      for (const dir of DIRECOES) if (r[dir]) {
        const x = pres.get(u.id + dir);
        viagens[r[dir]][dir].push({ ...p, embarcou: x && x.turno === r[dir] ? !!x.embarcou : null });
      }
    }
    return { dia, hoje: hoje(), motivo: R.semTransporte(dia, ctx.bloqueios, ctx.ajustes), viagens, naoInformados, aConfirmar };
  }

  // Números do período: base do painel, do relatório, do calendário e da planilha.
  async function uso(de, ate) {
    diaOk(de); diaOk(ate);
    exigir(ate >= de, "A data final deve ser igual ou posterior à inicial.");
    exigir(ate <= R.somaDias(de, 366), "Escolha um período de até um ano.");
    const ctx = (await contexto(de, ate)), dias = [], meses = new Map(), inst = new Map();
    const pres = new Map((await q("SELECT usuario, SUM(embarcou)::int e, SUM(1-embarcou)::int f FROM presencas WHERE dia BETWEEN ? AND ? GROUP BY usuario", de, ate)).map(x => [x.usuario, x]));
    const porTurno = Object.fromEntries(TURNOS.map(t => [t, Object.fromEntries(DIRECOES.map(x => [x, 0]))]));
    const porViagem = TURNOS.flatMap(turno => DIRECOES.map(dir => ({ turno, dir, dias: 0, media: 0, pico: 0, diaPico: null })));
    const pessoas = (await alunos()).map(u => ({ u, nome: u.nome, instituicao: u.instituicao, categoria: u.categoria, ida: 0, volta: 0, embarques: pres.get(u.id)?.e || 0, faltas: pres.get(u.id)?.f || 0 }));
    for (let d = de; d <= ate; d = R.somaDias(d, 1)) {
      const motivo = R.semTransporte(d, ctx.bloqueios, ctx.ajustes), x = { dia: d, motivo, alunos: 0, ida: 0, volta: 0 }, n = {}, quem = new Set();
      if (!motivo) for (const p of pessoas) {
        if (!ativoEm(p.u, d)) continue;
        const r = R.resolver(p.u.id, d, ctx);
        for (const dir of DIRECOES) if (r[dir]) {
          x[dir]++; p[dir]++; porTurno[r[dir]][dir]++; quem.add(p.u.cpf);
          n[r[dir] + dir] = (n[r[dir] + dir] || 0) + 1;
        }
      }
      x.alunos = quem.size;
      for (const o of porViagem) {
        const k = n[o.turno + o.dir];
        if (!k) continue;
        o.dias++; o.media += k;
        if (k > o.pico) { o.pico = k; o.diaPico = d; }
      }
      const m = meses.get(d.slice(0, 7)) || { mes: d.slice(0, 7), ida: 0, volta: 0 };
      m.ida += x.ida; m.volta += x.volta;
      meses.set(m.mes, m); dias.push(x);
    }
    for (const o of porViagem) o.media = o.dias ? Math.round(o.media / o.dias * 10) / 10 : 0;
    const lista = pessoas.filter(p => p.ida + p.volta + p.embarques + p.faltas).map(({ u, ...p }) => p).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    for (const p of lista) {
      const i = inst.get(p.instituicao) || { nome: p.instituicao, alunos: 0, ida: 0, volta: 0, embarques: 0, faltas: 0 };
      i.alunos++;
      for (const c of ["ida", "volta", "embarques", "faltas"]) i[c] += p[c];
      inst.set(p.instituicao, i);
    }
    return { de, ate, emitido: agora(), dias, meses: [...meses.values()], porTurno, porViagem, pessoas: lista, instituicoes: [...inst.values()].sort((a, b) => b.ida + b.volta - a.ida - a.volta) };
  }
  const mesValido = m => { exigir(/^20\d\d-(0[1-9]|1[0-2])$/.test(m || ""), "Mês inválido."); return m; };
  const diaOk = d => { exigir(R.diaValido(d), "Data inválida."); return d; };

  async function dadosPessoa(b, papel) {
    const d = { nome: texto(b.nome, 100, "nome completo"), tel: String(b.tel || "").replace(/\D/g, ""), instituicao: null, categoria: null, periodos: [], per_ida: null, per_volta: null };
    exigir([10, 11].includes(d.tel.length), "Digite o telefone com DDD.");
    if (papel === "aluno") {
      d.instituicao = (await um("SELECT nome FROM instituicoes WHERE lower(nome)=lower(?)", String(b.instituicao || "")))?.nome;
      exigir(d.instituicao, "Escolha a instituição.");
      exigir(["Aluno", "Estagiário"].includes(b.categoria), "Escolha a categoria.");
      d.categoria = b.categoria;
      d.periodos = TURNOS.filter(t => Array.isArray(b.periodos) && b.periodos.includes(t));
      exigir(d.periodos.length, "Marque ao menos um período.");
      d.per_ida = b.per_ida || d.periodos[0];
      d.per_volta = b.per_volta || d.periodos[0];
      exigir(d.periodos.includes(d.per_ida) && d.periodos.includes(d.per_volta), "A ida e a volta devem usar os períodos marcados.");
    }
    return d;
  }
  const validade = v => {
    exigir(R.diaValido(v), "Data de validade inválida.");
    exigir(v >= hoje(), "A validade deve ser hoje ou depois.");
    exigir(v <= R.somaDias(hoje(), 1100), "Use uma validade de no máximo três anos.");
    return v;
  };
  const pessoa = async id => { const u = (await um("SELECT * FROM usuarios WHERE id=?", +id)); exigir(u, "Pessoa não encontrada.", 404); return u; };
  const publico = u => ({ id: u.id, papel: u.papel, nome: u.nome, instituicao: u.instituicao, categoria: u.categoria,
    periodos: JSON.parse(u.periodos), per_ida: u.per_ida, per_volta: u.per_volta, trocar: !!u.trocar, valido_ate: u.valido_ate });
  const encerrarFuturo = async (id, filtro, ...p) => {
    const h = hoje();
    (await run(`DELETE FROM excecoes WHERE usuario=? AND dia>=? ${filtro}`, id, h, ...p));
    (await run(`DELETE FROM repeticoes WHERE usuario=? AND de>=? ${filtro}`, id, h, ...p));
    (await run(`UPDATE repeticoes SET ate=? WHERE usuario=? AND ate>=? ${filtro}`, R.somaDias(h, -1), id, h, ...p));
  };

  // --- Acesso ---
  async function reservar(chave, max) {
    // Conta e confere no mesmo comando: pedidos simultâneos não passam do limite.
    contadas?.push(chave);
    const l = (await um(TENTATIVA + " RETURNING n", chave, relogio(), JANELA, JANELA));
    exigir(l.n <= max, "Muitas tentativas. Aguarde 15 minutos e tente de novo.", 429);
  }
  async function abrirSessao(c, u) {
    const token = randomBytes(32).toString("hex"), seg = (await config()).acesso[u.papel] * 3600;
    (await run("INSERT INTO sessoes(token,usuario,expira) VALUES(?,?,?)", sha(token), u.id, relogio() + seg * 1000));
    c.sessao = token;
  }
  const semAdmin = async () => !(await um("SELECT 1 FROM usuarios WHERE papel='admin'"));
  // O Master é o primeiro administrador ativo. Fica anotado em config para não mudar se outro mais antigo voltar.
  const idMaster = async () => {
    const id = Number((await um("SELECT valor FROM config WHERE chave='master'"))?.valor);
    if (id && (await um("SELECT 1 AS x FROM usuarios WHERE id=? AND papel='admin' AND inativo_desde IS NULL", id))) return id;
    const p = (await um("SELECT id FROM usuarios WHERE papel='admin' AND inativo_desde IS NULL ORDER BY id LIMIT 1"));
    if (!p) return 0;
    (await run("INSERT INTO config(chave,valor) VALUES('master',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", String(p.id)));
    return Number(p.id);
  };
  const ehMaster = async u => u.papel === "admin" && u.id === (await idMaster());
  const soMaster = async (eu, ...l) => exigir(!l.some(u => u.papel === "admin" && u.id !== eu.id) || (await ehMaster(eu)), "Só o Master pode criar, alterar ou remover administradores.", 403);
  // O Master decide o que os administradores podem fazer; ele próprio pode tudo.
  const PODERES = ["excluir", "renovar", "bloquear", "avisar", "relatorios"];
  const poderes = async u => { const m = (await ehMaster(u)), p = (await config()).permissoes; return Object.fromEntries(PODERES.map(x => [x, m || p[x] !== false])); };
  const exigirPoder = async (u, x) => exigir((await poderes(u))[x], "O Master não liberou esta ação para administradores.", 403);
  const pinPeloCpf = async papel => papel !== "admin" && (await config()).pinInicial === "cpf";
  function validarSegredo(s, papel, cpf) {
    if (papel === "admin") exigir(typeof s === "string" && s.length >= 10 && s.length <= 200, "A senha da administração precisa ter ao menos 10 caracteres.");
    else {
      exigir(/^\d{6}$/.test(s || ""), "O PIN precisa ter 6 números.");
      exigir(!R.pinFraco(s) && !cpf.includes(s), "Esse PIN é fácil de adivinhar. Evite sequências, repetições e partes do CPF.");
    }
  }

  const onibus = rastreio({ con, R, relogio, agora, hoje, exigir, registrar, notificar, empurrar, contexto, movimentoDia, ativoEm, config, sinais, realtime });

  const rotas = [
    ...onibus.rotas,
    ["GET", "/api/estado", null, async c => {
      const { responsavel, contato, retencaoMeses, pausa, pinInicial } = (await config());
      return { demo, configurar: (await semAdmin()), eu: c.eu ? { ...publico(c.eu), master: (await ehMaster(c.eu)), pode: c.eu.papel === "admin" ? (await poderes(c.eu)) : undefined } : null,
        pausa: c.eu && pausa.ativa ? pausa.recado : null, pinCpf: c.eu?.papel === "admin" && pinInicial === "cpf", perfis: c.eu ? (await cadastros(c.eu)).filter(u => !u.inativo_desde).map(publico) : [], hoje: hoje(), privacidade: { responsavel, contato, retencaoMeses },
        termo: c.eu?.papel === "aluno" ? (await situacaoTermo(c.eu)) : null,
        naoLidas: c.eu ? (await um(`SELECT COUNT(*)::int n FROM notificacoes WHERE lida=0 AND ${DA_PESSOA}`, c.eu.cpf, c.eu.papel === "admin")).n : 0 };
    }],
    ["POST", "/api/configurar", null, async c => {
      exigir((await semAdmin()), "O sistema já foi configurado.", 409);
      (await reservar("ip:" + c.ip, 60));
      exigir(codigo.length >= 8, "Defina o segredo CODIGO_INSTALACAO, com 8 caracteres ou mais, e publique de novo.", 409);
      exigir(sha(String(c.b.codigo || "").trim()) === sha(codigo), "Código de instalação incorreto. É o segredo CODIGO_INSTALACAO do GitHub.", 403);
      const nome = texto(c.b.nome, 100, "nome"), cpf = String(c.b.cpf || "").replace(/\D/g, "");
      exigir(R.cpfValido(cpf), "CPF inválido. Confira os números.");
      validarSegredo(c.b.senha, "admin", cpf);
      const hash = await gerarHash(c.b.senha);
      exigir((await semAdmin()), "O sistema já foi configurado.", 409);
      const id = Number((await run("INSERT INTO usuarios(papel,nome,cpf,hash,trocar,criado_em,ciencia_em) VALUES('admin',?,?,?,0,?,?)", nome, cpf, hash, hoje(), agora())).lastInsertRowid);
      (await registrar(id, "Instalação do sistema"));
      (await abrirSessao(c, { id, papel: "admin" }));
      return {};
    }],
    ["POST", "/api/entrar", null, async c => {
      const cpf = String(c.b.cpf || "").replace(/\D/g, "").slice(0, 11), ip = "ip:" + c.ip;
      (await reservar(ip, 60));
      (await reservar("cpf:" + cpf, 5));
      const ativos = (await q("SELECT * FROM usuarios WHERE cpf=? AND inativo_desde IS NULL ORDER BY papel, instituicao", cpf));
      const possiveis = [ativos.find(u => u.papel === "admin"), ativos.find(u => u.papel !== "admin")];
      const certos = await Promise.all(possiveis.map(u => confere(String(c.b.senha || "").slice(0, 200), u?.hash || HASH_FALSO)));
      const u = possiveis.find((u, i) => u && certos[i]);
      exigir(u, "CPF ou PIN incorreto. Confira e tente de novo.", 401);
      (await run("DELETE FROM tentativas WHERE chave=?", "cpf:" + cpf));
      (await run("UPDATE tentativas SET n=n-1 WHERE chave=?", ip));
      (await abrirSessao(c, u));
      if (u.papel !== "aluno") (await registrar(u.id, "Entrou no sistema"));
      return {};
    }],
    // A tela de entrada confere o CPF antes do PIN. O limite por conexão impede testar listas de CPFs; passou dele, a tela volta ao aviso geral.
    ["POST", "/api/cpf", null, async c => {
      const cpf = String(c.b.cpf || "").replace(/\D/g, "").slice(0, 11);
      if (!R.cpfValido(cpf)) return { cadastrado: false };
      (await reservar("consulta:" + c.ip, 30));
      return { cadastrado: !!(await um("SELECT 1 AS x FROM usuarios WHERE cpf=? AND inativo_desde IS NULL LIMIT 1", cpf)) };
    }],
    ["POST", "/api/sair", "todos", async c => { (await run("DELETE FROM sessoes WHERE token=?", c.token)); c.sessao = ""; return {}; }],
    ["POST", "/api/perfil", "todos", async c => {
      const u = (await cadastros(c.eu)).find(u => u.id === c.b.id && !u.inativo_desde);
      exigir(u, "Cadastro não encontrado.", 404);
      (await run("DELETE FROM sessoes WHERE token=?", c.token));
      (await abrirSessao(c, u));
      return {};
    }],
    ["POST", "/api/trocar-pin", "todos", async c => {
      // No primeiro acesso a pessoa acabou de entrar com o PIN inicial: não é preciso pedir de novo.
      if (!c.eu.trocar) {
        (await reservar("troca:" + c.eu.id, 5));
        exigir(await confere(String(c.b.atual || "").slice(0, 200), c.eu.hash), "O PIN ou a senha atual está incorreto.", 403);
      }
      validarSegredo(c.b.novo, c.eu.papel, c.eu.cpf);
      exigir(!await confere(c.b.novo, c.eu.hash), `Escolha ${c.eu.papel === "admin" ? "uma senha" : "um PIN"} diferente do atual.`);
      exigir(c.eu.ciencia_em || c.b.ciente === true, "Confirme que leu o aviso de privacidade.");
      const hash = await gerarHash(c.b.novo);
      (await paraCada(c.eu, "UPDATE usuarios SET hash=?, trocar=0, ciencia_em=COALESCE(ciencia_em,?) WHERE id=?", hash, agora()));
      (await paraCada(c.eu, "DELETE FROM sessoes WHERE usuario=?"));
      (await run("DELETE FROM tentativas WHERE chave=?", "troca:" + c.eu.id));
      (await registrar(c.eu.id, "Trocou o PIN ou a senha", c.eu.id));
      (await abrirSessao(c, c.eu));
      return {};
    }],
    ["POST", "/api/termo", "aluno", async c => {
      const t = (await situacaoTermo(c.eu));
      exigir(c.b.aceito === true, "Marque que leu e aceita o termo.");
      exigir(c.b.versao === t.versao, "O termo mudou. Atualize a tela e leia de novo.", 409);
      if (!t.pendente) return {};
      (await transacao(async () => {
        (await paraCada(c.eu, "UPDATE usuarios SET termo_em=?, termo_versao=? WHERE papel='aluno' AND id=?", agora(), t.versao));
        (await registrar(c.eu.id, "Aceitou o termo de responsabilidade", c.eu.id, "versão " + t.versao));
      }));
      return {};
    }],
    ["GET", "/api/meus-dados", "todos", async c => {
      const { hash, ...dados } = c.eu, id = c.eu.id;
      c.res.setHeader("Content-Disposition", 'attachment; filename="meus-dados.json"');
      return { cadastro: dados, excecoes: (await q("SELECT * FROM excecoes WHERE usuario=?", id)), repeticoes: (await q("SELECT * FROM repeticoes WHERE usuario=?", id)),
        presencas: (await q("SELECT * FROM presencas WHERE usuario=?", id)), notificacoes: (await q("SELECT titulo,corpo,criada,lida FROM notificacoes WHERE usuario=?", id)),
        rastreamentos: (await q("SELECT dia,turno,dir,iniciada_em,encerrada_em,motivo FROM rastreamento_viagens WHERE motorista_id=?", id)) };
    }],
    ["GET", "/api/avisos", "todos", async c => (await q(`SELECT n.id,titulo,corpo,criada,lida,u.instituicao,n.usuario,CASE WHEN chave LIKE 'lembrete-%' THEN right(chave,10) END dia FROM notificacoes n JOIN usuarios u ON u.id=n.usuario WHERE ${DA_PESSOA} ORDER BY n.id DESC LIMIT 100`, c.eu.cpf, c.eu.papel === "admin"))],
    ["POST", "/api/avisos/lidos", "todos", async c => { (await run(`UPDATE notificacoes SET lida=1 WHERE id<=? AND ${DA_PESSOA}`, Number(c.b.ate) || 0, c.eu.cpf, c.eu.papel === "admin")); return {}; }],
    ["GET", "/api/push", "todos", async () => ({ chave: (await chaves(con)).publica })],
    ["POST", "/api/push", "todos", async c => {
      exigir(endpointValido(c.b.endpoint), "Este navegador não é compatível com as notificações.");
      (await run("INSERT INTO inscricoes(endpoint,usuario) VALUES(?,?) ON CONFLICT(endpoint) DO UPDATE SET usuario=excluded.usuario", c.b.endpoint, c.eu.id));
      return {};
    }],
    ["POST", "/api/push/remover", "todos", async c => { (await run("DELETE FROM inscricoes WHERE endpoint=? AND usuario=?", String(c.b.endpoint), c.eu.id)); return {}; }],

    // --- Aluno ---
    ["GET", "/api/inicio", "aluno", async c => {
      const h = hoje(), ctx = (await contexto(h, R.somaDias(h, 91), c.eu.id)), { prazos, pausa } = (await config()), proximos = [];
      for (let d = R.somaDias(h, 1), i = 0; i < 90 && proximos.length < 5; i++, d = R.somaDias(d, 1))
        if (R.diaSemana(d) % 6) proximos.push(diaDoAluno(c.eu, d, ctx, prazos, pausa));
      return { agora: agora(), valido_ate: c.eu.valido_ate, hoje: diaDoAluno(c.eu, h, ctx, prazos, pausa), proximos, pausa: pausa.ativa ? pausa.recado : null };
    }],
    ["GET", "/api/agenda", "aluno", async c => {
      const dias = R.diasDoMes(mesValido(c.url.searchParams.get("mes"))), ctx = (await contexto(dias[0], dias.at(-1), c.eu.id)), { prazos, pausa } = (await config());
      return dias.map(d => diaDoAluno(c.eu, d, ctx, prazos, pausa));
    }],
    ["POST", "/api/programar", "aluno", async c => {
      const { op, repetir = "nao", ate } = c.b, o = Number.isInteger(op) && op !== R.A_CONFIRMAR && OPCOES[op], per = JSON.parse(c.eu.periodos);
      const dias = (await validarDias(c.b.dias, (await bloqueiosTodos())));
      const fim = c.eu.valido_ate;
      exigir(!vencidoEm(c.eu, dias.at(-1)), `Seu cadastro vale até ${fim && R.dataBR(fim)}. Para programar depois disso, renove pessoalmente na Sec. de Educação.`, 409);
      exigir(o, "Escolha como vai usar o ônibus.");
      const ida = o.ida ? c.b.ida : null, volta = o.volta ? c.b.volta : null;
      exigir((!o.ida || per.includes(ida)) && (!o.volta || per.includes(volta)), "Escolha um turno do seu cadastro.");
      exigir(["nao", "semana", "todos"].includes(repetir), "Repetição inválida.");
      if (repetir !== "nao") {
        exigir(R.diaValido(ate) && ate >= dias.at(-1), "A data final da repetição deve ser igual ou posterior aos dias escolhidos.");
        exigir(ate <= R.somaDias(hoje(), 366), "Repita por no máximo um ano.");
        exigir(!vencidoEm(c.eu, ate), `Repita no máximo até ${fim && R.dataBR(fim)}, quando seu cadastro vence.`);
      }
      (await alterarProgramacao(c.eu, dias, async () => {
        const semanas = new Set();
        for (const d of dias) {
          if (repetir === "nao") {
            (await run("INSERT INTO excecoes(usuario,dia,op,ida,volta) VALUES(?,?,?,?,?) ON CONFLICT(usuario,dia) DO UPDATE SET op=excluded.op, ida=excluded.ida, volta=excluded.volta", c.eu.id, d, op, ida, volta));
            continue;
          }
          (await run("DELETE FROM excecoes WHERE usuario=? AND dia=?", c.eu.id, d));
          const s = repetir === "todos" ? -1 : R.diaSemana(d);
          if (semanas.has(s)) continue;
          semanas.add(s);
          // A repetição nova substitui a anterior dali em diante, para não sobrar uma escondida por baixo.
          const mesma = s === -1 ? "" : "AND semana=?", qual = s === -1 ? [] : [s];
          (await run(`DELETE FROM repeticoes WHERE usuario=? AND de>=? ${mesma}`, c.eu.id, d, ...qual));
          (await run(`UPDATE repeticoes SET ate=? WHERE usuario=? AND ate>=? ${mesma}`, R.somaDias(d, -1), c.eu.id, d, ...qual));
          (await run("INSERT INTO repeticoes(usuario,semana,de,ate,op,ida,volta) VALUES(?,?,?,?,?,?,?)", c.eu.id, s, d, ate, op, ida, volta));
        }
      }));
      return {};
    }],
    ["POST", "/api/desfazer", "aluno", async c => {
      const dias = (await validarDias(c.b.dias, (await bloqueiosTodos())));
      (await alterarProgramacao(c.eu, dias, async () => { for (const d of dias) (await run("DELETE FROM excecoes WHERE usuario=? AND dia=?", c.eu.id, d)); }));
      return {};
    }],
    ["POST", "/api/encerrar", "aluno", async c => {
      const r = (await um("SELECT * FROM repeticoes WHERE id=? AND usuario=?", Number(c.b.id) || 0, c.eu.id));
      exigir(r, "Repetição não encontrada.", 404);
      const dia = diaOk(c.b.dia);
      exigir(dia >= hoje(), "Não é possível alterar dias passados.");
      (await alterarProgramacao(c.eu, [r.ate], async () => {
        if (dia <= r.de) (await run("DELETE FROM repeticoes WHERE id=?", r.id));
        else (await run("UPDATE repeticoes SET ate=? WHERE id=?", R.somaDias(dia, -1), r.id));
      }));
      return {};
    }],

    ["GET", "/api/bloqueios", "aluno", async () => {
      // Inclui as datas anuais criadas pela administração que estão próximas e caem em dia útil.
      const h = hoje(), aj = (await ajustes()), util = o => { for (let d = o.de; d <= o.ate; d = R.somaDias(d, 1)) if (R.diaSemana(d) % 6) return true; return false; };
      const anuais = R.chavesFeriado(aj).map(c => R.proximaOcorrencia(c, h, aj)).filter(o => o?.proprio && o.ativo && o.de <= R.somaDias(h, 60) && util(o));
      return [...(await q("SELECT de,ate,motivo FROM bloqueios WHERE ate>=?", h)), ...anuais.map(o => ({ de: o.de, ate: o.ate, motivo: o.nome }))].sort((a, b) => a.de < b.de ? -1 : 1);
    }],

    // --- Motorista ---
    ["GET", "/api/embarque", "motorista admin", async c => {
      const dia = diaOk(c.url.searchParams.get("dia") || hoje());
      exigir(c.eu.papel === "admin" || (dia >= hoje() && dia <= R.somaDias(hoje(), 1)), "O motorista vê apenas hoje e amanhã.", 403);
      const { viagens, motivo } = (await movimentoDia(dia));
      return { dia, hoje: hoje(), motivo, viagens };
    }],
    ["POST", "/api/embarque", "motorista admin", async c => {
      const dia = diaOk(c.b.dia), { dir, id, embarcou } = c.b;
      exigir(DIRECOES.includes(dir) && [true, false, null].includes(embarcou), "Registro inválido.");
      exigir(dia <= hoje() && (c.eu.papel === "admin" || dia === hoje()), "A presença só pode ser marcada no dia da viagem.", 409);
      const u = (await pessoa(id)), turno = u.papel === "aluno" && ativoEm(u, dia) && R.resolver(u.id, dia, (await contexto(dia, dia, u.id)))[dir];
      exigir(turno, "Esta pessoa não está mais na lista. Atualize a tela.", 409);
      if (embarcou === null) (await run("DELETE FROM presencas WHERE usuario=? AND dia=? AND dir=?", u.id, dia, dir));
      else (await run("INSERT INTO presencas(usuario,dia,dir,turno,embarcou) VALUES(?,?,?,?,?) ON CONFLICT(usuario,dia,dir) DO UPDATE SET turno=excluded.turno, embarcou=excluded.embarcou", u.id, dia, dir, turno, +embarcou));
      return {};
    }],

    // Atraso de hoje: avisa só quem está na lista daquela viagem.
    ["POST", "/api/atraso", "motorista admin", async c => {
      const { turno, dir, min } = c.b, h = hoje(), motivo = c.b.motivo ? texto(c.b.motivo, 120, "motivo") : "";
      exigir(TURNOS.includes(turno) && DIRECOES.includes(dir), "Escolha a viagem.");
      exigir([0, 10, 15, 20, 30, 45, 60].includes(min), "Escolha o tempo de atraso.");
      const lista = (await movimentoDia(h)).viagens[turno][dir];
      exigir(lista.length, "Não há passageiros nesta viagem hoje.", 409);
      const tempo = min === 60 ? "cerca de 1 hora" : min ? `cerca de ${min} minutos` : "";
      const ids = (await transacao(async () => {
        (await registrar(c.eu.id, "Avisou atraso", null, `${dir}, ${turno}: ${tempo || "sem previsão"}`));
        return (await notificar(lista.map(p => p.id), "Ônibus atrasado", `A ${dir} da ${turno.toLowerCase()} de hoje, ${R.dataBR(h).slice(0, 5)}, vai atrasar${tempo ? " " + tempo : ". Ainda não há previsão"}.${motivo ? ` Motivo: ${motivo.replace(/\.+$/, "")}.` : ""}`));
      }));
      empurrar(ids);
      return { avisados: ids.length };
    }],

    // --- Administração ---
    ["GET", "/api/admin/dia", "admin", async c => (await movimentoDia(diaOk(c.url.searchParams.get("dia") || hoje())))],
    ["GET", "/api/admin/uso", "admin", async c => (await uso(c.url.searchParams.get("de"), c.url.searchParams.get("ate")))],
    ["GET", "/api/admin/uso.csv", "admin", async c => {
      await exigirPoder(c.eu, "relatorios");
      const r = (await uso(c.url.searchParams.get("de"), c.url.searchParams.get("ate")));
      const cel = v => { v = String(v ?? ""); return '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"'; };
      const linhas = [["Período", `${R.dataBR(r.de)} a ${R.dataBR(r.ate)}`], [], ["Nome", "Instituição", "Categoria", "Idas programadas", "Voltas programadas", "Embarques", "Faltas"],
        ...r.pessoas.map(p => [p.nome, p.instituicao, p.categoria, p.ida, p.volta, p.embarques, p.faltas]), [],
        ["Instituição", "Alunos", "Idas", "Voltas", "Embarques", "Faltas"], ...r.instituicoes.map(i => [i.nome, i.alunos, i.ida, i.volta, i.embarques, i.faltas]), [],
        ["Turno", "Idas", "Voltas", "Total"], ...TURNOS.map(t => [t, r.porTurno[t].ida, r.porTurno[t].volta, r.porTurno[t].ida + r.porTurno[t].volta])];
      (await registrar(c.eu.id, "Baixou a planilha de uso", null, `${R.dataBR(r.de)} a ${R.dataBR(r.ate)}`));
      c.res.setHeader("Content-Type", "text/csv; charset=utf-8");
      c.res.setHeader("Content-Disposition", `attachment; filename="transporte-${r.de}-a-${r.ate}.csv"`);
      return "\uFEFF" + linhas.map(l => l.map(cel).join(";")).join("\r\n");
    }],
    ["GET", "/api/admin/copias", "master", async () => copias.listar()],
    ["POST", "/api/admin/copias", "master", async c => {
      await copias.criar("manual", relogio());
      await copias.manter();
      (await registrar(c.eu.id, "Fez uma cópia de segurança"));
      return await copias.listar();
    }],
    ["POST", "/api/admin/copias/restaurar", "master", async c => {
      const alvo = (await copias.listar()).find(x => x.nome === c.b.nome);
      exigir(alvo, "Cópia não encontrada. Atualize a tela.", 404);
      (await reservar("restaura:" + c.eu.id, 5));
      exigir(await confere(String(c.b.senha || "").slice(0, 200), c.eu.hash), "Senha incorreta.", 403);
      await copias.criar("antes-de-restaurar", relogio());
      exigir(await copias.restaurar(alvo.nome), "Esta cópia não tem um acesso de administração. Escolha outra.", 409);
      await copias.manter();
      (await run("DELETE FROM tentativas WHERE chave=?", "restaura:" + c.eu.id));
      (await registrar(c.eu.id, "Restaurou uma cópia de segurança", null, `cópia de ${R.dataBR(alvo.quando.slice(0, 10))} às ${alvo.quando.slice(11)}`));
      c.sessao = "";
      return {};
    }],
    // Leva os dados de todos: pede a senha de novo e fica no registro.
    ["POST", "/api/admin/copias/baixar", "master", async c => {
      const alvo = (await copias.listar()).find(x => x.nome === c.b.nome);
      exigir(alvo, "Cópia não encontrada. Atualize a tela.", 404);
      await reservar("restaura:" + c.eu.id, 5);
      exigir(await confere(String(c.b.senha || "").slice(0, 200), c.eu.hash), "Senha incorreta.", 403);
      await run("DELETE FROM tentativas WHERE chave=?", "restaura:" + c.eu.id);
      await registrar(c.eu.id, "Baixou uma cópia de segurança", null, `cópia de ${R.dataBR(alvo.quando.slice(0, 10))} às ${alvo.quando.slice(11)}`);
      return await copias.ler(alvo.nome);
    }],

    // --- Só do Master: acessos e comando ---
    ["GET", "/api/admin/acessos", "master", async c => {
      const l = new Map(), ordem = ["admin", "motorista", "aluno"];
      for (const s of (await q("SELECT s.expira, u.id, u.nome, u.papel, u.instituicao FROM sessoes s JOIN usuarios u ON u.id=s.usuario WHERE s.expira>? ORDER BY s.expira DESC", relogio()))) {
        const x = l.get(s.id) || { id: s.id, nome: s.nome, papel: s.papel, instituicao: s.instituicao, master: s.id === c.eu.id, aparelhos: 0,
          ate: new Date(Number(s.expira)).toLocaleString("sv-SE", { timeZone: "America/Fortaleza" }).slice(0, 16).replace(" ", "T") };
        x.aparelhos++; l.set(s.id, x);
      }
      return [...l.values()].sort((a, b) => ordem.indexOf(a.papel) - ordem.indexOf(b.papel) || a.nome.localeCompare(b.nome, "pt-BR"));
    }],
    ["POST", "/api/admin/acessos/encerrar", "master", async c => {
      const u = (await pessoa(c.b.id));
      exigir(u.id !== c.eu.id, "Para sair do seu acesso, use o botão Sair.");
      await run("DELETE FROM sessoes WHERE usuario=?", u.id);
      await registrar(c.eu.id, "Desconectou a pessoa", u.id);
      return {};
    }],
    // Continua só o aparelho de quem pediu e os motoristas que estão transmitindo uma viagem.
    ["POST", "/api/admin/desconectar", "master", async c => {
      const quais = "token<>? AND usuario NOT IN (SELECT motorista_id FROM rastreamento_viagens WHERE status='ativa')";
      const n = new Set((await q(`SELECT usuario FROM sessoes WHERE ${quais} AND expira>?`, c.token, relogio())).map(x => x.usuario)).size;
      await run(`DELETE FROM sessoes WHERE ${quais}`, c.token);
      await registrar(c.eu.id, "Desconectou todos", null, n + (n === 1 ? " pessoa" : " pessoas"));
      return { pessoas: n };
    }],
    ["POST", "/api/admin/master", "master", async c => {
      const u = (await pessoa(c.b.id));
      exigir(u.papel === "admin" && u.id !== c.eu.id, "Escolha outro administrador.");
      exigir(!u.inativo_desde, "Este administrador está desativado.", 409);
      exigir(!u.trocar, "Esta pessoa ainda não criou a própria senha. Peça que ela entre uma vez antes.", 409);
      await reservar("passa:" + c.eu.id, 5);
      exigir(await confere(String(c.b.senha || "").slice(0, 200), c.eu.hash), "Senha incorreta.", 403);
      await run("DELETE FROM tentativas WHERE chave=?", "passa:" + c.eu.id);
      await transacao(async () => {
        await run("INSERT INTO config(chave,valor) VALUES('master',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", String(u.id));
        await registrar(c.eu.id, "Passou o Master", u.id);
      });
      return {};
    }],
    // Inclusão pela administração: vale mesmo depois do prazo e só acrescenta ou troca o que foi escolhido.
    ["POST", "/api/admin/incluir", "admin", async c => {
      const dia = diaOk(c.b.dia), u = await pessoa(c.b.id), ctx = await contexto(dia, dia), novo = {};
      exigir(u.papel === "aluno", "Escolha um aluno.");
      exigir(dia >= hoje() && dia <= R.somaDias(hoje(), 366), "Só é possível incluir de hoje em diante.");
      const m = R.semTransporte(dia, ctx.bloqueios, ctx.ajustes);
      exigir(!m, `Não há transporte em ${R.dataBR(dia)}: ${m}.`, 409);
      exigir(ativoEm(u, dia), vencidoEm(u, dia) ? "O cadastro deste aluno está vencido nesta data. Renove em Pessoas." : "Este cadastro está desativado.", 409);
      const r = R.resolver(u.id, dia, ctx), per = JSON.parse(u.periodos), outros = (await alunos()).filter(x => x.cpf === u.cpf && x.id !== u.id && ativoEm(x, dia));
      for (const dir of DIRECOES) {
        const t = c.b[dir];
        if (!t || t === r[dir]) continue;
        exigir(per.includes(t), "Escolha um turno do cadastro deste aluno.");
        const rep = outros.find(x => R.resolver(x.id, dia, ctx)[dir] === t);
        exigir(!rep, `Esta pessoa já está na ${dir} (${t}) pelo cadastro ${rep?.instituicao}.`, 409);
        novo[dir] = t;
      }
      const mudou = DIRECOES.filter(d => novo[d]).map(d => `${d}, ${novo[d]}`).join("; ");
      exigir(mudou, "Escolha a ida, a volta ou as duas.");
      const ida = novo.ida || r.ida, volta = novo.volta || r.volta, op = ida && volta ? 0 : volta ? 2 : r.op === R.A_CONFIRMAR ? R.A_CONFIRMAR : 1;
      const ids = await transacao(async () => {
        await run("INSERT INTO excecoes(usuario,dia,op,ida,volta) VALUES(?,?,?,?,?) ON CONFLICT(usuario,dia) DO UPDATE SET op=excluded.op, ida=excluded.ida, volta=excluded.volta", u.id, dia, op, ida, volta);
        await registrar(c.eu.id, "Incluiu na viagem", u.id, `${R.dataBR(dia)}: ${mudou}`);
        return await notificar([u.id], "Viagem incluída pela administração", `Você está na lista de ${R.dataBR(dia)}: ${mudou}.`);
      });
      empurrar(ids);
      return {};
    }],
    ["GET", "/api/admin/pessoas", "admin", async () => {
      const l = (await q("SELECT * FROM usuarios ORDER BY lower(nome), id")), t = (await termo()), aceitos = new Map(), master = await idMaster();
      for (const u of l) if (u.papel === "aluno" && u.termo_em && !(aceitos.get(u.cpf)?.termo_versao >= u.termo_versao)) aceitos.set(u.cpf, u);
      return l.map(u => ({ ...publico(u), master: u.id === master, tel: u.tel, cpf: `***.${u.cpf.slice(3, 6)}.${u.cpf.slice(6, 9)}-**`, inativo: u.inativo_desde,
        termo: u.papel === "aluno" && t.texto ? { pendente: aceitos.get(u.cpf)?.termo_versao !== t.versao, em: aceitos.get(u.cpf)?.termo_em || null } : null }));
    }],
    ["POST", "/api/admin/pessoas", "admin", async c => {
      const papel = c.b.papel;
      exigir(["aluno", "motorista", "admin"].includes(papel), "Escolha o tipo de acesso.");
      await soMaster(c.eu, { papel });
      const cpf = String(c.b.cpf || "").replace(/\D/g, "");
      exigir(R.cpfValido(cpf), "CPF inválido. Confira os números.");
      const valido = papel === "aluno" && c.b.valido_ate ? validade(c.b.valido_ate) : null;
      const d = (await dadosPessoa(c.b, papel)), padrao = (await pinPeloCpf(papel)), pin = padrao ? pinPadrao(cpf) : novoPin(), hash = await gerarHash(pin);
      const outros = (await cadastros({ cpf, papel })), ja = outros[0];
      exigir(!outros.some(u => u.papel === papel && u.instituicao === d.instituicao), papel === "aluno"
        ? `Este CPF já está cadastrado em ${d.instituicao}. Escolha outra instituição ou edite o cadastro existente.` : "Este CPF já tem esse tipo de acesso.", 409);
      const id = Number((await run("INSERT INTO usuarios(papel,nome,cpf,tel,instituicao,categoria,periodos,per_ida,per_volta,hash,trocar,ciencia_em,criado_em,valido_ate) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        papel, d.nome, cpf, d.tel, d.instituicao, d.categoria, JSON.stringify(d.periodos), d.per_ida, d.per_volta, ja?.hash || hash, ja ? ja.trocar : 1, ja?.ciencia_em || null, hoje(), valido)).lastInsertRowid);
      (await registrar(c.eu.id, `Cadastrou ${papel}`, id));
      return { id, padrao: padrao && !ja, pin: ja || padrao ? null : pin };
    }],
    ["PUT", "/api/admin/pessoas/:id", "admin", async c => {
      const u = (await pessoa(c.id));
      await soMaster(c.eu, u);
      const d = (await dadosPessoa(c.b, u.papel));
      exigir(u.papel !== "aluno" || !(await cadastros(u)).some(x => x.id !== u.id && x.papel === "aluno" && x.instituicao === d.instituicao), `Este CPF já tem outro cadastro em ${d.instituicao}.`, 409);
      const novos = (await transacao(async () => {
        (await run("UPDATE usuarios SET nome=?,tel=?,instituicao=?,categoria=?,periodos=?,per_ida=?,per_volta=? WHERE id=?",
          d.nome, d.tel, d.instituicao, d.categoria, JSON.stringify(d.periodos), d.per_ida, d.per_volta, u.id));
        const tirados = JSON.parse(u.periodos).filter(p => !d.periodos.includes(p));
        for (const p of tirados) (await encerrarFuturo(u.id, "AND (ida=? OR volta=?)", p, p));
        (await registrar(c.eu.id, "Editou o cadastro", u.id));
        return tirados.length ? (await notificar([u.id], "Seu cadastro mudou", `Você não usa mais o transporte da ${tirados.join(" e da ").toLowerCase()}. Confira sua agenda e programe de novo os dias afetados.`)) : [];
      }));
      empurrar(novos);
      return {};
    }],
    // Renovação presencial: só a administração muda a validade.
    ["POST", "/api/admin/pessoas/:id/renovar", "admin", async c => {
      await exigirPoder(c.eu, "renovar");
      const u = (await pessoa(c.id)), ate = c.b.ate ? validade(c.b.ate) : null;
      exigir(u.papel === "aluno", "Só alunos e estagiários têm validade.");
      if (ate === u.valido_ate) return { avisados: 0 };
      const ids = (await transacao(async () => {
        const venceu = vencidoEm(u, hoje());
        // O que estava programado para depois do vencimento é descartado: a pessoa programa de novo.
        if (venceu) {
          (await run("DELETE FROM excecoes WHERE usuario=? AND dia>?", u.id, u.valido_ate));
          (await run("DELETE FROM repeticoes WHERE usuario=? AND de>?", u.id, u.valido_ate));
          (await run("UPDATE repeticoes SET ate=? WHERE usuario=? AND ate>?", u.valido_ate, u.id, u.valido_ate));
        }
        (await run("UPDATE usuarios SET valido_ate=? WHERE id=?", ate, u.id));
        (await registrar(c.eu.id, "Alterou a validade do cadastro", u.id, `${u.valido_ate ? R.dataBR(u.valido_ate) : "sem validade"} para ${ate ? R.dataBR(ate) : "sem validade"}`));
        if (!u.valido_ate || u.inativo_desde || ate && ate < u.valido_ate) return [];
        return (await notificar([u.id], "Cadastro renovado", `Seu cadastro em ${u.instituicao} ${ate ? "vale até " + R.dataBR(ate) : "não tem mais data para vencer"}.${venceu ? " Programe de novo as suas viagens." : ""}`));
      }));
      empurrar(ids);
      return { avisados: ids.length };
    }],
    ["POST", "/api/admin/pessoas/:id/pin", "admin", async c => {
      const u = (await pessoa(c.id));
      exigir(u.id !== c.eu.id, "Troque a sua própria senha na tela Conta.");
      await soMaster(c.eu, u);
      const padrao = (await pinPeloCpf(u.papel)), pin = padrao ? pinPadrao(u.cpf) : novoPin(), hash = await gerarHash(pin);
      (await paraCada(u, "UPDATE usuarios SET hash=?, trocar=1 WHERE id=?", hash));
      (await paraCada(u, "DELETE FROM sessoes WHERE usuario=?"));
      (await run("DELETE FROM tentativas WHERE chave=?", "cpf:" + u.cpf));
      (await registrar(c.eu.id, padrao ? "Voltou o PIN para o padrão" : u.papel === "admin" ? "Gerou nova senha provisória" : "Gerou novo PIN provisório", u.id));
      return { padrao, pin: padrao ? null : pin };
    }],
    ["POST", "/api/admin/pessoas/desativar", "admin", async c => {
      const l = (await escolhidas(c.b.ids)).filter(u => !u.inativo_desde);
      exigir(!l.some(u => u.id === c.eu.id), "Você não pode desativar o próprio acesso.");
      await soMaster(c.eu, ...l);
      await transacao(async () => { for (const u of l) await desativar(c.eu.id, u); });
      return { desativados: l.length };
    }],
    ["POST", "/api/admin/pessoas/:id/ativo", "admin", async c => {
      const u = (await pessoa(c.id));
      exigir(u.id !== c.eu.id, "Você não pode desativar o próprio acesso.");
      await soMaster(c.eu, u);
      (await transacao(async () => {
        if (!c.b.ativo) return await desativar(c.eu.id, u);
        await run("UPDATE usuarios SET inativo_desde=NULL WHERE id=?", u.id);
        await registrar(c.eu.id, "Reativou o acesso", u.id);
      }));
      return {};
    }],
    ["DELETE", "/api/admin/pessoas/:id", "admin", async c => {
      await exigirPoder(c.eu, "excluir");
      const u = (await pessoa(c.id));
      exigir(u.id !== c.eu.id, "Você não pode excluir o próprio acesso.");
      await soMaster(c.eu, u);
      (await transacao(async () => {
        (await run("DELETE FROM tentativas WHERE chave=?", "cpf:" + u.cpf));
        (await run("DELETE FROM usuarios WHERE id=?", u.id));
        (await registrar(c.eu.id, "Excluiu a pessoa e seus dados", u.id));
      }));
      return {};
    }],
    ["GET", "/api/admin/instituicoes", "admin", async () => (await q("SELECT nome FROM instituicoes ORDER BY nome")).map(x => x.nome)],
    ["POST", "/api/admin/instituicoes", "admin", async c => {
      const nome = texto(c.b.nome, 80, "nome da instituição");
      (await run("INSERT INTO instituicoes(nome) VALUES(?) ON CONFLICT DO NOTHING", nome));
      return { nome: (await um("SELECT nome FROM instituicoes WHERE lower(nome)=lower(?)", nome)).nome };
    }],
    ["GET", "/api/admin/bloqueios", "admin", async () => (await q("SELECT * FROM bloqueios ORDER BY de DESC"))],
    ["POST", "/api/admin/bloqueios", "admin", async c => {
      await exigirPoder(c.eu, "bloquear");
      const de = diaOk(c.b.de), ate = diaOk(c.b.ate || de), motivo = texto(c.b.motivo, 120, "motivo");
      exigir(ate >= de, "A data final deve ser igual ou posterior à inicial.");
      exigir(ate <= R.somaDias(de, 366), "Bloqueie no máximo um ano por vez.");
      exigir(de >= hoje(), "Bloqueie a partir de hoje.");
      if (c.b.anual) {
        exigir(ate <= R.somaDias(de, 180), "Uma data anual pode durar no máximo seis meses.");
        const aj = (await ajustes()), ja = R.chavesFeriado(aj).map(x => R.ocorrencia(x, +de.slice(0, 4), aj)).find(o => o?.ativo && o.de === de && o.ate === ate);
        exigir(!ja, `Esta data já se repete todo ano: ${ja?.nome}. Altere na lista de feriados.`, 409);
        const ids = (await transacao(async () => {
          (await registrar(c.eu.id, "Criou data anual", null, `${motivo}: ${R.dataBR(de)}${ate === de ? "" : " a " + R.dataBR(ate)}`));
          return (await mudarFeriados(motivo, async () => (await gravarFeriado("m" + randomBytes(6).toString("hex"), +de.slice(0, 4), true, { ativo: true, de: de.slice(5), ate: ate.slice(5), nome: motivo }))));
        }));
        empurrar(ids);
        return { avisados: ids.length };
      }
      const ids = (await transacao(async () => {
        const id = Number((await run("INSERT INTO bloqueios(de,ate,motivo) VALUES(?,?,?)", de, ate, motivo)).lastInsertRowid);
        (await registrar(c.eu.id, "Bloqueou datas", null, `${de} a ${ate}`));
        return (await avisarBloqueio({ id, de, ate, motivo }));
      }));
      empurrar(ids);
      return { avisados: ids.length };
    }],
    ["GET", "/api/admin/feriados", "admin", async () => {
      const aj = (await ajustes());
      return R.chavesFeriado(aj).map(x => R.proximaOcorrencia(x, hoje(), aj)).filter(o => o && (o.ativo || !o.proprio || o.unico)).sort((a, b) => a.de < b.de ? -1 : 1);
    }],
    ["PUT", "/api/admin/feriados", "admin", async c => {
      await exigirPoder(c.eu, "bloquear");
      const { chave, ano, todos, ativo } = c.b, h = hoje(), aj = (await ajustes()), o = R.chavesFeriado(aj).includes(chave) && R.proximaOcorrencia(chave, h, aj);
      exigir(o, "Feriado não encontrado.", 404);
      exigir(o.ano === ano, "A lista mudou. Atualize a tela.", 409);
      exigir(typeof todos === "boolean", "Diga se a mudança vale só uma vez ou todos os anos.");
      exigir(typeof ativo === "boolean", "Diga se haverá ônibus.");
      let { de, ate, nome } = o;
      if (ativo) {
        de = diaOk(c.b.de); ate = diaOk(c.b.ate || de); nome = texto(c.b.nome, 120, "nome");
        exigir(+de.slice(0, 4) === ano, `Escolha uma data de ${ano}.`);
        exigir(ate >= de, "A data final deve ser igual ou posterior à inicial.");
        exigir(ate <= R.somaDias(de, 180), "Uma data anual pode durar no máximo seis meses.");
        exigir(o.de >= h || de === o.de, "Este feriado já começou. Altere só a data final ou o nome.");
        exigir(de >= h || de === o.de, "Escolha uma data a partir de hoje.");
        exigir(ate >= h, "A data final deve ser hoje ou depois.");
      }
      const santa = chave === "santa", normal = santa && R.ocorrencia("santa", ano).de, movel = santa && de === normal && ate === normal;
      exigir(!santa || !todos || movel || !ativo, "A Sexta-feira Santa muda de dia a cada ano. Altere a data só em " + ano + ".");
      const ids = (await transacao(async () => {
        (await registrar(c.eu.id, ativo ? "Alterou feriado" : "Liberou transporte em feriado", null, `${nome}, ${R.dataBR(de)}${ate === de ? "" : " a " + R.dataBR(ate)}, ${todos ? "todos os anos" : "só em " + ano}`));
        return (await mudarFeriados(nome, async () => (await gravarFeriado(chave, ano, todos, { ativo, nome, de: movel || santa && !ativo ? null : de.slice(5), ate: movel || santa && !ativo ? null : ate.slice(5) }))));
      }));
      empurrar(ids);
      return { avisados: ids.length };
    }],
    ["PUT", "/api/admin/bloqueios/:id", "admin", async c => {
      await exigirPoder(c.eu, "bloquear");
      const b = (await um("SELECT * FROM bloqueios WHERE id=?", +c.id)), h = hoje();
      exigir(b, "Bloqueio não encontrado.", 404);
      exigir(b.ate >= h, "Este bloqueio já terminou e não pode ser alterado.");
      const de = diaOk(c.b.de), ate = diaOk(c.b.ate || de), motivo = texto(c.b.motivo, 120, "motivo");
      exigir(ate >= de, "A data final deve ser igual ou posterior à inicial.");
      exigir(ate <= R.somaDias(de, 366), "Bloqueie no máximo um ano por vez.");
      exigir(b.de >= h || de === b.de, "Este bloqueio já começou. Altere só a data final ou o motivo.");
      exigir(de === b.de || de >= h, "Bloqueie a partir de hoje.");
      exigir(ate >= h, "A data final deve ser hoje ou depois.");
      const ids = (await transacao(async () => {
        (await run("UPDATE bloqueios SET de=?, ate=?, motivo=? WHERE id=?", de, ate, motivo, b.id));
        (await registrar(c.eu.id, "Alterou bloqueio", null, `${b.de} a ${b.ate} para ${de} a ${ate}`));
        if (de === b.de && ate === b.ate) return [];
        // Quem ainda não tinha sido avisado recebe o aviso comum; os demais, o de mudança.
        const novos = (await avisarBloqueio({ id: b.id, de, ate, motivo })), ini = [b.de, de].sort()[0], fim = [b.ate, ate].sort()[1];
        const demais = (await avisaveis(ini > h ? ini : h, fim, (await q("SELECT * FROM bloqueios WHERE id<>?", b.id)))).filter(id => !novos.includes(id));
        const p = (x, y) => x === y ? R.dataBR(x) : `${R.dataBR(x)} a ${R.dataBR(y)}`;
        return [...novos, ...(await notificar(demais, "Datas sem transporte mudaram", `Antes: ${p(b.de, b.ate)}. Agora: ${p(de, ate)}. Motivo: ${motivo}. Nos dias liberados, o que você já tinha programado volta a valer. Confira sua agenda.`))];
      }));
      empurrar(ids);
      return { avisados: ids.length };
    }],
    ["DELETE", "/api/admin/bloqueios/:id", "admin", async c => {
      await exigirPoder(c.eu, "bloquear");
      const b = (await um("SELECT * FROM bloqueios WHERE id=?", +c.id));
      exigir(b, "Bloqueio não encontrado.", 404);
      const ids = (await transacao(async () => {
        (await run("DELETE FROM bloqueios WHERE id=?", b.id));
        (await registrar(c.eu.id, "Removeu bloqueio", null, `${b.de} a ${b.ate}`));
        if (b.ate < hoje()) return [];
        const afetados = (await avisaveis(b.de > hoje() ? b.de : hoje(), b.ate, (await bloqueiosTodos())));
        return (await notificar(afetados, "Transporte liberado", `O bloqueio de ${R.dataBR(b.de)} a ${R.dataBR(b.ate)} foi removido. O que você já tinha programado volta a valer. Confira sua agenda.`));
      }));
      empurrar(ids);
      return { avisados: ids.length };
    }],
    ["GET", "/api/admin/comunicados", "admin", async () => (await q("SELECT * FROM comunicados ORDER BY id DESC LIMIT 100"))],
    ["POST", "/api/admin/comunicados", "admin", async c => {
      await exigirPoder(c.eu, "avisar");
      const titulo = texto(c.b.titulo, 100, "título"), corpo = texto(c.b.texto, 2000, "mensagem");
      const quem = c.b.ids ? new Set((await escolhidas(c.b.ids)).map(u => u.id)) : null, dest = quem ? "Pessoas escolhidas" : c.b.dest;
      exigir(quem || ["Todos", ...TURNOS, "Alunos", "Estagiários"].includes(dest), "Escolha os destinatários.");
      const ids = (await transacao(async () => {
        const alvo = umPorPessoa((await alunos()).filter(u => !u.inativo_desde && (quem ? quem.has(u.id) : dest === "Todos" || dest === u.categoria + "s" || JSON.parse(u.periodos).includes(dest))));
        exigir(!quem || alvo.length, "Nenhuma das pessoas escolhidas recebe avisos.");
        (await run("INSERT INTO comunicados(dest,titulo,texto,criado,enviados) VALUES(?,?,?,?,?)", dest, titulo, corpo, agora(), alvo.length));
        (await registrar(c.eu.id, "Publicou comunicado", null, dest));
        return (await notificar(alvo, titulo, corpo));
      }));
      empurrar(ids);
      return { enviados: ids.length };
    }],
    ["GET", "/api/admin/config", "master", async () => ({ ...(await config()), termo: (await termo()).texto, modeloTermo: MODELO_TERMO })],
    ["PUT", "/api/admin/config", "master", async c => {
      const b = c.b, n = { prazos: {} }, atual = (await config());
      b.prazos ??= atual.prazos; // o que a tela não envia continua como está
      for (const t of TURNOS) {
        n.prazos[t] = {};
        for (const d of DIRECOES) {
          const p = b.prazos?.[t]?.[d];
          exigir(p && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.hora) && typeof p.vespera === "boolean", `Prazo inválido: ${t}, ${d}.`);
          n.prazos[t][d] = { hora: p.hora, vespera: p.vespera };
        }
      }
      b.retencaoMeses ??= atual.retencaoMeses;
      exigir(Number.isInteger(b.retencaoMeses) && b.retencaoMeses >= 3 && b.retencaoMeses <= 60, "A guarda dos dados deve ficar entre 3 e 60 meses.");
      n.retencaoMeses = b.retencaoMeses;
      const antes = atual.acesso, dado = b.acesso ?? antes;
      n.acesso = {};
      for (const [papel, nome, dias] of [["admin", "administrador", 30], ["motorista", "motorista", 30], ["aluno", "aluno", 90]]) {
        exigir(Number.isInteger(dado[papel]) && dado[papel] >= 1 && dado[papel] <= dias * 24, `O tempo do ${nome} deve ficar entre 1 hora e ${dias} dias.`);
        n.acesso[papel] = dado[papel];
      }
      n.toleranciaRastreio = b.toleranciaRastreio ?? atual.toleranciaRastreio;
      exigir(Number.isInteger(n.toleranciaRastreio) && n.toleranciaRastreio >= 5 && n.toleranciaRastreio <= 120, "O rastreamento sem sinal deve ser encerrado entre 5 e 120 minutos.");
      n.permissoes = Object.fromEntries(PODERES.map(x => {
        const p = (b.permissoes ?? atual.permissoes)[x];
        exigir(typeof p === "boolean", "Diga o que o administrador pode fazer.");
        return [x, p];
      }));
      n.pinInicial = b.pinInicial ?? atual.pinInicial;
      exigir(["sorteado", "cpf"].includes(n.pinInicial), "Escolha o PIN inicial.");
      const pausa = b.pausa ?? atual.pausa;
      exigir(typeof pausa.ativa === "boolean" && typeof pausa.recado === "string" && pausa.recado.length <= 300, "O recado da pausa pode ter até 300 caracteres.");
      n.pausa = { ativa: pausa.ativa, recado: pausa.recado.trim() };
      exigir(!n.pausa.ativa || n.pausa.recado, "Escreva o recado que os alunos vão ver durante a pausa.");
      n.responsavel = b.responsavel === undefined ? atual.responsavel : texto(b.responsavel, 120, "responsável pelos dados");
      n.contato = b.contato === undefined ? atual.contato : texto(b.contato, 120, "contato do responsável");
      const novo = typeof b.termo === "string" ? b.termo.trim() : (await termo()).texto;
      exigir(novo.length <= 6000, "Termo: use no máximo 6000 caracteres.");
      (await transacao(async () => {
        (await gravarConfig(con, n));
        // Tempo menor vale também para quem já está conectado; tempo maior, só na próxima entrada.
        for (const papel in n.acesso) if (n.acesso[papel] < antes[papel]) {
          const ate = relogio() + n.acesso[papel] * 36e5;
          (await run("UPDATE sessoes SET expira=? WHERE expira>? AND usuario IN (SELECT id FROM usuarios WHERE papel=?)", ate, ate, papel));
        }
        // O acesso não pode vencer no meio da viagem.
        (await run("UPDATE sessoes SET expira=GREATEST(expira,?) WHERE expira>? AND usuario IN (SELECT motorista_id FROM rastreamento_viagens WHERE status='ativa')", relogio() + 6 * 36e5, relogio()));
        (await registrar(c.eu.id, "Alterou os ajustes", null, Object.entries({ prazos: "prazos", acesso: "tempo para desconectar", permissoes: "permissões do administrador", pinInicial: "PIN inicial", pausa: n.pausa.ativa ? "pausa ligada" : "pausa desligada", retencaoMeses: "limpeza dos registros", toleranciaRastreio: "rastreamento" }).filter(([k]) => JSON.stringify(n[k]) !== JSON.stringify(atual[k])).map(x => x[1]).join(", ") || null));
        if (novo === (await termo()).texto) return;
        const v = (await run("INSERT INTO termos(texto,criado) VALUES(?,?)", novo, agora())).lastInsertRowid;
        (await registrar(c.eu.id, novo ? "Publicou o termo de responsabilidade" : "Retirou o termo de responsabilidade", null, "versão " + v));
      }));
      return {};
    }],
    // Cem por vez, das mais novas para as mais antigas. O nome vale para quem fez e para quem recebeu a ação.
    ["GET", "/api/admin/auditoria", "master", async c => {
      const g = x => c.url.searchParams.get(x) || "", de = g("de") && diaOk(g("de")), ate = g("ate") && diaOk(g("ate")), sa = t => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), nome = sa(g("nome").trim());
      let filtro = "", ids = [];
      if (nome) {
        ids = (await q("SELECT id, nome FROM usuarios")).filter(u => sa(u.nome).includes(nome)).map(u => u.id);
        if (!ids.length) return [];
        exigir(ids.length <= 500, "Muitas pessoas com esse nome. Digite mais letras.");
        const s = ids.map(() => "?").join(",");
        filtro = `AND (a.quem IN (${s}) OR a.alvo IN (${s}))`;
      }
      return (await q(`SELECT a.id, a.quando, a.acao, a.detalhe, a.alvo, q.nome quem, x.nome "alvoNome" FROM auditoria a
        LEFT JOIN usuarios q ON q.id=a.quem LEFT JOIN usuarios x ON x.id=a.alvo WHERE a.id<? AND a.quando>=? AND a.quando<=? ${filtro} ORDER BY a.id DESC LIMIT 100`, Number(g("antes")) || 2147483647, de, (ate || "9999") + "T99", ...ids, ...ids));
    }],
  ].map(([m, p, papel, fn]) => ({ m, re: new RegExp("^" + p.replaceAll(".", "\\.").replace(":id", "(\\d+)") + "$"), papel, fn }));

  // --- Rotina periódica: lembretes, limpeza por prazo de guarda ---
  async function rotina() {
    const umaVez = async ([id], titulo, corpo, chave) => feitos.has(id + "|" + chave) ? [] : await notificar([id], titulo, corpo, chave);
    const t = agora(), h = hoje(), cfg = (await config()), amanha = R.somaDias(h, 1), ctx = (await contexto(h, amanha)), avisar = [];
    // Só os avisos que esta rodada poderia repetir. O banco também recusa aviso repetido.
    const feitos = new Set((await q("SELECT usuario, chave FROM notificacoes WHERE chave LIKE 'validade-%' OR chave IN (?,?,?,?)", ...[h, amanha].flatMap(d => ["lembrete-ida-" + d, "lembrete-volta-" + d]))).map(x => x.usuario + "|" + x.chave));
    for (const b of (await q("SELECT * FROM bloqueios WHERE ate>=?", h))) avisar.push(...(await transacao(async () => (await avisarBloqueio(b)))));
    const emTresHoras = new Date(relogio() + 3 * 3600e3).toLocaleString("sv-SE", { timeZone: "America/Fortaleza" }).slice(0, 16).replace(" ", "T");
    for (const u of (await alunos())) {
      if (u.inativo_desde) continue;
      if (u.valido_ate) {
        const fim = R.dataBR(u.valido_ate), como = "A renovação é presencial, na Sec. de Educação.";
        const caso = vencidoEm(u, h) ? ["venceu", "Seu cadastro venceu", `O cadastro em ${u.instituicao} venceu em ${fim}. ${como} Até lá, não é possível programar viagens.`]
          : h >= R.somaDias(u.valido_ate, -7) ? ["7", "Seu cadastro está vencendo", `O cadastro em ${u.instituicao} vale até ${fim}. ${como}`]
          : h >= R.somaDias(u.valido_ate, -30) ? ["30", "Renove seu cadastro", `O cadastro em ${u.instituicao} vale até ${fim}. ${como}`] : null;
        if (caso) avisar.push(...(await umaVez([u.id], caso[1], caso[2], `validade-${u.valido_ate}-${caso[0]}`)));
      }
      if (cfg.pausa.ativa) continue; // sem lembrete do que não dá para responder
      for (const d of [h, R.somaDias(h, 1)]) {
        if (vencidoEm(u, d)) continue;
        const r = R.resolver(u.id, d, ctx);
        const caso = r.estado === "nao-informado" ? ["ida", u.per_ida] : r.op === R.A_CONFIRMAR ? ["volta", u.per_volta] : null;
        if (!caso) continue;
        const l = R.limite(d, caso[1], caso[0], cfg.prazos);
        if (t >= l || emTresHoras < l) continue;
        const ate = `até ${R.dataBR(l.slice(0, 10)).slice(0, 5)} às ${l.slice(11)}`, dia = R.dataBR(d).slice(0, 5);
        avisar.push(...(caso[0] === "ida"
          ? (await umaVez([u.id], "Programe seu transporte", `Você ainda não informou se vai no ônibus em ${dia}. Responda ${ate}.`, "lembrete-ida-" + d))
          : (await umaVez([u.id], "Confirme sua volta", `Sua volta de ${dia} está a confirmar. Responda ${ate}.`, "lembrete-volta-" + d))));
      }
    }
    empurrar([...new Set(avisar)]);
    const c = new Date(h + "T12:00:00Z");
    c.setUTCMonth(c.getUTCMonth() - cfg.retencaoMeses);
    const corte = c.toISOString().slice(0, 10);
    for (const [tab, col] of [["excecoes", "dia"], ["repeticoes", "ate"], ["presencas", "dia"], ["bloqueios", "ate"], ["notificacoes", "criada"], ["comunicados", "criado"], ["auditoria", "quando"]])
      (await run(`DELETE FROM ${tab} WHERE ${col}<?`, corte));
    (await run("DELETE FROM usuarios WHERE inativo_desde<?", corte));
    await onibus.limpar();
    await copias.diaria(relogio());
    (await run("DELETE FROM sessoes WHERE expira<?", relogio()));
    (await run("DELETE FROM tentativas WHERE inicio<?", relogio() - JANELA));
  }


  return { rotas, rotina, situacaoTermo, ehMaster };
}

// db: { q, um, run, transacao(fn) }. site: endereço das telas. depois(promessa): trabalho que continua após a resposta.
export function criarApp({ db, relogio = Date.now, site = "", codigo = "", depois = p => p, realtime = null }) {
  const origem = site ? new URL(site).origin : "*";
  const CORS = { "Access-Control-Allow-Origin": origem, "Access-Control-Allow-Headers": "content-type, x-sessao", "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Expose-Headers": "content-disposition, x-sessao", "Access-Control-Max-Age": "86400", Vary: "Origin" };
  const enviar = ids => ids.length && depois(acordar(db, [...new Set(ids)], site || "https://localhost").catch(e => console.error(e)));

  // A posição já está gravada quando sai pelo Realtime; se o aviso falhar, a próxima corrige.
  const transmitir = sinais => sinais.length && depois((async () => { for (const s of sinais) await db.q("SELECT realtime.send(?::text::jsonb, 'posicao', ?::text, true)", JSON.stringify(s.dados), s.canal); })().catch(e => console.error(e)));

  async function tratar(con, req, url, contadas, aparelhos, sinais) {
    const n = nucleo({ con, relogio, codigo, contadas, aparelhos, sinais, realtime }), cab = {};
    const r = n.rotas.find(r => r.m === req.method && r.re.test(url.pathname));
    exigir(r, "Página não encontrada.", 404);
    const c = { url, id: r.re.exec(url.pathname)[1], b: {}, ip: String(req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "local", res: { setHeader: (k, v) => { cab[k] = v; } } };
    const tk = req.headers.get("x-sessao") || "";
    if (/^[0-9a-f]{64}$/.test(tk)) {
      c.token = sha(tk);
      c.eu = await con.um("SELECT u.* FROM sessoes s JOIN usuarios u ON u.id=s.usuario WHERE s.token=? AND s.expira>? AND u.inativo_desde IS NULL", c.token, relogio());
    }
    if (r.papel) {
      exigir(c.eu, "Sua sessão terminou. Entre de novo.", 401);
      exigir(r.papel === "todos" || r.papel.split(" ").includes(c.eu.papel) || r.papel === "master" && c.eu.papel === "admin", "Seu acesso não permite esta ação.", 403);
      exigir(!c.eu.trocar || ["/api/trocar-pin", "/api/sair"].includes(url.pathname), "Crie seu novo PIN antes de continuar.", 403);
        exigir(r.papel !== "master" || (await n.ehMaster(c.eu)), "Só o Master acessa os Ajustes.", 403);
        exigir(c.eu.papel !== "aluno" || ["/api/termo", "/api/trocar-pin", "/api/sair", "/api/perfil", "/api/meus-dados", "/api/push/remover"].includes(url.pathname) || !(await n.situacaoTermo(c.eu)).pendente,
          "Leia e aceite o termo de responsabilidade para continuar.", 428);
    }
    if (req.method !== "GET") c.b = req.dados;
    const saida = await r.fn(c);
    if (c.sessao !== undefined) cab["x-sessao"] = c.sessao;
    if (typeof saida === "string") return [saida, cab];
    return [JSON.stringify(saida), { "Content-Type": "application/json; charset=utf-8", ...cab }];
  }
  async function dados(req) {
    exigir(String(req.headers.get("content-type") || "").startsWith("application/json"), "Formato inválido.", 415);
    const t = await req.text();
    exigir(t.length < 65536, "Conteúdo grande demais.", 413);
    if (!t) return {};
    try { const j = JSON.parse(t); if (j && typeof j === "object") return j; } catch { /* abaixo */ }
    throw new Erro(400, "Dados inválidos.");
  }

  async function rotina() {
    const aparelhos = [], sinais = [];
    await db.transacao(async con => {
      await con.q("SELECT pg_advisory_xact_lock(7301)");
      await nucleo({ con, relogio, codigo, aparelhos, sinais }).rotina();
    });
    await transmitir(sinais);
    await enviar(aparelhos);
  }

  async function atender(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const base = { ...CORS, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    const contadas = [], aparelhos = [], sinais = [];
    try {
      // O Supabase coloca o nome da função antes do caminho.
      const url = new URL(req.url);
      url.pathname = url.pathname.replace(/^.*?(?=\/api\/)/, "");
      if (url.pathname === "/api/rotina" && req.method === "POST") {
        const s = await db.um("SELECT valor FROM config WHERE chave='rotina'");
        exigir(s && sha(req.headers.get("x-rotina") || "") === sha(s.valor), "Página não encontrada.", 404);
        await rotina();
        return new Response("{}", { headers: { ...base, "Content-Type": "application/json" } });
      }
      const pedido = { method: req.method, headers: req.headers, dados: req.method === "GET" ? {} : await dados(req) };
      // O acesso fica fora da transação: a tentativa vale na hora e ninguém espera a conferência do PIN de outra pessoa.
      const direto = req.method === "GET" || ["/api/entrar", "/api/cpf", "/api/trocar-pin"].includes(url.pathname);
      const [corpo, cab] = direto ? await tratar(db, pedido, url, null, aparelhos, sinais) : await db.transacao(async con => {
        await con.q("SELECT pg_advisory_xact_lock(7301)"); // uma gravação por vez, como na versão de computador
        return await tratar(con, pedido, url, contadas, aparelhos, sinais);
      });
      transmitir(sinais);
      enviar(aparelhos);
      return new Response(corpo, { headers: { ...base, ...cab } });
    } catch (e) {
      const nosso = e instanceof Erro;
      if (!nosso) console.error(e);
      // O pedido foi desfeito, mas a tentativa continua valendo.
      for (const k of contadas) await db.run(TENTATIVA, k, relogio(), JANELA, JANELA).catch(x => console.error(x));
      return new Response(JSON.stringify({ erro: nosso ? e.message : "Erro interno. Tente de novo." }), { status: nosso ? e.status : 500, headers: { ...base, "Content-Type": "application/json; charset=utf-8" } });
    }
  }
  return { atender, rotina };
}
