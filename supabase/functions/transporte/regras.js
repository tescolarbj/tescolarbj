// Regra única de programação. Todas as telas e contagens passam por resolver().
export const TURNOS = ["Matutino", "Vespertino", "Noturno"];
export const DIRECOES = ["ida", "volta"];
export const OPCOES = [
  { nome: "Ida e volta", ida: true, volta: true },
  { nome: "Somente ida", ida: true, volta: false },
  { nome: "Somente volta", ida: false, volta: true },
  { nome: "Não utilizarei", ida: false, volta: false },
  { nome: "Ida; volta a confirmar", ida: true, volta: false },
];
export const A_CONFIRMAR = 4;

export const somaDias = (dia, n) => {
  const d = new Date(dia + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const diaSemana = dia => new Date(dia + "T12:00:00Z").getUTCDay();
export const diaValido = dia =>
  typeof dia === "string" && /^20\d\d-\d\d-\d\d$/.test(dia) &&
  !isNaN(new Date(dia + "T12:00:00Z")) && somaDias(dia, 0) === dia;
export const dataBR = dia => dia.split("-").reverse().join("/");

export function diasDoMes(mes) {
  const r = [];
  for (let d = mes + "-01"; d.startsWith(mes); d = somaDias(d, 1)) r.push(d);
  return r;
}

const FIXOS = {
  "01-01": "Confraternização Universal", "04-21": "Tiradentes", "05-01": "Dia do Trabalho",
  "09-07": "Independência", "10-03": "Mártires de Cunhaú e Uruaçu (RN)",
  "10-12": "Nossa Senhora Aparecida", "11-02": "Finados", "11-15": "Proclamação da República",
  "11-20": "Consciência Negra", "12-25": "Natal",
};
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const h = (19 * a + b - (b >> 2) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * (c >> 2) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), x = h + l - 7 * m + 114;
  return `${ano}-${String(Math.floor(x / 31)).padStart(2, "0")}-${String((x % 31) + 1).padStart(2, "0")}`;
}
// Data que se repete, no ano pedido: feriado do sistema ("MM-DD" ou "santa") ou criada pela administração.
// ajustes = linhas da tabela feriados. O ajuste só daquele ano vence o que vale dali em diante.
export function ocorrencia(chave, ano, ajustes = []) {
  const l = ajustes.filter(a => a.chave === chave);
  const a = l.find(a => a.unico && a.ano === ano) || l.filter(a => !a.unico && a.ano <= ano).sort((x, y) => y.ano - x.ano)[0];
  const base = chave === "santa" ? somaDias(pascoa(ano), -2).slice(5) : FIXOS[chave] ? chave : null;
  if (!a && !base) return null;
  const i = a?.de || base, f = a?.ate || i;
  let de = `${ano}-${i}`, ate = `${f < i ? ano + 1 : ano}-${f}`;
  // 29 de fevereiro só existe em ano bissexto.
  if (!diaValido(de)) de = ano + "-03-01";
  if (!diaValido(ate)) ate = ate.slice(0, 4) + "-02-28";
  if (de > ate) return null;
  return { chave, ano, de, ate, nome: a?.nome || FIXOS[chave] || "Sexta-feira Santa", ativo: a ? !!a.ativo : true, proprio: !base, unico: !!a?.unico };
}
export const chavesFeriado = (ajustes = []) => [...new Set([...Object.keys(FIXOS), "santa", ...ajustes.map(a => a.chave)])];
export function proximaOcorrencia(chave, hoje, ajustes = []) {
  const ano = +hoje.slice(0, 4);
  for (let y = ano - 1; y < ano + 9; y++) { const o = ocorrencia(chave, y, ajustes); if (o && o.ate >= hoje) return o; }
  return null;
}
const SEM_AJUSTES = [], prontos = new WeakMap();
export function feriado(dia, ajustes = SEM_AJUSTES) {
  const ano = +dia.slice(0, 4);
  if (!prontos.has(ajustes)) prontos.set(ajustes, new Map());
  const anos = prontos.get(ajustes);
  if (!anos.has(ano)) {
    const m = new Map();
    for (const c of chavesFeriado(ajustes)) for (const y of [ano - 1, ano]) {
      const o = ocorrencia(c, y, ajustes);
      if (o?.ativo) for (let d = o.de; d <= o.ate; d = somaDias(d, 1)) if (!m.has(d)) m.set(d, o.nome);
    }
    anos.set(ano, m);
  }
  return anos.get(ano).get(dia) || null;
}

// O fim de semana vem primeiro: feriado que cai nele não precisa ser informado.
export function semTransporte(dia, bloqueios, ajustes) {
  if (diaSemana(dia) % 6 === 0) return "Fim de semana";
  return bloqueios.find(b => dia >= b.de && dia <= b.ate)?.motivo || feriado(dia, ajustes);
}

export const repeticoesDoDia = (reps, dia) =>
  reps.filter(r => dia >= r.de && dia <= r.ate && (r.semana === -1 || r.semana === diaSemana(dia)));

// Ordem: sem transporte > exceção do dia > repetição mais recente > não informado.
// ctx = { bloqueios, ajustes: linhas de feriados, exc: Map("id|dia" -> linha), rep: Map(id -> linhas em ordem de criação) }
export function resolver(idAluno, dia, ctx) {
  const vazio = { dia, op: null, ida: null, volta: null };
  const motivo = semTransporte(dia, ctx.bloqueios, ctx.ajustes);
  if (motivo) return { ...vazio, estado: "sem-transporte", motivo };
  const e = ctx.exc.get(idAluno + "|" + dia);
  const p = e || repeticoesDoDia(ctx.rep.get(idAluno) || [], dia).at(-1);
  if (!p) return { ...vazio, estado: "nao-informado" };
  return { dia, estado: "programado", origem: e ? "dia" : "repeticao", op: p.op, ida: p.ida, volta: p.volta };
}

export function limite(dia, turno, dir, prazos) {
  const p = prazos[turno][dir];
  return (p.vespera ? somaDias(dia, -1) : dia) + "T" + p.hora;
}

export function cpfValido(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dig = n => {
    let s = 0;
    for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i);
    return ((s * 10) % 11) % 10;
  };
  return dig(9) === +c[9] && dig(10) === +c[10];
}

export const pinFraco = p =>
  /^(\d)\1+$/.test(p) || "01234567890".includes(p) || "09876543210".includes(p);
