import { tx, ligarTransmissor, iniciarRastreio, retomarRastreio, encerrarRastreio, abrirMapa } from "./rastreio.js";
const $ = s => document.querySelector(s), app = $("#app"), folha = $("#folha");
const S = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const M = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(" ");
const T = ["Manhã", "Tarde", "Noite"], OP = ["Ida e volta", "Só ida", "Só volta", "Não vou", "Vou na ida; confirmo a volta depois"];
const PAPEL = { aluno: "Aluno ou estagiário", motorista: "Motorista", admin: "Administrador" };
// Quem esta pessoa não pode alterar: o próprio acesso e, para quem não é o Master, os outros administradores.
const papelDe = p => p.master ? "Master" : PAPEL[p.papel], fixo = p => p.id === est.eu.id || p.papel === "admin" && !est.eu.master;
// O que o Master liberou para os administradores. O servidor confere de novo.
const pode = x => est.eu.pode?.[x] !== false, menuDe = e => e.papel === "admin" && !e.master ? "administrador" : e.papel;
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const dt = d => new Date(d + "T12:00:00Z");
const soma = (d, n) => { const x = dt(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const longa = d => `${S[dt(d).getUTCDay()]}, ${dt(d).getUTCDate()} de ${M[dt(d).getUTCMonth()]}`;
const curta = d => d.slice(8, 10) + "/" + d.slice(5, 7);
const br = d => d.slice(0, 10).split("-").reverse().join("/") + (d[10] ? " às " + d.slice(11, 16) : "");
const pl = (n, a, b) => `${n} ${n === 1 ? a : b}`;

// Endereço do servidor (config.js) e sessão guardada neste aparelho. O sw.js usa a mesma sessão para mostrar o aviso.
const API = String(self.API_TRANSPORTE || "").replace(/\/$/, "");
let sessao = (() => { try { return localStorage.getItem("sessao") || ""; } catch { return ""; } })();
async function guardarSessao(x) {
  sessao = x;
  try { x ? localStorage.setItem("sessao", x) : localStorage.removeItem("sessao"); } catch { /* vale só enquanto a tela estiver aberta */ }
  try { const c = await caches.open("acesso"); x ? await c.put("sessao", new Response(x)) : await c.delete("sessao"); } catch { /* o aviso aparece sem o texto */ }
}
async function pedir(m, u, b) {
  const r = await fetch(API + u, { method: m, headers: { ...(sessao && { "x-sessao": sessao }), ...(m !== "GET" && { "Content-Type": "application/json" }) }, body: m === "GET" ? undefined : JSON.stringify(b || {}) });
  const s = r.headers.get("x-sessao");
  if (s !== null) await guardarSessao(s);
  return r;
}
let est = {}, tela = "", dados = {}, sel = new Set();
const v = { dia: "", mes: "", aba: "dia", traj: "Todos", turno: "Todos", busca: "", fTurno: "Todos", fInst: "Todas", inativos: false, renovar: false, ord: "nome", desc: false, varios: false, per: "6", rde: "", rate: "", nomes: false, ajuste: "regras" };

async function api(m, u, b) {
  let r;
  try { r = await pedir(m, u, b); }
  catch { throw new Error("Sem conexão com o sistema. Nada foi salvo."); }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  if (r.status === 401 && est.eu || r.status === 428) { fechar(); await iniciar(); }
  throw Object.assign(new Error(j.erro || "Não foi possível concluir. Tente de novo."), { status: r.status });
}
let tMsg;
function avisar(t) { const e = $("#msg"); e.textContent = t; e.hidden = false; clearTimeout(tMsg); tMsg = setTimeout(() => e.hidden = true, 6000); }
// Logomarca desenhada (arquivos originais em marca-trilhus). O texto usa a cor do lugar onde aparece.
const MARCA_V = '<svg class="logo-v" role="img" aria-label="TRILHUS, Gestão e mobilidade escolar" viewBox="0 0 650 489.8"><g transform="translate(3 3)"><g transform="translate(195.3 0) scale(0.72) translate(-80 -66)"><path d="M148 366H178A22 22 0 0 1 200 388V416A22 22 0 0 1 178 438H148A22 22 0 0 1 126 416V388A22 22 0 0 1 148 366ZM334 366H364A22 22 0 0 1 386 388V416A22 22 0 0 1 364 438H334A22 22 0 0 1 312 416V388A22 22 0 0 1 334 366Z" fill="currentColor"/><path d="M166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#f0b41c"/><path d="M158 130H354A28 28 0 0 1 382 158V206A28 28 0 0 1 354 234H290V330A22 22 0 0 1 268 352H244A22 22 0 0 1 222 330V234H158A28 28 0 0 1 130 206V158A28 28 0 0 1 158 130Z" fill="#0b477d"/><path d="M135 310A29 29 0 1 0 193 310A29 29 0 1 0 135 310ZM319 310A29 29 0 1 0 377 310A29 29 0 1 0 319 310Z" fill="#ffffff"/></g><g transform="translate(0 311.8)"><g fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"><path transform="translate(0 0)" d="M9 9H75M42 9V101"/><path transform="translate(108 0)" d="M9 101V9H42A27 27 0 0 1 42 63H9M44 63L72 101"/><path transform="translate(212 0)" d="M9 9V101"/><path transform="translate(254 0)" d="M9 9V101H60"/><path transform="translate(346 0)" d="M9 9V101M75 9V101M9 55H75"/><path transform="translate(454 0)" d="M9 9V67A33 34 0 0 0 75 67V9"/><path transform="translate(562 0)" d="M70 27C65 14 53 9 41 9C24 9 12 18 12 32C12 64 73 45 73 77C73 92 59 101 42 101C26 101 14 94 9 81"/></g><g transform="translate(3 135.3) scale(0.4370)"><g fill="none" stroke="currentColor" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"><path transform="translate(0 0)" d="M66 15.300A38 38 0 1 0 76 43H46"/><path transform="translate(93 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(160 0)" d="M34 38C31 32 25 30 18.500 30C9 30 3 35 3 42C3 57 37 50 37 66C37 75 29 80 19 80C10 80 3 76 1 69"/><path transform="translate(215 0)" d="M12 10V66A14 14 0 0 0 26 80H31M0 30H29"/><path transform="translate(263 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 30V80M10 13C18 3 31 21 40 11"/><path transform="translate(330 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55Z"/><path transform="translate(421 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(512 0)" d="M0 30V80M0 52A18 22 0 0 1 36 52V80M36 52A18 22 0 0 1 72 52V80"/><path transform="translate(601 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55Z"/><path transform="translate(668 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM0 2V80"/><path transform="translate(735 0)" d="M3 30V80M3 9V9.200"/><path transform="translate(758 0)" d="M3 2V80"/><path transform="translate(781 0)" d="M3 30V80M3 9V9.200"/><path transform="translate(804 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 2V80"/><path transform="translate(871 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 30V80"/><path transform="translate(938 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 2V80"/><path transform="translate(1005 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(1096 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(1163 0)" d="M34 38C31 32 25 30 18.500 30C9 30 3 35 3 42C3 57 37 50 37 66C37 75 29 80 19 80C10 80 3 76 1 69"/><path transform="translate(1218 0)" d="M43 37.700A25 25 0 1 0 43 72.300"/><path transform="translate(1278 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55Z"/><path transform="translate(1345 0)" d="M3 2V80"/><path transform="translate(1368 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 30V80"/><path transform="translate(1435 0)" d="M0 30V80M0 53C1 38 11 30 25 31"/></g></g></g></g></svg>';
const MARCA_H = '<svg class="logo-h" role="img" aria-label="TRILHUS, Gestão e mobilidade escolar" viewBox="0 0 846.8 178"><g transform="translate(3 3)"><g transform="scale(0.4624) translate(-80 -66)"><path d="M148 366H178A22 22 0 0 1 200 388V416A22 22 0 0 1 178 438H148A22 22 0 0 1 126 416V388A22 22 0 0 1 148 366ZM334 366H364A22 22 0 0 1 386 388V416A22 22 0 0 1 364 438H334A22 22 0 0 1 312 416V388A22 22 0 0 1 334 366Z" fill="currentColor"/><path d="M166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#f0b41c"/><path d="M158 130H354A28 28 0 0 1 382 158V206A28 28 0 0 1 354 234H290V330A22 22 0 0 1 268 352H244A22 22 0 0 1 222 330V234H158A28 28 0 0 1 130 206V158A28 28 0 0 1 158 130Z" fill="#0b477d"/><path d="M135 310A29 29 0 1 0 193 310A29 29 0 1 0 135 310ZM319 310A29 29 0 1 0 377 310A29 29 0 1 0 319 310Z" fill="#ffffff"/></g><g transform="translate(196.8 0)"><g fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"><path transform="translate(0 0)" d="M9 9H75M42 9V101"/><path transform="translate(108 0)" d="M9 101V9H42A27 27 0 0 1 42 63H9M44 63L72 101"/><path transform="translate(212 0)" d="M9 9V101"/><path transform="translate(254 0)" d="M9 9V101H60"/><path transform="translate(346 0)" d="M9 9V101M75 9V101M9 55H75"/><path transform="translate(454 0)" d="M9 9V67A33 34 0 0 0 75 67V9"/><path transform="translate(562 0)" d="M70 27C65 14 53 9 41 9C24 9 12 18 12 32C12 64 73 45 73 77C73 92 59 101 42 101C26 101 14 94 9 81"/></g><g transform="translate(3 135.3) scale(0.4370)"><g fill="none" stroke="currentColor" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"><path transform="translate(0 0)" d="M66 15.300A38 38 0 1 0 76 43H46"/><path transform="translate(93 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(160 0)" d="M34 38C31 32 25 30 18.500 30C9 30 3 35 3 42C3 57 37 50 37 66C37 75 29 80 19 80C10 80 3 76 1 69"/><path transform="translate(215 0)" d="M12 10V66A14 14 0 0 0 26 80H31M0 30H29"/><path transform="translate(263 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 30V80M10 13C18 3 31 21 40 11"/><path transform="translate(330 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55Z"/><path transform="translate(421 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(512 0)" d="M0 30V80M0 52A18 22 0 0 1 36 52V80M36 52A18 22 0 0 1 72 52V80"/><path transform="translate(601 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55Z"/><path transform="translate(668 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM0 2V80"/><path transform="translate(735 0)" d="M3 30V80M3 9V9.200"/><path transform="translate(758 0)" d="M3 2V80"/><path transform="translate(781 0)" d="M3 30V80M3 9V9.200"/><path transform="translate(804 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 2V80"/><path transform="translate(871 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 30V80"/><path transform="translate(938 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 2V80"/><path transform="translate(1005 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(1096 0)" d="M0 55H50A25 25 0 1 0 43 72.300"/><path transform="translate(1163 0)" d="M34 38C31 32 25 30 18.500 30C9 30 3 35 3 42C3 57 37 50 37 66C37 75 29 80 19 80C10 80 3 76 1 69"/><path transform="translate(1218 0)" d="M43 37.700A25 25 0 1 0 43 72.300"/><path transform="translate(1278 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55Z"/><path transform="translate(1345 0)" d="M3 2V80"/><path transform="translate(1368 0)" d="M0 55A25 25 0 1 0 50 55A25 25 0 1 0 0 55ZM50 30V80"/><path transform="translate(1435 0)" d="M0 30V80M0 53C1 38 11 30 25 31"/></g></g></g></g></svg>';
const topo = (t, s) => `<header><img src="marca-branca.svg" alt="" width="38" height="38"><div><h1>${esc(t)}</h1><p>${esc(s)}</p></div></header>`;
const URL_LOGO = "https://site.bomjesus.rn.gov.br/img/logo-rodape.png", LOGO = '<footer class="pref"><img src="' + URL_LOGO + '" alt="Prefeitura de Bom Jesus" width="60" height="64"></footer>';
// Sem internet ou com o site da prefeitura fora do ar, o rodapé some em vez de mostrar imagem quebrada.
addEventListener("error", e => { const x = e.target.closest?.(".pref,.brasao"); if (x) x.hidden = true; }, true);
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICO = {
  inicio: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  agenda: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  avisos: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2 2 0 0 0 4 0"/>',
  conta: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7"/>',
  embarque: '<rect x="4" y="4" width="16" height="14" rx="3"/><path d="M4 12h16M8 18v2.5M16 18v2.5M8 15h.01M16 15h.01"/>',
  pessoas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.5 2.6 3.5 5.5"/>',
  bloqueios: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  comunicar: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
};
ICO.movimentacao = ICO.embarque;
ICO.onibus = ICO.embarque;
// Desenho cheio da tela aberta, usado só na barra do celular.
const CHEIO = {
  inicio: '<path class="ch" d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  agenda: '<rect class="ch" x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4"/><path class="fu" d="M6.5 10.5h11"/>',
  avisos: '<path class="ch" d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  conta: '<circle class="ch" cx="12" cy="8" r="4"/><path class="ch" d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7z"/>',
  onibus: '<rect class="ch" x="4" y="4" width="16" height="14" rx="3"/><path d="M8 18v2.5M16 18v2.5"/><rect class="fc" x="7" y="7.3" width="10" height="3.6" rx=".6"/><path class="fu" d="M8 14.7h.01M16 14.7h.01"/>',
  pessoas: '<circle class="ch" cx="9" cy="8" r="3.5"/><path class="ch" d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6z"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.5 2.6 3.5 5.5"/>',
  bloqueios: '<circle class="ch" cx="12" cy="12" r="9"/><path class="fu" d="M7 7l10 10"/>',
  comunicar: '<path class="ch" d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path class="fu" d="M7.5 9.3h9M7.5 12.8h5.5"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle class="ch" cx="16" cy="7" r="2.4"/><circle class="ch" cx="8" cy="17" r="2.4"/>',
  rastreio: '<path class="ch" d="M12 21.5s7-6.2 7-11.7A7 7 0 0 0 5 9.8c0 5.5 7 11.7 7 11.7z"/><circle class="fc" cx="12" cy="9.8" r="2"/>',
};
CHEIO.embarque = CHEIO.movimentacao = CHEIO.onibus;
ICO.rastreio = '<path d="M12 21.5s7-6.2 7-11.7A7 7 0 0 0 5 9.8c0 5.5 7 11.7 7 11.7z"/><circle cx="12" cy="9.8" r="2.5"/>';
const opts = (l, x) => l.map(o => Array.isArray(o) ? `<option value="${esc(o[0])}" ${o[0] === x ? "selected" : ""}>${esc(o[1])}</option>` : `<option ${o === x ? "selected" : ""}>${esc(o)}</option>`).join("");
const campoSel = (n, r, l, x, extra = "") => `<label>${r}<select name="${n}" ${extra}>${opts(l, x)}</select></label>`;
const btn = (a, t, d = "", c = "sec") => `<button type="button" class="${c}" data-a="${a}" ${d}>${t}</button>`;
// Tela sem conteúdo: o ônibus da marca com uma frase.
const onibusMarca = '<svg class="onibus-marca" viewBox="80 60 352 384" aria-hidden="true"><path fill="currentColor" d="M148 366H178A22 22 0 0 1 200 388V416A22 22 0 0 1 178 438H148A22 22 0 0 1 126 416V388A22 22 0 0 1 148 366ZM334 366H364A22 22 0 0 1 386 388V416A22 22 0 0 1 364 438H334A22 22 0 0 1 312 416V388A22 22 0 0 1 334 366Z"/><path d="M166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#f0b41c"/><path d="M158 130H354A28 28 0 0 1 382 158V206A28 28 0 0 1 354 234H290V330A22 22 0 0 1 268 352H244A22 22 0 0 1 222 330V234H158A28 28 0 0 1 130 206V158A28 28 0 0 1 158 130Z" fill="#0b477d"/><path d="M135 310A29 29 0 1 0 193 310A29 29 0 1 0 135 310ZM319 310A29 29 0 1 0 377 310A29 29 0 1 0 319 310Z" fill="#fff"/></svg>';
const vazio = (t, s) => `<div class="bx vazio"><svg viewBox="0 0 640 470" aria-hidden="true"><path class="via" d="M20 448H620"/><g transform="translate(64 0)"><path class="roda" d="M148 366H178A22 22 0 0 1 200 388V416A22 22 0 0 1 178 438H148A22 22 0 0 1 126 416V388A22 22 0 0 1 148 366ZM334 366H364A22 22 0 0 1 386 388V416A22 22 0 0 1 364 438H334A22 22 0 0 1 312 416V388A22 22 0 0 1 334 366Z"/><path d="M166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#f0b41c"/><path d="M158 130H354A28 28 0 0 1 382 158V206A28 28 0 0 1 354 234H290V330A22 22 0 0 1 268 352H244A22 22 0 0 1 222 330V234H158A28 28 0 0 1 130 206V158A28 28 0 0 1 158 130Z" fill="#0b477d"/><path d="M135 310A29 29 0 1 0 193 310A29 29 0 1 0 135 310ZM319 310A29 29 0 1 0 377 310A29 29 0 1 0 319 310Z" fill="#fff"/></g></svg><b>${t}</b><small>${s}</small></div>`;
const err = '<p class="erro" role="alert"></p>';
const fichas = (n, l, x, extra = "", tipo = "radio") => `<div class="fichas">${l.map(([a, t]) => `<label class="ficha"><input type="${tipo}" name="${n}" value="${esc(a)}" ${[].concat(x).includes(a) ? "checked" : ""} ${extra}>${esc(t)}</label>`).join("")}</div>`;
const juntar = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " e " + l.at(-1);
const maiuscula = t => t[0].toUpperCase() + t.slice(1);
const PRAZOS = `<div class="fichas">${[["6", "6 meses"], ["12", "1 ano"], ["0", "Não vence"]].map(([m, t]) => `<button type="button" class="ficha" data-a="validade" data-m="${m}">${t}</button>`).join("")}</div>`;
// Há pessoas com o mesmo nome: quem confirma precisa ver de quem se trata.
const quemE = p => `<div class="quem"><b>${esc(p.nome)}</b><span>${p.papel === "aluno" ? `${esc(p.categoria)}, ${esc(p.instituicao)}, ${juntar(p.periodos).toLowerCase()}` : papelDe(p)}</span><span>CPF ${p.cpf}</span></div>`;
// Movimentos curtos, só quando o aparelho permite animações.
const calmo = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
let origem = null, partida = null, despedida = false; // origem: botão tocado por último, de onde a folha nasce; partida: para onde ela volta ao fechar
// No computador, o cadastro abre ao lado da lista, que continua em uso. O resto abre no meio da tela.
const telaLarga = matchMedia("(min-width:1180px) and (min-height:480px)");
const aoLado = () => folha.open && folha.classList.contains("lateral");
const retrato = () => { const f = folha.querySelector("form"); return f ? new URLSearchParams(new FormData(f)).toString() : ""; };
let retratoInicial = "";
const mexido = () => aoLado() && retrato() !== retratoInicial; // há algo digitado e não salvo ao lado
const alterado = () => folha.open && !!folha.querySelector("form") && retrato() !== retratoInicial;
// Toda janela tem o título e o X presos em cima e os botões presos embaixo; só o meio rola.
function arrumar() {
  const parte = (c, ...x) => { const e = document.createElement("div"); e.className = c; e.append(...x); return e; };
  const t = folha.querySelector("h2"), f = folha.querySelector("form"), feito = folha.querySelector(".feito"), soltos = f ? [] : [...folha.children].filter(x => x.matches("button"));
  const pri = folha.querySelector(".pri"), sai = [...folha.children].find(x => x.matches("[data-a=fechar]:not(.pri)")), erro = folha.querySelector(".erro");
  if (f && pri) { f.setAttribute("id", "folha-form"); pri.setAttribute("form", "folha-form"); }
  const outros = soltos.filter(x => x !== pri && x !== sai), n = [pri, sai, ...outros].filter(Boolean).length, dois = n === 2 && !feito;
  if (sai) sai.className = "bot";
  const pe = parte("f-pe" + (dois ? " dois" : ""), ...[erro, ...dois ? [sai, ...outros, pri] : [pri, ...outros, sai]].filter(Boolean));
  const corpo = parte("f-corpo");
  if (!feito) t.remove();
  corpo.append(...folha.childNodes);
  folha.append(...feito ? [] : [parte("f-topo", t)], corpo, pe);
  if (!feito && !folha.querySelector(".pin")) t.insertAdjacentHTML("afterend", `<button type="button" class="fecha" data-a="fecharx" aria-label="Fechar">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button>`);
}
// O foco nunca começa no botão vermelho. No celular vai para o título, para o teclado não cobrir a janela.
function focar() {
  const campo = matchMedia("(pointer:fine) and (min-width:600px)").matches && [...folha.querySelectorAll(".f-corpo :is(input,select,textarea)")].find(x => x.offsetHeight && (x.type !== "radio" || x.checked));
  const e = folha.querySelector(".f-pe .risco") ? folha.querySelector(".f-pe [data-a=fechar]") : campo || folha.querySelector(".f-topo h2") || folha.querySelector(".f-pe .pri");
  if (e?.tagName === "H2") e.tabIndex = -1;
  e?.focus({ preventScroll: true });
}
// X, toque fora, Esc e Voltar: se algo foi preenchido, pergunta antes de perder.
function tentarFechar() {
  if (!folha.open || folha.querySelector(".pin") || folha.querySelector(".descarte")) return;
  if (!alterado()) return fechar();
  const pe = folha.querySelector(".f-pe"); pe.hidden = true;
  pe.insertAdjacentHTML("afterend", `<div class="f-pe dois descarte" role="alert"><p><b>Sair sem salvar?</b> O que você preencheu será perdido.</p>${btn("fechar", "Sair sem salvar", "", "bot")}${btn("continuar", "Continuar aqui", "", "pri")}</div>`);
  folha.querySelector("[data-a=continuar]").focus();
}
const abrir = (h, lado = false) => {
  lado = lado && telaLarga.matches;
  if (folha.open && lado !== folha.classList.contains("lateral")) { despedida = true; folha.close(); }
  const nova = !folha.open;
  folha.innerHTML = h; arrumar(); folha.classList.toggle("lateral", lado);
  if (nova) lado ? folha.show() : folha.showModal();
  folha.scrollTop = 0; retratoInicial = retrato(); focar();
  if (nova) nascer();
};
const ate = (e, o) => { const p = e.getBoundingClientRect(); return `translate(${(o.left + o.width / 2 - p.left - p.width / 2) * .06}px,${(o.top + o.height / 2 - p.top - p.height / 2) * .06}px) scale(.95)`; };
// A folha fecha na hora; quem encolhe de volta para o botão é uma cópia sem função, que some em seguida.
function despedir(rolagem) {
  const lado = folha.classList.contains("lateral");
  if (calmo()) return;
  const f = folha.cloneNode(true), fundo = document.createElement("div"), t = { duration: 120, easing: "ease-out", fill: "forwards" };
  for (const x of [f, ...f.querySelectorAll("[id]")]) x.removeAttribute("id");
  f.className = lado ? "copia lateral" : "copia"; f.inert = true; f.setAttribute("aria-hidden", "true"); f.setAttribute("open", ""); fundo.className = "copia-fundo";
  document.body.append(...lado ? [] : [fundo], f); f.scrollTop = rolagem;
  fundo.animate([{ opacity: 1 }, { opacity: 0 }], t);
  f.animate([{ transform: "none", filter: "blur(0)", opacity: 1 }, { filter: "blur(5px)", transform: lado ? "translateX(28px)" : partida ? ate(f, partida) : "translateY(16px)", opacity: 0 }], t).finished.catch(() => {}).then(() => { f.remove(); fundo.remove(); });
}
function nascer() {
  const o = origem; origem = partida = null;
  if (aoLado()) { if (!calmo()) folha.animate([{ transform: "translateX(28px)", filter: "blur(5px)", opacity: 0 }, { transform: "none", filter: "blur(0)", opacity: 1 }], { duration: 170, easing: "cubic-bezier(.2,.8,.2,1)" }); return; }
  if (!o?.width || performance.now() - o.em > 1500) return;
  partida = o;
  if (calmo()) return;
  const de = ate(folha, o), t = { duration: 170, easing: "cubic-bezier(.2,.8,.2,1)" };
  folha.animate([{ transform: de, filter: "blur(5px)", opacity: 0 }, { transform: "none", filter: "blur(0)", opacity: 1 }], t);
  folha.animate([{ opacity: 0 }, { opacity: 1 }], { ...t, pseudoElement: "::backdrop" });
}
function lembrarOrigem(b) {
  const mais = b.closest(".menu")?.previousElementSibling, e = mais?.offsetWidth ? mais : b, r = e.getBoundingClientRect();
  origem = { left: r.left, top: r.top, width: r.width, height: r.height, em: performance.now() };
}
// As linhas da lista se desdobram uma a uma, empurrando as seguintes.
function desdobrar(d) {
  [...d.children].slice(1).map(x => [x, x.offsetHeight]).forEach(([x, h], i) => x.animate(
    [{ transform: "perspective(600px) rotateX(-35deg)", transformOrigin: "top", filter: "blur(3px)", opacity: 0, marginBottom: -h + "px" }, { transform: "none", transformOrigin: "top", filter: "blur(0)", opacity: 1, marginBottom: 0 }],
    { duration: 150, delay: Math.min(i, 6) * 9, easing: "ease-out", fill: "backwards" }));
}
function dobrar(d) {
  if (d.classList.contains("dobrando")) return;
  d.classList.add("dobrando");
  const l = [...d.children].slice(1).map(x => [x, x.offsetHeight]), fim = Math.min(l.length - 1, 6);
  const a = l.map(([x, h], i) => x.animate(
    [{ transform: "none", transformOrigin: "top", filter: "blur(0)", opacity: 1, marginBottom: 0 }, { transform: "perspective(600px) rotateX(-35deg)", transformOrigin: "top", filter: "blur(3px)", opacity: 0, marginBottom: -h + "px" }],
    { duration: 110, delay: (fim - Math.min(i, 6)) * 5, easing: "ease-out", fill: "both" }));
  Promise.allSettled(a.map(x => x.finished)).then(() => { d.open = false; d.classList.remove("dobrando"); a.forEach(x => x.cancel()); });
}
// Os pontinhos saem do botão e viram os marcadores das opções; ao fechar, fazem o caminho de volta.
function moverMenu(m, volta) {
  const c = m.previousElementSibling.getBoundingClientRect(), t = { duration: volta ? 100 : 150, easing: "cubic-bezier(.2,.8,.2,1)", direction: volta ? "reverse" : "normal", fill: "both" }, a = [];
  for (const x of m.children) { const r = x.getBoundingClientRect(); a.push(x.animate([{ transform: `translate(${c.left + c.width / 2 - r.left - 17}px,${c.top + c.height / 2 - r.top - r.height / 2}px)` }, { transform: "none" }], { ...t, pseudoElement: "::before" })); }
  a.push(m.animate([{ opacity: 0, filter: "blur(4px)" }, { opacity: 1, filter: "blur(0)" }], t));
  return Promise.allSettled(a.map(x => x.finished)).then(() => a.forEach(x => x.cancel()));
}
// Menu dos três pontinhos: um aberto por vez.
function fecharMenu(focar) {
  const m = $(".menu.aberto");
  if (!m) return;
  m.classList.remove("aberto");
  if (calmo()) m.classList.remove("acima");
  else { m.classList.add("saindo"); moverMenu(m, true).then(() => { m.classList.remove("saindo"); if (!m.classList.contains("aberto")) m.classList.remove("acima"); }); }
  m.previousElementSibling.setAttribute("aria-expanded", "false");
  if (focar) m.previousElementSibling.focus();
}
const fechar = () => { if (!folha.open) return; const r = folha.scrollTop; despedida = true; folha.close(); despedir(r); };
folha.addEventListener("cancel", e => { e.preventDefault(); tentarFechar(); }); // tecla Esc
folha.addEventListener("close", () => { if (!despedida && !folha.open) despedir(0); despedida = false; }); // fechada pelo próprio aparelho
// Tocar fora fecha. O toque precisa começar e terminar fora, e a senha que só aparece uma vez não se perde assim.
const fora = e => { const r = folha.getBoundingClientRect(); return e.target === folha && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
let comecouFora = false;
folha.addEventListener("pointerdown", e => { comecouFora = fora(e); });
folha.addEventListener("click", e => { if (comecouFora && fora(e)) tentarFechar(); comecouFora = false; });

const semViagem = d => ["sem-transporte", "vencido"].includes(d.estado);
// Validade do cadastro: "" sem data próxima, "vence" nos últimos 30 dias, "venceu" depois dela.
const prazoCadastro = ate => !ate ? "" : est.hoje > ate ? "venceu" : soma(est.hoje, 30) >= ate ? "vence" : "";
const linhaValidade = ate => { const s = prazoCadastro(ate); return s ? `<div class="validade">${svg(ICO.agenda)}<p><b>${s === "venceu" ? "Seu cadastro venceu em" : "Seu cadastro vence em"} ${br(ate)}</b>Renove pessoalmente na Sec. de Educação.</p></div>` : ""; };
const situacao = d => d.estado === "vencido" ? "Cadastro vencido" : d.estado === "sem-transporte" ? "Sem transporte: " + d.motivo : d.estado === "nao-informado" ? "Não informado" : OP[d.op];
const turnos = d => [d.ida && "Ida: " + d.ida, d.volta && "Volta: " + d.volta].filter(Boolean).join(", ");
// Classe visual da situação: ok, par (só um trajeto), pend (falta responder), nao, sem (sem transporte).
const classe = d => semViagem(d) ? "sem" : d.estado === "nao-informado" ? "pend" : ["ok", "par", "par", "nao", "pend"][d.op];
const rotulo = d => d.estado === "vencido" ? "Cadastro vencido" : d.estado === "sem-transporte" ? "Sem transporte" : d.estado === "nao-informado" ? "Não informado" : ["Ida e volta", "Só ida", "Só volta", "Não vou", "Volta a confirmar"][d.op];
const etiqueta = d => `<span class="tag ${classe(d)}">${rotulo(d)}</span>`;
const quando = l => { const d = l.slice(0, 10); return `${d === est.hoje ? "hoje" : d === soma(est.hoje, 1) ? "amanhã" : curta(d)}, ${l.slice(11).replace(/^0/, "").replace(":00", "h").replace(":", "h")}`; };
function prazo(d) {
  const t = l => l > est.agora ? quando(l) : "encerrada";
  if (d.prazoIda === d.prazoVolta) return d.prazoIda > est.agora ? "Altere até " + t(d.prazoIda) : "Prazo para alterar encerrado";
  return `Prazo: ida ${t(d.prazoIda)}; volta ${t(d.prazoVolta)}`;
}
const nomePerfil = p => p.papel === "aluno" ? `${p.categoria}, ${p.instituicao}` : papelDe(p);
const perfis = uso => (est.perfis || []).map(p => `<button type="button" class="op" data-a="perfil" data-id="${p.id}" ${p.id === est.eu.id ? 'aria-current="true"' : ""}>${esc(nomePerfil(p))}${uso && p.id === est.eu.id ? " (em uso)" : ""}</button>`).join("");
const privacidade = () => {
  const p = est.privacidade;
  return `<div class="nota"><p>Usamos nome, CPF, telefone, instituição, turnos, presença, validade do cadastro e aceite do termo apenas para organizar o transporte escolar: identificar você, contar os passageiros e avisar sobre mudanças.</p>
  <p>A administração vê seu cadastro e sua programação. O motorista vê somente nome, instituição e categoria de quem vai viajar.</p>
  <p>Os registros são apagados após ${p.retencaoMeses} meses. Você pode baixar seus dados na tela Conta e pedir correção ou exclusão.</p>
  <p>Enquanto o motorista transmite a volta, a localização do ônibus aparece só para quem está na lista dela e para a administração. Guardamos apenas a última posição, apagada quando a viagem é encerrada.</p>
  <p>Responsável pelos dados: ${esc(p.responsavel || "Sec. de Educação")}. Contato: ${esc(p.contato || "procure a Sec. de Educação")}.</p></div>`;
};
const campoPin = (id, r, ac, at) => `<label for="${id}">${r}</label><div class="olho"><input id="${id}" name="${id}" type="password" autocomplete="${ac}" required ${at}><button type="button" data-a="ver" aria-pressed="false" aria-label="Mostrar o que foi digitado" title="Mostrar">${svg(OLHO)}</button></div>`;
const formPin = primeiro => { const adm = est.eu.papel === "admin", at = adm ? 'maxlength="200"' : 'inputmode="numeric" maxlength="6" data-num', n = adm ? "senha" : "PIN";
  return `<form data-f="pin">
  ${primeiro ? "" : campoPin("atual", `${n[0].toUpperCase() + n.slice(1)} atual`, "current-password", at)}
  ${campoPin("novo", adm ? "Nova senha, com 10 caracteres ou mais" : "Novo PIN de 6 números", "new-password", at + (adm ? "" : ' aria-describedby="regra-pin"'))}${adm ? "" : '<small id="regra-pin" class="regra">Não use sequências, como 123456, números repetidos nem partes do seu CPF.</small>'}
  ${campoPin("novo2", "Repita", "new-password", at)}
  ${primeiro ? `<details><summary>Aviso de privacidade</summary>${privacidade()}</details><label class="ck"><input type="checkbox" name="ciente" required>Li o aviso de privacidade</label>` : ""}
  ${err}<button class="pri">Salvar</button></form>`; };

function listaEmbarque(l, pres) {
  return l.map((p, i) => `<div class="ln"><span>${i + 1}. ${esc(p.nome)}<small>${esc(p.instituicao)}, ${esc(p.categoria)}${p.embarcou === null ? "" : `<b class="so-papel">${p.embarcou ? "Embarcou" : "Faltou"}</b>`}</small></span>
  ${pres ? `<div class="pres" role="group" aria-label="Presença de ${esc(p.nome)}"><button data-a="pres" data-id="${p.id}" data-dir="${pres}" data-v="1" aria-pressed="${p.embarcou === true}">Embarcou</button><button class="f" data-a="pres" data-id="${p.id}" data-dir="${pres}" data-v="0" aria-pressed="${p.embarcou === false}">Faltou</button></div>`
    : p.embarcou === null ? "" : `<small class="nao-papel">${p.embarcou ? "Embarcou" : "Faltou"}</small>`}</div>`).join("") || "<small>Nenhum passageiro.</small>";
}
const viagens = (d, pres) => `<div class="grade">${T.filter(t => v.turno === "Todos" || v.turno === t).map(t => `<section><h2>${t}</h2><div class="bx">${["ida", "volta"].filter(x => v.traj === "Todos" || v.traj.toLowerCase() === x).map(x => {
  const l = d.viagens[t][x];
  return `<details class="viagem" ${pres && l.length ? "open" : ""}><summary><span><b>${x === "ida" ? "Ida" : "Volta"}</b><em>${pl(l.length, "passageiro", "passageiros")}</em></span></summary>${listaEmbarque(l, pres && x)}</details>`;
}).join("")}</div></section>`).join("")}</div>`;

// Avisos: cada tipo tem um desenho e uma cor.
const CERTO = '<path d="M5 12.5l4.5 4.5L19 7.5"/>', RELOGIO = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>', SEMBUS = '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M9.5 13.5l5 5M14.5 13.5l-5 5"/>';
const tipoAviso = n => n.dia ? ["par", ICO.avisos] : n.titulo === "Ônibus atrasado" ? ["pend", RELOGIO] : ["Sem transporte", "Datas sem transporte mudaram"].includes(n.titulo) ? ["sem", SEMBUS]
  : n.titulo === "Seu ônibus saiu" ? ["ok", ICO.embarque] : ["Transporte liberado", "Viagem incluída pela administração"].includes(n.titulo) ? ["ok", ICO.embarque] : /^(Seu c|C)adastro /.test(n.titulo) ? ["par", ICO.conta] : ["", ICO.comunicar];
function cartaoAviso(n) {
  const mapa = n.titulo === "Seu ônibus saiu" && n.criada.slice(0, 10) === est.hoje, abre = mapa || n.dia >= est.hoje, t = abre ? "button" : "div", [cor, desenho] = tipoAviso(n), quando = n.criada.slice(0, 10) === est.hoje ? n.criada.slice(11, 16) : br(n.criada);
  return `<${t} class="bx av ${abre ? "abre" : ""}" ${abre ? `type="button" data-a="${mapa ? "verbus" : "responder"}" data-dia="${n.dia || ""}" data-id="${n.usuario}"` : ""}><span class="q ${cor}">${svg(desenho)}</span><span class="t"><span class="l"><b>${esc(n.titulo)}</b>${n.lida ? "" : '<i class="n" role="img" aria-label="Novo"></i>'}</span><span class="pre">${esc(n.corpo)}</span><small>${quando}${est.perfis?.length > 1 && n.instituicao ? ", " + esc(n.instituicao) : ""}</small>${abre ? `<span class="ir">${mapa ? "Ver no mapa" : "Informar agora"}</span>` : ""}</span></${t}>`;
}
// Depois de salvar: mostra o que ficou marcado e até quando dá para alterar.
function confirmado(dias, op, ida, volta, ate) {
  dias = [...dias].sort();
  const d = dias.length === 1 && [...(dados.ini ? [dados.ini.hoje, ...dados.ini.proximos] : []), ...(dados.agenda || [])].find(x => x.dia === dias[0]), l = [], aberto = x => x > (est.agora || "");
  if (op !== 3) l.push(["Ida", [0, 1, 4].includes(op) ? ida : "Não vou"], ["Volta", [0, 2].includes(op) ? volta : op === 4 ? "A confirmar" : "Não volto"]);
  if (ate) l.push(["Repete até", br(ate)]);
  if (d && d.prazoIda === d.prazoVolta) { if (aberto(d.prazoIda)) l.push(["Pode alterar até", quando(d.prazoIda)]); }
  else if (d) { if (aberto(d.prazoIda)) l.push(["Alterar a ida até", quando(d.prazoIda)]); if (aberto(d.prazoVolta)) l.push(["Alterar a volta até", quando(d.prazoVolta)]); }
  const texto = dias.length === 1 ? longa(dias[0]) : `${dias.length} dias: ${dias.map(curta).join(", ")}`;
  abrir(`<div class="feito"><span class="certo">${svg(CERTO)}</span><h2 id="folha-titulo">${op === 3 ? "Você não vai no ônibus" : dias.length > 1 ? "Viagens programadas" : "Viagem programada"}</h2><p>${texto[0].toUpperCase() + texto.slice(1)}</p></div>
  ${l.length ? `<dl class="resumo">${l.map(x => `<div><dt>${x[0]}</dt><dd>${esc(x[1])}</dd></div>`).join("")}</dl>` : ""}${btn("fechar", "Entendi", "", "pri")}${btn("outrodia", "Programar outro dia", "", "sec cheio")}`);
}
const salvo = async (...x) => { fechar(); sel.clear(); await desenhar(); confirmado(...x); };

// Instalação: usa o convite do navegador quando existe; senão, mostra o passo a passo do aparelho.
let convite = null;
const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const btnInstalar = c => instalado() ? "" : btn("instalar", "Instalar o aplicativo", "", c);
addEventListener("beforeinstallprompt", e => { e.preventDefault(); convite = e; });
addEventListener("appinstalled", () => { convite = null; document.querySelectorAll("[data-instalar],[data-a=instalar]").forEach(e => e.remove()); avisar("Aplicativo instalado."); });
function comoInstalar() {
  const u = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(u) || /Macintosh/.test(u) && navigator.maxTouchPoints > 1, android = /Android/.test(u);
  const [onde, passos, nota] = !isSecureContext ? ["Ainda não é possível instalar", [], "Para instalar, o sistema precisa ser aberto por um endereço que comece com https. Fale com a administração."]
    : ios ? ["Instalar no iPhone ou iPad", ["Toque em Compartilhar, o quadrado com uma seta para cima. Se não aparecer, toque antes nos três pontinhos.", "Escolha “Adicionar à Tela de Início”.", "Toque em “Adicionar”."], "Se você abriu o link pelo WhatsApp ou Instagram, abra primeiro no Safari. Ao entrar pelo ícone, informe o CPF e o PIN de novo."]
    : android ? ["Instalar no Android", ["Toque nos três pontinhos do navegador.", "Escolha “Instalar app” ou “Adicionar à tela inicial”.", "Confirme em “Instalar”."], "Se você abriu o link pelo WhatsApp ou Instagram, abra primeiro no Chrome."]
    : /Macintosh/.test(u) && !/Chrome|Firefox/.test(u) ? ["Instalar no Mac", ["No menu do Safari, abra “Arquivo”.", "Escolha “Adicionar ao Dock”.", "Clique em “Adicionar”."], ""]
    : ["Instalar no computador", ["Abra este endereço no Chrome ou no Edge.", "Clique no ícone de instalar, no fim da barra de endereço.", "Confirme em “Instalar”."], "Se o ícone não aparecer, o aplicativo pode já estar instalado: procure por “TRILHUS” no menu Iniciar."];
  abrir(`<h2 id="folha-titulo">${onde}</h2>${passos.length ? `<ol class="passos">${passos.map(p => `<li>${p}</li>`).join("")}</ol>` : ""}${nota ? `<p class="nota">${nota}</p>` : ""}${btn("fechar", "Entendi", "", "pri")}`);
}
// Notificações: o aparelho guarda só o número do cadastro que as ativou, para saber o que mostrar.
const le = k => { try { return localStorage.getItem(k); } catch { return null; } };
const grava = (k, x) => { try { x === null ? localStorage.removeItem(k) : localStorage.setItem(k, x); } catch { /* segue sem lembrar */ } };
const temPush = () => isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const pushAtivo = () => temPush() && Notification.permission === "granted" && !!est.perfis?.some(p => String(p.id) === le("avisos-de"));
function cartaoPush(inicio) {
  if (pushAtivo()) return inicio ? "" : `<p class="nota">As notificações estão ativadas neste aparelho.</p>${btn("pararpush", "Desativar notificações")}`;
  if (inicio && le("avisos-depois") > est.hoje) return "";
  const falta = !temPush(), instalar = falta && /iPhone|iPad|Macintosh/.test(navigator.userAgent) && !instalado();
  if (falta && !instalar) return inicio ? "" : '<p class="nota">Este navegador não recebe notificações.</p>';
  return `<section class="bx convite"><b>Receba os avisos neste aparelho</b><small>${instalar ? "No iPhone, instale o aplicativo primeiro. Depois, abra pelo ícone e ative as notificações." : "Lembretes, a saída do seu ônibus e dias sem transporte chegam mesmo com o sistema fechado."}</small>
    <div class="lado">${instalar ? btn("instalar", "Ver como instalar", "", "pri") : btn("push", "Ativar notificações", "", "pri")}${inicio ? btn("pushdepois", "Agora não") : ""}</div></section>`;
}
// Tema: vale o que a pessoa escolheu neste aparelho; sem escolha, acompanha o sistema.
const SOL = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', LUA = '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>';
const temaSistema = matchMedia("(prefers-color-scheme:dark)"), escuro = () => document.documentElement.dataset.tema === "dark";
const btnTema = () => { const n = `Usar tema ${escuro() ? "claro" : "escuro"}`; return `<button type="button" class="tema" data-a="tema" aria-label="${n}" title="${n}">${svg(escuro() ? SOL : LUA)}</button>`; };
function aplicarTema() {
  const t = le("tema");
  document.documentElement.dataset.tema = t === "dark" || t === "light" ? t : temaSistema.matches ? "dark" : "light";
  const m = $('meta[name="theme-color"]'), a = $(`[name=aparencia][value=${escuro() ? "dark" : "light"}]`);
  if (m) m.content = escuro() ? "#12395e" : "#0b477d";
  if (a) a.checked = true;
  const b = $(".tema");
  if (!b) return;
  const foco = document.activeElement === b;
  b.outerHTML = btnTema();
  if (foco) $(".tema").focus();
}
const modoEntrada = () => `<div class="modo" role="radiogroup" aria-label="Aparência">${[["light", "Claro", SOL], ["dark", "Escuro", LUA]].map(([k, n, i]) => `<label title="${n}"><input type="radio" name="aparencia" value="${k}" aria-label="${n}" ${(k === "dark") === escuro() ? "checked" : ""}><span>${svg(i)}</span></label>`).join("")}</div>`;
// As cores passam de um modo ao outro aos poucos, sem clarão.
function mudarTema() {
  if (!document.startViewTransition || calmo()) return aplicarTema();
  const x = document.startViewTransition(aplicarTema);
  for (const p of [x.ready, x.finished]) p.catch(() => {}); // troca interrompida por outra: a última vale
}
aplicarTema();
temaSistema.addEventListener("change", mudarTema);
const OLHO = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', RISCO = '<path d="M4 4l16 16"/>';
// Paisagem ao fundo da tela de entrada: morros, sol e a estrada até o horizonte. Um desenho para o celular e outro para o computador.
const ESTRADA = `<svg class="estrada cel" viewBox="0 0 390 366" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><circle cx="54" cy="256" r="26" fill="#f0b41c"/><path d="M0 266C70 238 150 246 230 256S340 244 390 248V366H0Z" fill="#2f7fcb"/><path d="M0 284C100 256 240 250 390 272V366H0Z" fill="#145694"/><path d="M266.4 259.7L271.9 263.7L277.5 267.6L283 271.5L288.5 275.5L294.5 279.4L301 283.3L306.6 287.3L310 291.2L311.1 295.1L310.7 299.1L309 303L306.3 307L302.6 310.9L298.1 314.8L293 318.8L287.3 322.7L280.9 326.6L274 330.6L266.6 334.5L258.9 338.4L250.9 342.4L242.7 346.3L234.3 350.3L225.9 354.2L217.4 358.1L209.1 362.1L200.9 366L323.1 366L326.9 362.1L330.9 358.1L334.9 354.2L338.9 350.3L342.9 346.3L346.7 342.4L350.3 338.4L353.6 334.5L356.6 330.6L359.1 326.6L361 322.7L362.4 318.8L363.1 314.8L363.1 310.9L362.4 307L360.7 303L358 299.1L354 295.1L348.5 291.2L340.7 287.3L330.6 283.3L319.8 279.4L309.4 275.5L299.5 271.5L289.5 267.6L279.6 263.7L269.6 259.7Z" fill="#072f55"/><path d="M278.8 353L275.8 354.8L272.8 356.7L269.8 358.6L266.8 360.4L263.8 362.3L260.9 364.1L258 366L266 366L268.7 364.1L271.5 362.3L274.3 360.4L277.2 358.6L280 356.7L282.9 354.8L285.8 353ZM326.8 317.1L325.2 319.1L323.4 321L321.4 323L319.3 325L317.1 327L314.7 328.9L312.1 330.9L317.5 330.9L319.9 328.9L322.2 327L324.3 325L326.2 323L328 321L329.7 319.1L331.2 317.1ZM333.1 300.7L333.2 302.4L333.1 304.2L332.8 305.9L332.3 307.6L336 307.6L336.4 305.9L336.6 304.2L336.5 302.4L336.3 300.7ZM328.1 291.3L329.4 292.7L330.4 294.1L331.3 295.5L334.1 295.5L333.1 294.1L332 292.7L330.6 291.3ZM318.8 285.3L321.4 286.6L323.8 288L326 288L323.6 286.6L320.9 285.3ZM309.8 281L312 282L314.1 283L316 283L313.8 282L311.6 281ZM303.1 277.9L304.6 278.6L306.2 279.3L307.8 279.3L306.2 278.6L304.6 277.9ZM298.3 275.5L299.3 276L300.4 276.6L301.9 276.6L300.7 276L299.6 275.5ZM294.6 273.5L295.4 274L296.3 274.4L297.6 274.4L296.7 274L295.8 273.5Z" fill="#fff"/></svg>
  <svg class="estrada pc" viewBox="0 0 640 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><circle cx="116" cy="560" r="58" fill="#f0b41c"/><path d="M0 592C120 540 250 552 380 568S570 532 640 542V720H0Z" fill="#2f7fcb"/><path d="M0 628C150 570 340 570 640 600V720H0Z" fill="#145694"/><path d="M405.6 582L416.4 587.7L427.3 593.5L436.6 599.2L444.6 605L452.4 610.7L459 616.5L463.4 622.2L464.6 628L463.6 633.7L460.9 639.5L456.3 645.2L449.9 651L441.6 656.7L431.1 662.5L418.8 668.2L404.9 674L390 679.7L374.4 685.5L358.6 691.2L341.5 697L323.6 702.7L305.1 708.5L286.6 714.2L268.5 720L455.5 720L466 714.2L476.9 708.5L487.8 702.7L498.1 697L507.6 691.2L515.9 685.5L523.8 679.7L531.1 674L537.4 668.2L542.2 662.5L545.1 656.7L545.8 651L544.6 645.2L541.6 639.5L536.8 633.7L530.1 628L521.3 622.2L509.4 616.5L495.1 610.7L479.7 605L464.2 599.2L447.2 593.5L428.8 587.7L410.4 582Z" fill="#072f55"/><path d="M388.3 707.6L381.9 710L375.4 712.5L369 715L362.6 717.5L356.4 720L367.6 720L373.6 717.5L379.8 715L386 712.5L392.3 710L398.6 707.6ZM474.7 668.1L470.1 670.8L465.1 673.5L460 676.2L454.6 678.9L449.1 681.6L443.5 684.3L451.9 684.3L457.3 681.6L462.6 678.9L467.7 676.2L472.7 673.5L477.4 670.8L481.8 668.1ZM497.1 647.1L495.9 649.4L494.5 651.7L492.7 654L490.7 656.2L496.9 656.2L498.7 654L500.3 651.7L501.5 649.4L502.5 647.1ZM498.1 634.1L498.7 637L498.8 639.9L503.7 639.9L503.3 637L502.5 634.1ZM493.5 625.2L494.9 627.2L496.1 629.3L500.2 629.3L498.8 627.2L497.2 625.2ZM486.2 618.8L488.2 620.3L490.1 621.7L493.5 621.7L491.5 620.3L489.4 618.8ZM478.3 613.9L480.2 615L482.1 616.2L485.1 616.2L483.1 615L481.1 613.9ZM471.2 610L472.9 611L474.6 611.9L477.2 611.9L475.5 611L473.7 610ZM465.1 607L466.5 607.7L468 608.4L470.4 608.4L468.9 607.7L467.3 607ZM460 604.4L461.2 605L462.4 605.6L464.6 605.6L463.3 605L462 604.4ZM455.7 602.3L456.7 602.8L457.7 603.3L459.7 603.3L458.7 602.8L457.6 602.3Z" fill="#fff"/></svg>`;
const comGente = d => T.flatMap(t => ["ida", "volta"].filter(x => d[t][x].length).map(x => [t + "." + x, `${x === "ida" ? "Ida" : "Volta"}, ${t} (${pl(d[t][x].length, "passageiro", "passageiros")})`]));
const btnAtraso = d => d.dia === est.hoje && !d.motivo && comGente(d.viagens).length ? btn("atraso", "Avisar atraso", "", "bot") : "";
const ABAS = [["dia", "Dia"], ["calendario", "Calendário"], ["painel", "Painel"], ["relatorio", "Relatório"]];
const abas = () => `<div class="abas quatro nao-papel">${ABAS.filter(x => x[0] !== "relatorio" || pode("relatorios")).map(x => `<button data-a="aba" data-v="${x[0]}" aria-pressed="${v.aba === x[0]}">${x[1]}</button>`).join("")}</div>`;
const num = (n, c = 0) => n.toLocaleString("pt-BR", { maximumFractionDigits: c });
const pct = (a, b) => b ? Math.round(a / b * 100) + "%" : "–";
const fimDoMes = m => { const x = dt(m + "-01"); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10); };
const periodo = r => r.de === r.ate ? br(r.de) : `${br(r.de)} a ${br(r.ate)}`;
const legenda = '<p class="legenda"><span><i class="cor ida"></i>Ida</span><span><i class="cor volta"></i>Volta</span></p>';
// Barra horizontal com o valor escrito ao lado: o gráfico nunca é a única forma de ler o número.
const barra = (nome, valor, max, texto, detalhe) => `<div class="barra-h"><span>${esc(nome)}</span><b>${texto}</b><progress max="${Math.max(max, 1)}" value="${valor}" aria-hidden="true"></progress>${detalhe ? `<small>${detalhe}</small>` : ""}</div>`;

// Colunas por mês. O desenho usa a largura real do quadro, para o texto não encolher no celular.
function colunasMes(l, W) {
  const H = 230, esq = 44, base = H - 26, topoY = 12, max = Math.max(1, ...l.flatMap(m => [m.ida, m.volta]));
  const p10 = 10 ** Math.floor(Math.log10(max)), passo = Math.max(1, [0.25, 0.5, 1, 2, 5].map(x => x * p10).find(x => max / x <= 4) || p10 * 5), teto = Math.ceil(max / passo) * passo;
  const y = n => base - n / teto * (base - topoY), faixa = (W - esq) / l.length, larg = Math.min(24, Math.max(4, (faixa - 12) / 2));
  const col = (x, n, c) => { const a = y(n), h = base - a, r = Math.min(4, h, larg / 2); return h < .5 ? "" : `<path class="${c}" d="M${x} ${base}V${a + r}q0 ${-r} ${r} ${-r}h${larg - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>`; };
  const linhas = Array.from({ length: Math.round(teto / passo) + 1 }, (_, i) => i * passo);
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Viagens por mês">${linhas.map(n => `<line class="grade-l" x1="${esq}" x2="${W}" y1="${y(n)}" y2="${y(n)}"/><text x="${esq - 8}" y="${y(n) + 4}" text-anchor="end">${num(n, 1)}</text>`).join("")}
  ${l.map((m, i) => { const c = esq + faixa * (i + .5), nome = M[m.mes.slice(5) - 1]; return `<g class="col" tabindex="0" role="img" aria-label="${nome} de ${m.mes.slice(0, 4)}: ${m.ida} idas e ${m.volta} voltas" data-dica="${nome} de ${m.mes.slice(0, 4)}\nIda: ${num(m.ida)}\nVolta: ${num(m.volta)}"><rect class="alvo" x="${c - faixa / 2}" y="${topoY}" width="${faixa}" height="${base - topoY}"/>${col(c - larg - 1, m.ida, "ida")}${col(c + 1, m.volta, "volta")}<text x="${c}" y="${H - 8}" text-anchor="middle">${faixa < 30 ? nome[0].toUpperCase() : nome.slice(0, 3)}</text></g>`; }).join("")}</svg>`;
}
function pintar() { const g = $("#g-meses"); if (g && dados.uso) g.innerHTML = colunasMes(dados.uso.meses, Math.max(240, g.clientWidth)); }

const VIAGENS = {
  async calendario() {
    const [a, m] = v.mes.split("-"), r = await api("GET", `/api/admin/uso?de=${v.mes}-01&ate=${fimDoMes(v.mes)}`), fora = r.dias.filter(d => d.motivo && d.motivo !== "Fim de semana");
    return topo("Viagens", `${M[m - 1][0].toUpperCase() + M[m - 1].slice(1)} de ${a}`) + `<main><div class="barra">${abas()}</div><div class="cols larga"><div><div class="bx"><div class="ln mes">${btn("mes", "Anterior", 'data-n="-1"')}<b aria-live="polite">${M[m - 1]} ${a}</b>${btn("mes", "Próximo", 'data-n="1"')}</div>
    <div class="cal cal-adm">${S.map(s => `<small aria-hidden="true">${s.slice(0, 3)}</small>`).join("")}${"<span></span>".repeat(dt(r.dias[0].dia).getUTCDay())}${r.dias.map(d => { const fds = d.motivo === "Fim de semana";
      return `<button data-a="verdia" data-dia="${d.dia}" class="${fds ? "fds" : d.motivo ? "sem-bus" : ""}" ${fds ? "disabled" : ""} ${d.dia === est.hoje ? 'aria-current="date"' : ""} aria-label="${longa(d.dia)}: ${d.motivo ? esc(d.motivo) : `${pl(d.alunos, "aluno", "alunos")}, ${d.ida} na ida e ${d.volta} na volta`}"><span>${+d.dia.slice(8)}</span>${fds ? "" : d.motivo ? `<i class="pto sem"></i><em>${esc(d.motivo)}</em>` : `<b>${d.alunos}</b><em>ida ${d.ida}<br>volta ${d.volta}</em>`}</button>`; }).join("")}</div></div>
    <p class="nota">O número é quantos alunos vão naquele dia. Toque no dia para ver a lista.</p></div>
    <div><h2>Sem transporte neste mês</h2><div class="bx">${fora.map(d => `<div class="ln"><span>${longa(d.dia)}<small>${esc(d.motivo)}</small></span></div>`).join("") || "Nenhum dia útil sem transporte."}</div>${btn("ir", "Bloquear ou alterar datas", 'data-v="bloqueios"', "bot")}</div></div></main>`;
  },
  async painel() {
    const x = dt(est.hoje.slice(0, 7) + "-01"); x.setUTCMonth(x.getUTCMonth() - v.per + 1);
    const r = dados.uso = await api("GET", `/api/admin/uso?de=${x.toISOString().slice(0, 10)}&ate=${est.hoje}`);
    const uteis = r.dias.filter(d => !d.motivo), ida = r.meses.reduce((s, m) => s + m.ida, 0), volta = r.meses.reduce((s, m) => s + m.volta, 0);
    const e = r.pessoas.reduce((s, p) => s + p.embarques, 0), f = r.pessoas.reduce((s, p) => s + p.faltas, 0), media = l => l.length ? l.reduce((s, d) => s + d.alunos, 0) / l.length : 0;
    const maiores = uteis.filter(d => d.alunos).sort((a, b) => b.alunos - a.alunos || (a.dia < b.dia ? 1 : -1)).slice(0, 5), sem = [1, 2, 3, 4, 5].map(n => [S[n], media(uteis.filter(d => dt(d.dia).getUTCDay() === n))]);
    const mt = Math.max(...T.map(t => r.porTurno[t].ida + r.porTurno[t].volta)), mi = Math.max(0, ...r.instituicoes.map(i => i.ida + i.volta)), ms = Math.max(...sem.map(s => s[1])), pv = r.porViagem.filter(o => o.dias), mv = Math.max(...pv.map(o => o.media));
    const det = i => `ida ${num(i.ida)}, volta ${num(i.volta)}`;
    return topo("Viagens", "Uso do transporte") + `<main><div class="barra">${abas()}${campoSel("per", "Período", [["1", "Este mês"], ["3", "Últimos 3 meses"], ["6", "Últimos 6 meses"], ["12", "Últimos 12 meses"]], v.per, 'data-v="per"')}</div>
    <p class="nota">${est.demo ? "<b>Demonstração com dados fictícios.</b> " : ""}De ${periodo(r)}. São as viagens programadas; o comparecimento vem do que o motorista marcou.</p>
    ${ida + volta ? `<div class="num quadros"><div class="bx"><small>Viagens programadas</small><b>${num(ida + volta)}</b><small>ida ${num(ida)}, volta ${num(volta)}</small></div><div class="bx"><small>Alunos por dia</small><b>${num(media(uteis), 1)}</b><small>média de ${pl(uteis.length, "dia", "dias")} com transporte</small></div>
    <div class="bx"><small>Comparecimento</small><b>${pct(e, e + f)}</b><small>${e + f ? `${num(e)} embarques e ${pl(f, "falta", "faltas")}` : "nenhuma presença marcada"}</small></div><div class="bx"><small>Dia com mais alunos</small><b>${pl(maiores[0].alunos, "aluno", "alunos")}</b><small>${longa(maiores[0].dia)}</small></div></div>
    <h2>Viagens por mês</h2><div class="bx">${legenda}<div id="g-meses" class="graf"></div><details><summary>Ver em tabela</summary><div class="tabela"><table><tr><th>Mês<th class="n">Idas<th class="n">Voltas<th class="n">Total</tr>${r.meses.map(m => `<tr><td>${M[m.mes.slice(5) - 1]} de ${m.mes.slice(0, 4)}<td class="n">${num(m.ida)}<td class="n">${num(m.volta)}<td class="n">${num(m.ida + m.volta)}</tr>`).join("")}</table></div></details></div>
    <div class="grade"><section><h2>Viagens por turno</h2><div class="bx">${T.map(t => { const i = r.porTurno[t], n = i.ida + i.volta; return barra(t, n, mt, num(n), det(i)); }).join("")}</div></section>
    <section><h2>Viagens por instituição</h2><div class="bx">${r.instituicoes.map(i => barra(i.nome, i.ida + i.volta, mi, num(i.ida + i.volta), `${pl(i.alunos, "cadastro", "cadastros")}, ${det(i)}`)).join("")}</div></section></div>
    <h2>Média de alunos por viagem</h2><div class="bx pares">${pv.map(o => barra(`${o.turno}, ${o.dir}`, o.media, mv, num(o.media, 1), `maior quantidade: ${o.pico}, em ${br(o.diaPico)}`)).join("")}</div>
    <div class="grade"><section><h2>Alunos por dia da semana</h2><div class="bx">${sem.map(s => barra(s[0], s[1], ms, num(s[1], 1))).join("")}<small>Média dos dias com transporte.</small></div></section>
    <section><h2>Dias com mais alunos</h2><div class="bx">${maiores.map(d => `<div class="ln"><span>${longa(d.dia)}<small>ida ${d.ida}, volta ${d.volta}</small></span><b>${pl(d.alunos, "aluno", "alunos")}</b></div>`).join("")}</div></section></div>` : '<div class="bx">Ainda não há viagens neste período.</div>'}</main>`;
  },
  async relatorio() {
    if (v.rate < v.rde) v.rate = v.rde;
    if (v.rate > soma(v.rde, 366)) v.rate = soma(v.rde, 366);
    const r = await api("GET", `/api/admin/uso?de=${v.rde}&ate=${v.rate}`), soma1 = (l, c) => l.reduce((s, x) => s + x[c], 0), uteis = r.dias.filter(d => !d.motivo), fora = r.dias.filter(d => d.motivo && d.motivo !== "Fim de semana");
    const ida = soma1(r.meses, "ida"), volta = soma1(r.meses, "volta"), e = soma1(r.pessoas, "embarques"), f = soma1(r.pessoas, "faltas"), td = (...l) => l.map(x => `<td class="n">${x}`).join(""), th = (a, ...l) => `<tr><th>${a}${l.map(x => `<th class="n">${x}`).join("")}</tr>`;
    const total = l => `<tr class="total"><td>Total${td(...l)}</tr>`, motivos = [...fora.reduce((m, d) => m.set(d.motivo, [...(m.get(d.motivo) || []), curta(d.dia)]), new Map())];
    return topo("Viagens", "Relatório para imprimir") + `<main><div class="barra nao-papel">${abas()}<div class="duas"><label>De<input type="date" value="${v.rde}" data-v="rde" required></label><label>Até<input type="date" value="${v.rate}" data-v="rate" required></label></div><div class="lado"><a class="bot" href="/api/admin/uso.csv?de=${v.rde}&ate=${v.rate}" download>Baixar para Excel</a>${btn("imprimir", "Imprimir ou PDF", "", "bot forte")}</div></div>
    <label class="ck nao-papel"><input type="checkbox" id="nomes" ${v.nomes ? "checked" : ""}>Incluir a lista de alunos</label>
    <article class="bx relatorio"><div class="timbre"><img class="brasao" src="${URL_LOGO}" alt="Prefeitura de Bom Jesus" width="74" height="80"><div><b>Prefeitura de Bom Jesus, RN</b><h2>Relatório do Transporte Escolar</h2><p>Período: ${periodo(r)}</p>${est.demo ? "<p><b>Demonstração com dados fictícios</b></p>" : ""}</div></div>
    <h3>Resumo</h3><table><tr><td>Dias com transporte${td(uteis.length)}</tr><tr><td>Cadastros com viagens programadas${td(r.pessoas.filter(p => p.ida + p.volta).length)}</tr><tr><td>Viagens programadas (idas e voltas)${td(num(ida + volta))}</tr><tr><td>Média de alunos por dia${td(num(uteis.length ? soma1(uteis, "alunos") / uteis.length : 0, 1))}</tr><tr><td>Embarques e faltas marcados${td(`${num(e)} e ${num(f)}`)}</tr><tr><td>Comparecimento${td(pct(e, e + f))}</tr></table>
    <h3>Por instituição</h3>${r.instituicoes.length ? `<table>${th("Instituição", "Cadastros", "Idas", "Voltas", "Total", "Compar.")}${r.instituicoes.map(i => `<tr><td>${esc(i.nome)}${td(i.alunos, num(i.ida), num(i.volta), num(i.ida + i.volta), pct(i.embarques, i.embarques + i.faltas))}</tr>`).join("")}${total([soma1(r.instituicoes, "alunos"), num(ida), num(volta), num(ida + volta), pct(e, e + f)])}</table>` : "<p>Nenhuma viagem no período.</p>"}
    <h3>Por turno</h3><table>${th("Turno", "Idas", "Voltas", "Total")}${T.map(t => { const x = r.porTurno[t]; return `<tr><td>${t}${td(num(x.ida), num(x.volta), num(x.ida + x.volta))}</tr>`; }).join("")}${total([num(ida), num(volta), num(ida + volta)])}</table>
    ${r.porViagem.some(o => o.dias) ? `<h3>Alunos por viagem</h3><table>${th("Viagem", "Média por dia", "Maior quantidade")}${r.porViagem.filter(o => o.dias).map(o => `<tr><td>${o.turno}, ${o.dir}${td(num(o.media, 1), o.pico)}</tr>`).join("")}</table>` : ""}
    ${r.meses.length > 1 ? `<h3>Por mês</h3><table>${th("Mês", "Idas", "Voltas", "Total")}${r.meses.map(m => `<tr><td>${M[m.mes.slice(5) - 1]} de ${m.mes.slice(0, 4)}${td(num(m.ida), num(m.volta), num(m.ida + m.volta))}</tr>`).join("")}</table>` : ""}
    ${motivos.length ? `<h3>Dias úteis sem transporte</h3><table>${motivos.map(([m, l]) => `<tr><td>${esc(m)}<td>${l.length > 6 ? `${l.length} dias, de ${l[0]} a ${l.at(-1)}` : l.join(", ")}</tr>`).join("")}</table>` : ""}
    ${v.nomes && r.pessoas.length ? `<h3>Alunos</h3><table>${th("Nome", "Idas", "Voltas", "Embarques", "Faltas")}${r.pessoas.map(p => `<tr><td>${esc(p.nome)}<small>${esc(p.instituicao)}</small>${td(p.ida, p.volta, p.embarques, p.faltas)}</tr>`).join("")}</table>` : ""}
    <p class="nota">Idas e voltas são as programadas pelos alunos${r.ate > est.hoje ? ", incluindo dias futuros" : ""}. Embarques, faltas e comparecimento consideram só o que o motorista marcou.</p>
    <div class="assina"><div>Responsável pelo transporte</div><div>Visto</div></div><p class="nota">Emitido em ${br(r.emitido)} por ${esc(est.eu.nome)}.</p></article></main>`;
  },
};
const linhasCopias = l => l.map(c => `<div class="ln"><span>${br(c.quando)}<small>${c.tipo}</small></span><div class="acs">${btn("baixarcopia", "Baixar", `data-n="${esc(c.nome)}" data-q="${br(c.quando)}" aria-label="Baixar a cópia de ${br(c.quando)}"`)}${btn("restaurar", "Restaurar", `data-n="${esc(c.nome)}" data-q="${br(c.quando)}" aria-label="Restaurar a cópia de ${br(c.quando)}"`)}</div></div>`).join("") || "Nenhuma cópia ainda.";
const linhasRegistro = l => l.map(x => `<div class="ln"><span>${esc(x.acao)}${x.alvo ? ": " + esc(x.alvoNome || "pessoa excluída nº " + x.alvo) : ""}<small>${br(x.quando)}, ${esc(x.quem || "acesso excluído")}${x.detalhe ? ", " + esc(x.detalhe) : ""}</small></span></div>`).join("");
const maisRegistro = l => l.length === 100 ? btn("maisregistro", "Ver mais antigas", `data-antes="${l.at(-1).id}"`, "bot") : "";
const buscaRegistro = (antes = "") => { const f = $("[data-f=registro]"); return api("GET", "/api/admin/auditoria?" + new URLSearchParams({ nome: f.nome.value.trim(), de: f.de.value, ate: f.ate.value, antes })); };
const linhasAcessos = l => l.map(p => `<div class="ln"><span>${esc(p.nome)}<small>${papelDe(p)}${p.instituicao ? ", " + esc(p.instituicao) : ""}${p.aparelhos > 1 ? `, ${p.aparelhos} aparelhos` : ""}, até ${br(p.ate)}</small></span>${p.id === est.eu.id ? "<small>você</small>" : btn("desconectar", "Desconectar", `data-id="${p.id}" data-nome="${esc(p.nome)}" aria-label="Desconectar ${esc(p.nome)}"`)}</div>`).join("");
const campoSenha = () => `<label>Sua senha atual${est.demo ? " (nesta demonstração: demonstracao)" : ""}<input name="senha" type="password" autocomplete="current-password" maxlength="200" required></label>`;
const PODERES = [["excluir", "Excluir pessoas"], ["renovar", "Renovar cadastros"], ["bloquear", "Bloquear datas e alterar feriados"], ["avisar", "Enviar avisos aos alunos"], ["relatorios", "Baixar e imprimir relatórios"]];
// ---------- Rastreamento ----------
const nomeViagem = x => `${x.dir === "ida" ? "Ida" : "Volta"}, ${x.turno}`;
const horaMs = ms => new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Fortaleza" });
const linha = (a, b) => `<div class="ln"><span>${a}</span><b>${b}</b></div>`;
const fraco = m => m > 100 ? "fraca" : m > 30 ? "média" : "boa";
const marcaNesteAparelho = id => { try { id ? sessionStorage.setItem("rastreio", id) : sessionStorage.removeItem("rastreio"); } catch { /* só não retoma sozinho */ } };
const nesteAparelho = () => { try { return sessionStorage.getItem("rastreio"); } catch { return null; } };
function pintarRastreio() {
  const e = $("#rast"), d = dados.rast, ativo = tx.fase === "ativo", b = $('nav [data-v="rastreio"]');
  if (b && !!b.querySelector(".vivo") !== ativo) { b.querySelectorAll(".selo,.vivo").forEach(x => x.remove()); if (ativo) b.insertAdjacentHTML("beforeend", '<b class="selo gps">GPS</b><i class="vivo"></i>'); }
  if (tx.fase !== "obtendo") marcaNesteAparelho(ativo ? tx.viagem.id : null);
  if (!e || !d) return;
  const semRede = ativo && (!tx.conexao || !navigator.onLine), escolhida = $("#rast-viagem")?.value || dados.rastEscolha || "";
  const estado = tx.fase === "obtendo" ? ["pend", "Procurando o GPS"] : ativo ? semRede ? ["pend", "Sem conexão"] : !tx.gps ? ["pend", "GPS sem sinal"] : ["ok", "GPS ATIVO"] : d.minha ? ["pend", "Rastreamento ativo"] : tx.fase === "encerrado" ? ["", "Rastreamento encerrado"] : ["par", "Disponível"];
  const cab = v => `<div class="cab"><div><h3>${v ? nomeViagem(v) : "Rastreamento GPS"}</h3><small>Motorista: ${esc(est.eu.nome)}</small></div><span class="tag ${estado[0]}">${estado[1]}</span></div>`;
  let h;
  if (ativo) h = `<section class="bx" aria-live="polite">${cab(tx.viagem)}
    ${linha("Última transmissão confirmada", horaMs(tx.em))}${linha("Internet", semRede ? "Sem conexão" : "Conectado")}${linha("Precisão do GPS", !tx.gps || tx.precisao === null ? "Sem sinal" : `${fraco(tx.precisao)}, cerca de ${num(tx.precisao)} m`)}${linha("Viagem", "Em andamento")}</section>
    <p class="nota alerta"><b>Deixe esta tela aberta e o celular no suporte.</b> Com a tela bloqueada ou em outro aplicativo, o envio pode parar.${tx.trava === "sim" ? " A tela vai ficar acesa." : " Este aparelho não garantiu a tela acesa: aumente o tempo de bloqueio nas configurações do celular."}</p>${tx.fim ? `<p class="erro">${esc(tx.fim)}</p>` : ""}${btn("rastfim", "ENCERRAR RASTREAMENTO", "", "pri gigante fim")}`;
  else if (tx.fase === "obtendo") h = `<section class="bx" aria-live="polite">${cab()}<p>Procurando a localização. Se o celular perguntar, toque em <b>Permitir</b>.</p></section>`;
  else if (d.minha) h = `<section class="bx">${cab(d.minha)}<p>Você deixou este rastreamento ligado. Última transmissão: ${horaMs(d.minha.em)}.</p></section>${btn("rastretoma", "CONTINUAR NESTE APARELHO", "", "pri gigante")}${btn("rastfim", "Encerrar rastreamento", "", "bot largo-todo")}`;
  else h = `<section class="bx" aria-live="polite">${cab()}${tx.fim ? `<p>${esc(tx.fim)}</p>` : ""}${d.motivo ? `<p>Hoje não há transporte: ${esc(d.motivo)}.</p>` : `<label>Volta de hoje<select id="rast-viagem">${opts([["", "Escolha a volta"], ...d.viagens.map(x => [x.turno + "." + x.dir, `${nomeViagem(x)} (${x.ocupada ? "já em transmissão" : pl(x.alunos, "passageiro", "passageiros")})`])], escolhida)}</select></label>`}</section>
    ${d.motivo ? "" : `${btn("rastinicio", "INICIAR RASTREAMENTO", "", "pri gigante")}<p class="nota">A localização deste celular é enviada a cada 30 segundos, só durante a volta. Quem vê: os alunos da lista e a administração.</p>`}`;
  // Só troca o que mudou, para não fechar a lista de viagens nem repetir a leitura em voz alta.
  if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; }
}
ligarTransmissor(api, pintarRastreio);

let mapa = null;
const SITUACAO = {
  atual: ["ok", "Ao vivo", ""],
  desatualizada: ["pend", "Desatualizada", "Localização possivelmente desatualizada."],
  indisponivel: ["", "Sem localização recente", "Não foi possível obter uma localização recente do ônibus. O mapa mostra a última posição recebida, que é antiga."],
  encerrada: ["", "Viagem encerrada", "O motorista encerrou o rastreamento. Não há localização disponível no momento."],
  nenhuma: ["", "Sem ônibus", "Não existe ônibus em circulação no momento."],
};
// Início do aluno: enquanto o motorista transmite uma viagem dele, mostra em que etapa ela está.
// O último desenho fica guardado: o cartão já vem junto com a tela, em vez de aparecer depois e empurrar o resto.
function vivoDe(d) { const x = d.viagens.find(y => y.ativa && y.chave === d.escolhida); dados.vivoAte = x && d.viagem ? Date.now() + 120000 - (d.agora - d.viagem.em) : 0; pintarVivo(); }
function pintarVivo() {
  const b = $('nav [data-v="onibus"]'), vivo = (dados.vivoAte || 0) > Date.now(), i = b?.querySelector(".vivo");
  if (b && vivo && !i) b.insertAdjacentHTML("beforeend", '<i class="vivo" role="img" aria-label="a caminho"></i>');
  if (!vivo) i?.remove();
}
setInterval(pintarVivo, 10000);
async function buscarTrilha() {
  const meus = dados, h = meus.ini?.hoje, temViagem = !!h?.volta || (est.agora || "").slice(11, 13) < "06"; // a volta da noite pode passar da meia-noite
  if (!temViagem) { meus.trilha = ""; dados.vivoAte = 0; pintarVivo(); return; }
  const d = await api("GET", "/api/onibus").catch(() => null), x = d?.viagens.find(y => y.ativa && y.chave === d.escolhida);
  if (!d) return;
  if (meus === dados) vivoDe(d);
  const vivo = d.viagem && d.agora - d.viagem.em < 120000;
  // O ônibus fica no meio porque marca a etapa, não a distância; a estrada só anda com sinal recente.
  meus.trilha = !x ? "" : `<button type="button" class="faixa via ${vivo ? "viva" : ""}" data-a="ir" data-v="onibus" aria-label="Ônibus a caminho. ${nomeViagem(x)}, ${vivo ? "tempo real" : "sem sinal recente"}. Ver no mapa"><span class="via-e"><span class="pista"><span class="pt"><i class="sinal"></i>${vivo ? "A caminho" : "Sem sinal"}</span><i class="riscos"></i>${onibusMarca}<span class="pt mapa">Ver no mapa</span></span></span></button>`;
}
async function pintarTrilha() {
  if (!$("#trilha")) return;
  await buscarTrilha();
  const e = $("#trilha"), h = dados.trilha || "";
  if (e && e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; }
}
function ligarMapa() {
  const info = $("#bus-info"), caixa = $("#mapa");
  let pedida = dados.busPedida || "", lista = "";
  const m = mapa = abrirMapa({
    caixa,
    // Quanto do mapa o cartão cobre embaixo, para o ônibus ficar no meio da parte livre.
    folga: () => matchMedia("(min-width:900px) and (min-height:480px)").matches ? 0 : Math.max(0, caixa.getBoundingClientRect().bottom - ($(".painel-bus")?.getBoundingClientRect().top ?? 1e6)),
    buscar: async () => {
      const d = await api("GET", "/api/onibus" + (pedida ? "?viagem=" + encodeURIComponent(pedida) : ""));
      if (mapa !== m) return d;
      // A viagem vista terminou e outra começou: abre a que está em andamento.
      if (pedida && !dados.busPedida && d.viagens.some(x => x.ativa) && !d.viagens.find(x => x.chave === d.escolhida)?.ativa) setTimeout(() => { if (mapa === m) desenhar(); });
      pedida = d.escolhida || ""; dados.bus = d; vivoDe(d);
      const h = d.viagens.length > 1 ? `<div class="abas">${d.viagens.map(x => `<button type="button" data-a="busver" data-v="${esc(x.chave)}" aria-pressed="${x.chave === d.escolhida}">${nomeViagem(x)}</button>`).join("")}</div>` : "";
      if (h !== lista) $("#bus-viagens").innerHTML = lista = h;
      return d;
    },
    mostrar: (s, x, conectado) => {
      const d = dados.bus, [cor, nome, frase] = SITUACAO[s], vivo = x?.status === "ativa", esc1 = d?.viagens.find(y => y.chave === d.escolhida);
      const texto = s === "nenhuma" && d?.motivo ? `Hoje não há transporte: ${esc(d.motivo)}.` : s === "nenhuma" && d && !d.viagens.length && est.eu.papel === "aluno" ? frase + " Você não está na lista de nenhuma volta hoje." : s === "encerrada" && !/motorista/.test(x.motivo || "") ? "O rastreamento foi encerrado. Não há localização disponível no momento." : frase;
      const h = `<div class="cab">${vivo ? `<span class="q">${onibusMarca}</span>` : ""}<div><h3>${esc1 ? nomeViagem(esc1) : "Ônibus"}</h3>${vivo ? `<small>Atualizado às ${horaMs(x.em)}</small>` : ""}</div><span class="tag ${cor}">${nome}</span></div>${texto ? `<p>${texto}</p>` : ""}${conectado ? "" : "<p><b>Conexão perdida.</b> Tentando de novo automaticamente.</p>"}`;
      if (info.dataset.h !== h) { info.dataset.h = h; info.innerHTML = h; }
      $("#bus-centro").hidden = !vivo || !$("#mapa .leaflet-map-pane");
      if ($("#bus-fim")) $("#bus-fim").hidden = !vivo;
      $("#bus-atual").hidden = m?.temPasse() ?? true;
    },
  });
  m.pronto.catch(e => { if (mapa === m) info.innerHTML = `<p>${esc(e.message)}</p>${btn("ir", "Tentar de novo", 'data-v="onibus"', "bot")}`; });
}

const escolhida = d => { const t = T.flatMap(t => ["ida", "volta"].map(x => [t, x])); return t.find(([t, x]) => v.turno === t && v.traj.toLowerCase() === x) || t.find(([t, x]) => d.viagens[t][x].length) || t[0]; };
const quadro = (d, total) => { const [et, ex] = escolhida(d); return `<div class="quadro ${total ? "com-total" : ""}" role="group" aria-label="Escolha a viagem"><span></span>${T.map(t => `<span>${t}</span>`).join("")}${total ? "<span>Total</span>" : ""}${["ida", "volta"].map(x => `<span class="q-l">${x === "ida" ? "Ida" : "Volta"}</span>${T.map(t => `<button type="button" data-a="quadro" data-t="${t}" data-x="${x === "ida" ? "Ida" : "Volta"}" aria-pressed="${t === et && x === ex}" aria-label="${x}, ${t}: ${pl(d.viagens[t][x].length, "passageiro", "passageiros")}">${d.viagens[t][x].length}</button>`).join("")}${total ? `<b class="tot">${T.reduce((s, t) => s + d.viagens[t][x].length, 0)}</b>` : ""}`).join("")}</div>`; };
// No papel saem todas as viagens, qualquer que seja a escolhida na tela.
const paraPapel = d => { const g = [v.turno, v.traj]; v.turno = v.traj = "Todos"; const h = viagens(d, false); [v.turno, v.traj] = g; return h; };
const marcados1 = l => `${l.filter(p => p.embarcou !== null).length} de ${l.length} marcados`;
const TELAS = {
  rastreio: async () => {
    dados.rast = await api("GET", "/api/rastreio");
    if (dados.rast.minha && nesteAparelho() === dados.rast.minha.id) retomarRastreio(dados.rast.minha).catch(e => avisar(e.message));
    return topo("Rastreamento", longa(est.hoje)) + '<main><div id="rast"></div></main>';
  },
  onibus: async () => topo(est.eu.papel === "admin" ? "Ônibus no mapa" : "Meu ônibus", longa(est.hoje)) + `<main class="tela-mapa"><div class="mapa-caixa"><div id="mapa" role="region" aria-label="Mapa com a posição do ônibus" hidden></div></div>
    <div class="painel-bus"><button type="button" id="bus-centro" data-a="buscentro" aria-label="Centralizar no ônibus" title="Centralizar no ônibus" hidden>${svg('<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>')}</button><div id="bus-viagens"></div><section class="bx" id="bus-info" aria-live="polite"><p>Procurando o ônibus…</p></section>
    <div class="acoes-mapa"><button type="button" class="bot" id="bus-atual" data-a="busatual" hidden>Atualizar agora</button>${est.eu.papel === "admin" ? '<button type="button" class="bot" id="bus-fim" data-a="busfim" hidden>Encerrar rastreamento</button>' : ""}</div></div></main>`,

  entrar: async () => `<div class="capa">${ESTRADA}${modoEntrada()}<h1>${MARCA_V}</h1>${LOGO}</div><main class="entrada"><h2>Seu acesso</h2><form class="bx" data-f="entrar">
    <label>CPF<input name="cpf" inputmode="numeric" autocomplete="username" maxlength="14" data-cpf required></label>
    <label for="senha">PIN</label><div class="olho"><input id="senha" name="senha" type="password" autocomplete="current-password" maxlength="200" required><button type="button" data-a="ver" aria-pressed="false" aria-label="Mostrar PIN" title="Mostrar">${svg(OLHO)}</button></div>
    ${err}<button class="pri amarelo">Entrar</button></form><p class="nota">Esqueceu o PIN? Procure a Sec. de Educação.</p>${btnInstalar("bot largo-todo")}${LOGO}</main>`,
  configurar: async () => topo("Primeiro uso", "Crie o acesso da administração") + `<main><form data-f="configurar">
    <label>Código de instalação<input name="codigo" autocomplete="off" required></label><small>É o segredo CODIGO_INSTALACAO, definido no GitHub.</small><br>
    <label>Nome completo<input name="nome" autocomplete="name" maxlength="100" required></label>
    <label>CPF<input name="cpf" inputmode="numeric" autocomplete="username" maxlength="14" data-cpf required></label>
    <label>Senha, com 10 caracteres ou mais<input name="senha" type="password" autocomplete="new-password" maxlength="200" required></label>
    ${err}<button class="pri">Criar acesso</button></form></main>`,
  trocar: async () => topo("Crie seu acesso", "Primeiro acesso") + `<main>${formPin(true)}${btn("sair", "Sair")}</main>`,

  escolher: async () => topo("Olá, " + est.eu.nome.split(" ")[0], "Você tem mais de um cadastro") + `<main><h2>Qual deles quer usar agora?</h2>${perfis()}<p class="nota">Você pode trocar depois, na tela Conta.</p>${btn("sair", "Sair")}</main>`,

  termo: async () => topo("Termo de responsabilidade", "Leia e aceite para continuar") + `<main><div class="bx pre">${esc(est.termo.texto)}</div><form data-f="termo"><label class="ck"><input type="checkbox" name="aceito" required>Li e aceito o termo de responsabilidade</label>${err}<button class="pri">Aceitar e continuar</button></form>${btn("sair", "Sair")}</main>`,

  inicio: async () => {
    const d = dados.ini = await api("GET", "/api/inicio"), p = d.proximos.find(x => !semViagem(x)), e = est.eu;
    est.agora = d.agora; est.pausa = d.pausa;
    const nova = dados.trilha === undefined;
    if (nova) await Promise.race([buscarTrilha(), new Promise(r => setTimeout(r, 1500))]); // internet lenta não segura a tela
    dados.trilhaNova = nova && dados.trilha !== undefined;
    const amanha = p?.dia === soma(d.hoje.dia, 1);
    const ate = l => l > est.agora ? "Prazo: " + quando(l) : "Prazo encerrado";
    const trecho = (t, turno, vazio, l) => `<div class="${turno ? "vai" : vazio === "A confirmar" ? "conf" : "fica"}"><small>${t}</small><b>${turno || vazio}</b><small>${ate(l)}</small></div>`;
    const dias = Array.from({ length: 7 }, (_, i) => { const dia = soma(d.hoje.dia, i); return [d.hoje, ...d.proximos].find(x => x.dia === dia) || { dia, motivo: "Fim de semana" }; });
    const fds = x => x.motivo === "Fim de semana";
    const linha = (x, i) => fds(x) ? (fds(dias[i - 1] || {}) ? "" : `<li class="fds"><span class="parada"></span><span>Fim de semana, sem transporte</span></li>`) : `<li class="${i ? "" : "hoje"}"><span class="parada">${i ? `<i class="pto ${classe(x)}"></i>` : onibusMarca}</span><time datetime="${x.dia}"><small>${i ? S[dt(x.dia).getUTCDay()].slice(0, 3) : "hoje"}</small><b>${curta(x.dia)}</b></time>
      <span class="sit ${classe(x)}"><b>${classe(x) === "pend" && x.estado === "nao-informado" && !d.pausa ? "Falta responder" : rotulo(x)}</b>${x.motivo || turnos(x) ? `<small>${esc(x.motivo || (x.ida && x.ida === x.volta ? x.ida : turnos(x)))}</small>` : ""}</span>${x.editavel ? btn("dia", x.estado === "nao-informado" ? "Programar" : "Alterar", `data-dia="${x.dia}" aria-label="Alterar ${longa(x.dia)}"`) : "<span></span>"}</li>`;
    const quandoP = p && (amanha ? "amanhã" : "em " + curta(p.dia)), dataP = p && longa(p.dia)[0].toUpperCase() + longa(p.dia).slice(1);
    return topo("Olá, " + e.nome.split(" ")[0], `${e.categoria}, ${e.instituicao}`) + `<main class="inicio"><div id="trilha" data-h="${esc(dados.trilha || "")}">${dados.trilha || ""}</div>
    ${d.pausa ? `<section class="pergunta"><h2>Programação em pausa</h2><p class="pre">${esc(d.pausa)}</p>${linhaValidade(d.valido_ate)}</section>` : p ? `<section class="pergunta"><h2>${p.estado === "nao-informado" ? `Você vai no ônibus ${quandoP}?` : p.op === 3 ? `Você não vai no ônibus ${quandoP}` : `Você vai no ônibus ${quandoP}`}</h2><p>${dataP}${p.estado === "nao-informado" ? "<br>" + prazo(p).replace("Altere", "Responda").replace(/, (\d+)h/g, (_, n) => `, ${n === "1" ? "à" : "às"} ${n}h`) : ""}</p>
    ${p.estado === "programado" ? `<div class="trechos">${trecho("Ida", p.ida, "Não vou", p.prazoIda)}${trecho("Volta", p.volta, p.op === 4 ? "A confirmar" : p.op === 3 ? "Não vou" : "Não volto", p.prazoVolta)}</div>` : ""}
    ${p.editavel ? `<div class="acoes">${btn("dia", p.estado === "nao-informado" || p.op === 3 ? "Programar" : "Alterar", `data-dia="${p.dia}"`, "amarelo")}${p.op === 3 ? "" : btn("naovou", "Não vou", `data-dia="${p.dia}"`, "vazado")}</div>` : ""}${linhaValidade(d.valido_ate)}</section>` : prazoCadastro(d.valido_ate) === "venceu" ? `<section class="pergunta"><h2>Seu cadastro venceu em ${br(d.valido_ate)}</h2><p>Para voltar a programar viagens, renove pessoalmente na Sec. de Educação.</p></section>` : `<section class="pergunta"><h2>Sem viagens nos próximos dias</h2>${linhaValidade(d.valido_ate)}</section>`}
    <section class="semana2"><h2>Sua semana</h2><ol class="rota">${dias.map(linha).join("")}</ol>${btn("ir", "Ver agenda completa", 'data-v="agenda"', "sec cheio")}</section><div class="recados">${cartaoPush(true)}</div></main>`;
  },
  agenda: async () => {
    const l = dados.agenda = await api("GET", "/api/agenda?mes=" + v.mes), [a, m] = v.mes.split("-");
    const fora = l.filter(d => d.motivo && d.motivo !== "Fim de semana");
    return topo("Minha agenda", est.pausa ? "Programação em pausa" : "Marque um ou mais dias") + `<main>${est.pausa ? `<p class="nota alerta pre">${esc(est.pausa)}</p>` : ""}<div class="cols larga"><div><div class="bx"><div class="ln mes">${btn("mes", "Anterior", 'data-n="-1"')}<b aria-live="polite">${M[m - 1]} ${a}</b>${btn("mes", "Próximo", 'data-n="1"')}</div>
    <div class="cal">${S.map(s => `<small aria-hidden="true">${s[0].toUpperCase()}</small>`).join("")}${"<span></span>".repeat(dt(l[0].dia).getUTCDay())}${l.map(d => `<button data-a="sel" data-dia="${d.dia}" class="${d.dia < est.hoje ? "passou" : ""}" ${d.dia === est.hoje ? 'aria-current="date"' : ""} aria-pressed="${sel.has(d.dia)}" ${d.editavel ? "" : "disabled"} aria-label="${longa(d.dia)}: ${esc(situacao(d))}${turnos(d) ? ", " + turnos(d) : ""}"><span>${+d.dia.slice(8)}</span><i class="${d.motivo === "Fim de semana" || classe(d) === "pend" && !d.editavel ? "" : "pto " + classe(d)}"></i></button>`).join("")}</div></div>
    <p class="legenda">${[["ok", "Ida e volta"], ["par", "Só ida ou só volta"], ["pend", "Falta responder"], ["nao", "Não vou"], ["sem", "Sem transporte"]].map(x => `<span><i class="pto ${x[0]}"></i>${x[1]}</span>`).join("")}</p>
    </div><div><p class="nota so-desktop">Marque os dias no calendário e depois programe todos de uma vez.</p><button class="pri" data-a="programar" id="bprog" ${sel.size ? "" : "hidden"}>Programar ${pl(sel.size, "dia", "dias")}</button>
    ${fora.length ? `<h2>Sem transporte neste mês</h2><div class="bx">${fora.map(d => `<div class="ln"><span>${longa(d.dia)}<small>${esc(d.motivo)}</small></span></div>`).join("")}</div>` : ""}</div></div></main>`;
  },
  avisos: async () => {
    const [l, bl] = await Promise.all([api("GET", "/api/avisos"), est.eu.papel === "aluno" ? api("GET", "/api/bloqueios") : []]);
    if (l[0] && !l[0].lida || est.naoLidas) { await api("POST", "/api/avisos/lidos", { ate: l[0]?.id }); est.naoLidas = 0; }
    return topo("Avisos", "Recados do transporte") + `<main>${pushAtivo() ? "" : cartaoPush()}${bl.length ? `<h2>Datas sem transporte</h2><div class="bx">${bl.map(b => `<div class="ln"><span>${b.de === b.ate ? br(b.de) : `${br(b.de)} a ${br(b.ate)}`}<small>${esc(b.motivo)}</small></span></div>`).join("")}</div>` : ""}${[["Hoje", l.filter(n => n.criada.slice(0, 10) === est.hoje)], ["Anteriores", l.filter(n => n.criada.slice(0, 10) !== est.hoje)]].map(([t, x]) => x.length ? `<h2 class="quando">${t}</h2>${x.map(cartaoAviso).join("")}` : "").join("") || vazio("Tudo em dia por aqui", "Quando houver um recado ou lembrete, ele aparece nesta tela.")}
    ${pushAtivo() ? cartaoPush() : ""}</main>`;
  },
  conta: async () => topo("Conta", est.eu.nome) + `<main><div class="cols"><div>${est.perfis?.length > 1 ? `<h2>Meus cadastros</h2>${perfis(true)}` : ""}${est.eu.valido_ate || est.termo?.em ? `<h2>Situação do cadastro</h2><div class="bx">${est.eu.valido_ate ? `<p>${prazoCadastro(est.eu.valido_ate) === "venceu" ? "Venceu em" : "Válido até"} <b>${br(est.eu.valido_ate)}</b></p><small>A renovação é presencial, na Sec. de Educação.</small>` : ""}${est.termo?.em && est.termo.texto ? `<details class="termo"><summary>Termo aceito em ${br(est.termo.em)}</summary><div class="pre">${esc(est.termo.texto)}</div></details>` : ""}</div>` : ""}<h2>Aparência</h2><div class="bx"><div class="apar" role="radiogroup" aria-label="Aparência">${[["light", "Claro"], ["dark", "Escuro"]].map(([k, n]) => `<label><input type="radio" name="aparencia" value="${k}" ${(k === "dark") === escuro() ? "checked" : ""}><span>${n}</span></label>`).join("")}</div></div><h2>Trocar ${est.eu.papel === "admin" ? "senha" : "PIN"}</h2><div class="bx">${formPin(false)}</div>
    </div><div>${instalado() ? "" : `<div data-instalar><h2>Aplicativo</h2><div class="bx"><p class="nota">Tenha o sistema com ícone próprio no celular ou no computador.</p>${btnInstalar("sec")}</div></div>`}<h2>Privacidade</h2><div class="bx">${privacidade()}<a class="sec" href="/api/meus-dados" download>Baixar os dados deste cadastro</a></div>${btn("sair", "Sair deste aparelho", "", "sec perigo")}</div></div></main>`,

  embarque: async () => {
    const h = est.hoje, d = await api("GET", "/api/embarque?dia=" + (v.dia === soma(h, 1) ? v.dia : h));
    dados.dia = d.dia; dados.viagens = d.viagens;
    const [et, ex] = escolhida(d), l = d.viagens[et][ex], hj = d.dia === h;
    return topo("Embarque", longa(d.dia)) + `<main><div class="abas dias-emb">${[[h, "Hoje"], [soma(h, 1), "Amanhã"]].map(x => `<button data-a="vdia" data-dia="${x[0]}" aria-pressed="${d.dia === x[0]}">${x[1]}</button>`).join("")}</div>
    ${d.motivo ? `<div class="bx">Sem transporte: ${esc(d.motivo)}</div>` : `${quadro(d)}<div class="lista-cab"><h2>${ex === "ida" ? "Ida" : "Volta"}, ${et}</h2><span id="marcados" aria-live="polite">${hj ? marcados1(l) : pl(l.length, "passageiro", "passageiros")}</span></div><div class="links">${btnAtraso(d)}${btn("imprimir", "Imprimir lista", "", "bot")}</div><div class="chamada">${listaEmbarque(l, hj && ex)}</div><div id="papel" class="so-papel">${paraPapel(d)}</div>`}</main>`;
  },

  movimentacao: async () => {
    if (v.aba === "relatorio" && !pode("relatorios")) v.aba = "dia";
    if (VIAGENS[v.aba]) return VIAGENS[v.aba]();
    const d = await api("GET", "/api/admin/dia?dia=" + v.dia);
    dados.dia = d.dia; dados.viagens = d.viagens;
    const [et, ex] = escolhida(d), l = d.motivo ? [] : d.viagens[et][ex];
    const pend = (t, l, f) => l.length ? `<details class="bx pend-l" ${l.length < 6 ? "open" : ""}><summary><b>${t}: ${l.length}</b></summary>${l.map(p => `<div class="ln"><span>${esc(p.nome)}<small>${esc(f(p))}</small></span></div>`).join("")}</details>` : "";
    return topo("Viagens", longa(d.dia)) + `<main><div class="barra topo-dia">${abas()}<label class="nao-papel" aria-label="Data"><input type="date" value="${d.dia}" data-v="dia" required></label>${d.dia === est.hoje ? btn("ir", "Ver no mapa", 'data-v="onibus"', "bot forte") : ""}</div>
    ${est.pausa ? `<p class="nota alerta nao-papel"><b>Programação em pausa.</b> Os alunos não programam nem alteram viagens. O que já estava marcado continua valendo.</p>` : ""}${d.motivo ? `<div class="bx">Sem transporte: ${esc(d.motivo)}</div>` : `<div class="so-papel">${paraPapel(d)}</div><div class="dia-adm"><div>${quadro(d, true)}<div class="lista-cab"><h2>${ex === "ida" ? "Ida" : "Volta"}, ${et}</h2><span>${pl(l.length, "passageiro", "passageiros")}</span></div><div class="links">${d.dia >= est.hoje ? btn("incluir", "Incluir aluno") : ""}${btnAtraso(d)}${btn("imprimir", "Imprimir")}</div><div class="chamada duas-col">${listaEmbarque(l)}</div></div>
    <div><h2>Pendências</h2>${pend("Não informaram", d.naoInformados, p => p.instituicao) + pend("Volta a confirmar", d.aConfirmar, p => `${p.instituicao}, turno habitual: ${p.turno}`) || '<div class="bx">Nenhuma pendência.</div>'}</div></div>`}</main>`;
  },
  pessoas: async () => {
    dados.pessoas = await api("GET", "/api/admin/pessoas");
    dados.inst = await api("GET", "/api/admin/instituicoes");
    return topo("Pessoas", "Cadastros e acessos") + `<main><div class="barra pessoas"><label class="busca">Buscar por nome<input type="search" id="busca" value="${esc(v.busca)}"></label>
    <div class="duas">${campoSel("fTurno", "Período", ["Todos", ...T], v.fTurno, 'data-l="fTurno"')}${campoSel("fInst", "Instituição", ["Todas", ...dados.inst], v.fInst, 'data-l="fInst"')}</div><div class="lado">${btn("nova", "Cadastrar pessoa", "", "pri")}</div></div>
    <label class="ck direita"><input type="checkbox" id="inativos" ${v.inativos ? "checked" : ""}>Mostrar desativados</label><label class="ck direita"><input type="checkbox" id="renovar" ${v.renovar ? "checked" : ""}>Só vencidos ou vencendo</label><div id="lista">${listaPessoas()}</div><div id="lote" class="lote nao-papel" role="region" aria-label="Pessoas selecionadas" ${v.varios ? "" : "hidden"}>${barraLote()}</div></main>`;
  },
  bloqueios: async () => {
    const [l, fer] = await Promise.all([api("GET", "/api/admin/bloqueios"), api("GET", "/api/admin/feriados")]), h = est.hoje;
    dados.bloqueios = l; dados.feriados = fer;
    const notas = o => [o.de === o.ate ? S[dt(o.de).getUTCDay()] : "", o.ativo ? "" : o.unico ? "haverá ônibus em " + o.ano : "haverá ônibus todos os anos", o.ativo && o.unico ? "alterado só em " + o.ano : ""].filter(Boolean).join(", ");
    return topo("Bloqueio de datas", "Recessos e feriados") + `<main><div class="cols">${pode("bloquear") ? `<div><h2>Novo bloqueio</h2><form class="bx" data-f="bloqueio"><div class="duas"><label>Data inicial<input name="de" type="date" min="${h}" required></label><label>Data final<input name="ate" type="date" min="${h}"></label></div>
    <small>Para um único dia, deixe a data final vazia.</small><br><label>Motivo<input name="motivo" maxlength="120" placeholder="Ex.: recesso escolar" required></label>
    <fieldset><legend>Este bloqueio se repete?</legend><label class="ck"><input type="radio" name="anual" value="0" required>Não, só nesta data</label><label class="ck"><input type="radio" name="anual" value="1">Sim, todos os anos</label></fieldset>${err}<button class="pri">Bloquear e avisar alunos</button></form></div>` : '<div><p class="nota">O Master não liberou esta função para administradores.</p></div>'}
    <div><h2>Períodos bloqueados</h2><div class="bx">${l.map(b => `<div class="ln"><span>${b.de === b.ate ? br(b.de) : `${br(b.de)} a ${br(b.ate)}`}<small>${esc(b.motivo)}${b.ate < h ? ", encerrado" : ""}</small></span>${b.ate < h || !pode("bloquear") ? "" : `<div class="acs">${btn("editarbloq", "Editar", `data-id="${b.id}" aria-label="Editar bloqueio de ${br(b.de)}"`)}${btn("desbloquear", "Remover", `data-id="${b.id}" aria-label="Remover bloqueio de ${br(b.de)}"`, "sec perigo")}</div>`}</div>`).join("") || "Nenhum período bloqueado."}</div>
    <h2>Feriados e datas de todo ano</h2><div class="bx">${fer.map(o => `<div class="ln ${o.ativo ? "" : "livre"}"><span>${o.de === o.ate ? br(o.de) : `${br(o.de)} a ${br(o.ate)}`}, ${esc(o.nome)}<small>${notas(o)}</small></span><div class="acs">${pode("bloquear") ? btn("feriado", "Alterar", `data-c="${o.chave}" aria-label="Alterar ${esc(o.nome)}"`) : ""}${o.proprio && o.ativo && pode("bloquear") ? btn("tirarferiado", "Remover", `data-c="${o.chave}" aria-label="Remover ${esc(o.nome)}"`, "sec perigo") : ""}</div></div>`).join("")}</div>
    <small>A lista mostra a próxima vez de cada data. Fins de semana já ficam sem transporte.</small></div></div></main>`;
  },
  comunicar: async () => {
    const l = await api("GET", "/api/admin/comunicados");
    return topo("Avisar", "Mensagem aos alunos") + `<main><div class="cols">${pode("avisar") ? `<div><h2>Novo aviso</h2><form class="bx" data-f="comunicado">${campoSel("dest", "Destinatários", ["Todos", ...T.map(t => [t, "Período da " + t.toLowerCase()]), ["Alunos", "Somente alunos"], ["Estagiários", "Somente estagiários"]], "Todos")}
    <label>Título<input name="titulo" maxlength="100" required></label><label>Mensagem<textarea name="texto" rows="5" maxlength="2000" required></textarea></label>${err}<button class="pri">Publicar e notificar</button></form></div>` : '<div><p class="nota">O Master não liberou esta função para administradores.</p></div>'}
    <div><h2>Publicados</h2>${l.map(c => `<div class="bx"><div class="cab"><b>${esc(c.titulo)}</b><small>${br(c.criado)}</small></div><p class="pre">${esc(c.texto)}</p><small class="pe">Para: ${esc(c.dest)}, ${pl(c.enviados, "destinatário", "destinatários")}</small></div>`).join("") || vazio("Nenhum aviso publicado", "Os avisos que você enviar ficam guardados aqui.")}</div></div></main>`;
  },
  ajustes: async () => {
    const c = await api("GET", "/api/admin/config"), ver = v.ajuste, subt = { regras: "Prazos, pausa e termo", acesso: "Permissões e conexões", dados: "Limpeza, cópia e registro" };
    const tela = { regras: async () => {
      dados.modelo = c.modeloTermo;
      return `<form data-f="config"><div class="grade">${T.map(t => `<section><h2>${t}</h2><div class="bx">${["ida", "volta"].map(d => { const p = c.prazos[t][d], n = `${t}.${d}`; return `<h3>${d === "ida" ? "Ida" : "Volta"}</h3><div class="duas"><label>Alterar até<input type="time" name="hora.${n}" value="${p.hora}" required></label>${campoSel("vesp." + n, "Do dia", [["1", "Anterior"], ["0", "Da viagem"]], p.vespera ? "1" : "0")}</div>`; }).join("")}</div></section>`).join("")}</div>
    <h2>Rastreamento do ônibus</h2><div class="bx tres"><label>Encerrar sozinho se ficar sem sinal por (minutos)<input name="tolerancia" type="number" min="5" max="120" value="${c.toleranciaRastreio}" required></label></div>
    <h2>Pausa da programação</h2><div class="bx"><label class="ck"><input type="checkbox" name="pausa" ${c.pausa.ativa ? "checked" : ""}>Pausar a programação dos alunos</label><label>Recado para os alunos<textarea name="recado" rows="3" maxlength="300" placeholder="Ex.: Estamos de férias. A programação volta em 1º de fevereiro.">${esc(c.pausa.recado)}</textarea></label><small>Durante a pausa, o aluno vê o recado no Início e não programa nem altera viagens. O que já estava marcado continua valendo. Para dias sem ônibus, use Bloqueios.</small></div>
    <h2>Termo de responsabilidade</h2><div class="bx"><label>Texto do termo<textarea name="termo" rows="9" maxlength="6000" placeholder="Vazio: o aceite não é exigido">${esc(c.termo)}</textarea></label><small>Ao salvar um texto novo, todos os alunos precisam ler e aceitar antes de continuar usando o sistema.</small>${c.termo ? "" : btn("modelo", "Usar o modelo sugerido")}</div>${err}<button class="pri">Salvar ajustes</button></form>`;
    }, acesso: async () => {
      const [l, pes] = await Promise.all(["acessos", "pessoas"].map(x => api("GET", "/api/admin/" + x)));
      dados.outros = pes.filter(p => p.papel === "admin" && !p.inativo && p.id !== est.eu.id);
      return `<form data-f="config"><h2>Tempo para desconectar</h2><div class="bx"><div class="tres">${[["admin", "Administrador"], ["motorista", "Motorista"], ["aluno", "Aluno"]].map(([p, nome]) => { const x = c.acesso[p], d = x % 24 === 0; return `<div class="tempo"><label>${nome}<input name="tempo.${p}" type="number" min="1" max="${LIMITE_ACESSO[p][d ? "d" : "h"]}" inputmode="numeric" value="${d ? x / 24 : x}" required></label><select name="unid.${p}" data-unid="${p}" aria-label="${nome}: horas ou dias">${opts([["h", "horas"], ["d", "dias"]], d ? "d" : "h")}</select></div>`; }).join("")}</div><small>O tempo conta a partir da entrada. Quando acaba, a pessoa precisa entrar de novo com CPF e PIN ou senha. Um tempo menor já vale para quem está conectado; um tempo maior vale na próxima entrada.</small></div>
    <h2>O que o Administrador pode fazer</h2><div class="bx">${PODERES.map(([x, t]) => `<label class="ck"><input type="checkbox" name="pode.${x}" ${c.permissoes[x] ? "checked" : ""}>${t}</label>`).join("")}<small>Vale para todos os administradores. O Master sempre pode tudo. Viagens, presenças, atrasos e cadastros continuam liberados.</small></div>
    <h2>PIN inicial de alunos e motoristas</h2><div class="bx">${fichas("pinInicial", [["sorteado", "Sorteado"], ["cpf", "6 primeiros números do CPF"]], c.pinInicial)}<small>O sorteado aparece uma vez, ao cadastrar, para você entregar à pessoa. É o mais seguro: o do CPF pode ser adivinhado por quem souber o número. Quem já tem PIN continua com o mesmo.</small></div>${err}<button class="pri">Salvar ajustes</button></form>
    <h2>Acessos abertos</h2><div class="bx"><p>${pl(l.length, "pessoa conectada", "pessoas conectadas")}</p><details class="copias"><summary>Ver quem está conectado</summary><div id="acessos">${linhasAcessos(l)}</div></details>${btn("todosfora", "Desconectar todos", "", "sec perigo")}</div>
    <h2>Passar o Master</h2><div class="bx"><p class="nota">Use quando mudar o responsável na Sec. de Educação. Você passa a ser Administrador.</p>${dados.outros.length ? btn("passar", "Passar para outra pessoa", "", "bot") : "<p>Cadastre antes outro administrador, em Pessoas.</p>"}</div>`;
    }, dados: async () => {
      const [a, cp] = await Promise.all(["auditoria", "copias"].map(x => api("GET", "/api/admin/" + x)));
      return `<form data-f="config"><h2>Limpeza dos registros</h2><div class="bx"><div class="tres"><label>Apagar registros após (meses)<input name="retencao" type="number" min="3" max="60" inputmode="numeric" value="${c.retencaoMeses}" required></label></div><small>Depois desse tempo, o sistema apaga sozinho viagens, presenças, avisos, bloqueios encerrados, últimas ações e cadastros desativados. Quem está ativo continua cadastrado. Ao diminuir o número, os registros mais antigos que o novo prazo são apagados na próxima limpeza automática.</small></div>${err}<button class="pri">Salvar ajustes</button></form>
    <h2>Cópias de segurança</h2><div class="bx"><p class="nota">O sistema faz uma cópia por dia e guarda as duas mais recentes. Quando chega uma nova, a mais antiga é apagada. Baixe uma de vez em quando e guarde fora do sistema.</p><div id="copias">${linhasCopias(cp)}</div>${btn("copiar", "Fazer cópia agora", "", "bot")}</div>
    <h2>Registro de ações</h2><form class="bx" data-f="registro"><div class="tres"><label>Nome da pessoa<input name="nome" type="search" maxlength="100" autocomplete="off"></label><label>De<input name="de" type="date" max="${est.hoje}"></label><label>Até<input name="ate" type="date" max="${est.hoje}"></label></div>${err}<button class="bot">Buscar</button></form><div class="bx" id="registro">${linhasRegistro(a)}${maisRegistro(a)}</div>`;
    } };
    return topo("Ajustes", subt[ver]) + `<main><div class="abas partes" role="group" aria-label="Partes dos ajustes">${[["regras", "Regras"], ["acesso", "Acesso"], ["dados", "Dados"]].map(([x, t]) => `<button type="button" data-a="ajuste" data-v="${x}" aria-pressed="${ver === x}">${t}</button>`).join("")}</div>${await tela[ver]()}${btn("ir", "Minha conta", 'data-v="conta"', "bot")}</main>`;
  },
};
// Maior tempo aceito, em horas e em dias. O servidor confere de novo.
const LIMITE_ACESSO = { admin: { h: 720, d: 30 }, motorista: { h: 720, d: 30 }, aluno: { h: 2160, d: 90 } };
document.addEventListener("change", e => { const p = e.target.dataset?.unid; if (p) e.target.form.elements["tempo." + p].max = LIMITE_ACESSO[p][e.target.value]; });
// Ordem escolhida no cabeçalho da lista: quem não tem o dado fica no fim, nos dois sentidos.
const COLUNAS = { nome: ["Nome", p => p.nome], inst: ["Instituição", p => p.papel === "aluno" ? p.instituicao : ""], validade: ["Validade", p => p.papel === "aluno" ? p.valido_ate : ""] };
const marcados = new Set(); // pessoas selecionadas para uma ação em grupo
function filtradas() {
  const sa = t => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), b = sa(v.busca), valor = COLUNAS[v.ord][1], s = v.desc ? -1 : 1;
  return dados.pessoas.filter(p => (v.inativos || !p.inativo) && (!v.renovar || prazoCadastro(p.valido_ate)) && sa(p.nome).includes(b) && (v.fTurno === "Todos" || p.periodos.includes(v.fTurno)) && (v.fInst === "Todas" || p.instituicao === v.fInst))
    .sort((a, b) => { const x = valor(a), y = valor(b); return !x || !y ? !x - !y : s * x.localeCompare(y, "pt-BR", { sensitivity: "base" }); });
}
function listaPessoas() {
  const l = filtradas(), livres = l.filter(p => !fixo(p));
  const quem = p => {
    const prazo = prazoCadastro(p.valido_ate), dado = p.papel === "aluno" ? `${esc(p.categoria)}, ${esc(p.instituicao)}, ${p.periodos.join(", ")}` : papelDe(p);
    const estado = [p.papel !== "aluno" || prazo ? "" : p.valido_ate ? "válido até " + br(p.valido_ate) : "sem validade definida", p.inativo ? "desativado" : p.trocar ? "ainda não entrou com o PIN atual" : p.termo?.pendente ? "termo pendente" : ""].filter(Boolean).join(", ");
    return `${esc(p.nome)}<small><i>${dado}</i>${estado ? '<i class="sp">, </i>' : ""}<i>${estado}${prazo ? `<b class="prazo ${prazo}">${prazo === "venceu" ? "Venceu em" : "Vence em"} ${br(p.valido_ate)}</b>` : ""}</i></small>`;
  };
  const linha = p => v.varios
    ? `<label class="ln"><input type="checkbox" data-marca="${p.id}" ${marcados.has(p.id) ? "checked" : ""} ${fixo(p) ? "disabled" : ""}><span>${quem(p)}</span></label>`
    : `<div class="ln ${aoLado() && dados.aberta === p.id ? "atual" : ""}" data-id="${p.id}"><span data-a="pessoa" data-id="${p.id}">${quem(p)}</span><div class="acs">${!p.inativo && pode("renovar") && prazoCadastro(p.valido_ate) ? btn("renovar", "Renovar", `data-id="${p.id}" aria-label="Renovar cadastro de ${esc(p.nome)}"`) : ""}${fixo(p) ? "" : `<button type="button" class="mais" data-a="mais" aria-expanded="false" aria-label="Opções de ${esc(p.nome)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg></button><div class="menu">`}${fixo(p) ? "" : btn("novopin", p.papel === "admin" ? "Nova senha" : est.pinCpf ? "PIN padrão" : "Novo PIN", `data-id="${p.id}" aria-label="Gerar novo PIN para ${esc(p.nome)}"`)}${btn("pessoa", "Abrir", `data-id="${p.id}" aria-label="Abrir ${esc(p.nome)}"`)}${fixo(p) ? "" : "</div>"}</div></div>`;
  const ordem = `<div class="ordem nao-papel" role="group" aria-label="Ordenar a lista">${Object.entries(COLUNAS).map(([c, [t]]) => `<button type="button" data-a="ordenar" data-c="${c}" aria-pressed="${v.ord === c}" aria-label="Ordenar por ${t.toLowerCase()}${v.ord === c ? v.desc ? ", ordem decrescente" : ", ordem crescente" : ""}">${t}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${v.ord === c && v.desc ? "M2 4l4 4 4-4" : "M2 8l4-4 4 4"}"/></svg></button>`).join("")}</div>`;
  return `<div class="cab-lista"><p role="status" class="qtd">${pl(l.length, "pessoa", "pessoas")}</p>${v.varios ? livres.length ? btn("todos", livres.every(p => marcados.has(p.id)) ? "Desmarcar todas" : "Marcar todas") : "" : btn("varios", "Selecionar várias")}</div><div class="bx gente">${l.length ? ordem + l.map(linha).join("") : "Ninguém encontrado. Mude a busca ou os filtros."}</div>`;
}
const escolhidas = () => dados.pessoas.filter(p => marcados.has(p.id));
const ativos = () => escolhidas().filter(p => !p.inativo);
const recebem = () => ativos().filter(p => p.papel === "aluno");
const nomes = l => `<p class="nomes" tabindex="0">${l.map(p => `${esc(p.nome)}, ${p.papel === "aluno" ? esc(p.instituicao) : papelDe(p)}`).join("<br>")}</p>`;
function barraLote() {
  const n = marcados.size, vis = new Set(filtradas().map(p => p.id)), fora = [...marcados].filter(id => !vis.has(id)).length;
  return `<b role="status">${n ? pl(n, "selecionada", "selecionadas") : "Nenhuma selecionada"}${fora ? `<small>${fora} fora do filtro atual</small>` : ""}</b><div>${pode("avisar") ? btn("avisarvarios", "Avisar", recebem().length ? "" : "disabled", "bot") : ""}${btn("desativarvarios", "Desativar", ativos().length ? "" : "disabled", "sec perigo")}${btn("varios", "Cancelar")}</div>`;
}
function pintarLote() {
  const e = $("#lote"), t = $("[data-a=todos]"), l = filtradas().filter(p => !fixo(p));
  e.hidden = !v.varios; e.innerHTML = barraLote();
  if (t) t.textContent = l.every(p => marcados.has(p.id)) ? "Desmarcar todas" : "Marcar todas";
}
const mostrarLista = () => { $("#lista").innerHTML = listaPessoas(); pintarLote(); };
const fimLote = m => { v.varios = false; marcados.clear(); return depois(m); };

function formPessoa(p) {
  if (p && p.id !== est.eu.id && fixo(p)) {
    abrir(`<h2 id="folha-titulo">${esc(p.nome)}</h2><p>${papelDe(p)}, CPF ${p.cpf}</p><p class="nota">Só o Master pode alterar ou remover administradores.</p>${btn("fechar", "Fechar")}`);
    dados.aberta = p.id;
    return;
  }
  const papel = p?.papel || "aluno", per = p?.periodos || [];
  abrir(`<h2 id="folha-titulo">${p ? "Editar cadastro" : "Cadastrar pessoa"}</h2>${p ? `<div class="quem"><b>${esc(p.nome)}</b><span>${papelDe(p)}, CPF ${p.cpf}</span>${p.inativo ? `<span>Desativado em ${br(p.inativo)}</span>` : ""}${p.termo ? `<span>${p.termo.pendente ? "Termo pendente" : "Termo aceito em " + br(p.termo.em)}</span>` : ""}</div>` : ""}<form data-f="pessoa" data-id="${p?.id || ""}">
  <section class="f-sec"><h3>Dados pessoais</h3>${p ? "" : campoSel("papel", "Tipo de acesso", Object.entries(PAPEL).filter(([x]) => x !== "admin" || est.eu.master), papel, "data-papel") + '<label>CPF<input name="cpf" inputmode="numeric" maxlength="14" data-cpf autocomplete="off" required></label>'}
  <label>Nome completo<input name="nome" maxlength="100" value="${esc(p?.nome)}" autocomplete="off" required></label>
  <label>Telefone com DDD<input name="tel" type="tel" maxlength="15" value="${esc(tel(p?.tel || ""))}" data-tel required></label></section>
  <section class="f-sec" id="so-aluno" ${papel === "aluno" ? "" : "hidden"}><h3>Transporte</h3>${campoSel("instituicao", "Instituição", dados.inst, p?.instituicao)}
  <details class="nova"><summary>A instituição não está na lista</summary><div class="junto"><input id="nova-inst" maxlength="80" placeholder="Nome da instituição" aria-label="Nome da nova instituição">${btn("inst", "Adicionar", "", "bot")}</div></details>
  <fieldset><legend>Categoria</legend>${fichas("categoria", [["Aluno", "Aluno"], ["Estagiário", "Estagiário"]], p?.categoria || "Aluno")}</fieldset>
  <fieldset><legend>Períodos que a pessoa usa</legend>${fichas("periodos", T.map(t => [t, t]), per, "", "checkbox")}</fieldset>${p ? '<small>Retirar um período cancela as viagens futuras nele e avisa a pessoa.</small>' : ""}
  <div class="duas" id="habitual" ${per.length > 1 ? "" : "hidden"}>${campoSel("per_ida", "Ida habitual", per, p?.per_ida)}${campoSel("per_volta", "Volta habitual", per, p?.per_volta)}</div>
  <label>Validade do cadastro<input type="date" name="valido_ate" ${p?.valido_ate < est.hoje ? "" : `min="${est.hoje}"`} value="${p?.valido_ate || ""}" ${p && !pode("renovar") ? "disabled" : ""}></label>${p && !pode("renovar") ? "" : PRAZOS}<small>${prazoCadastro(p?.valido_ate) === "venceu" ? "<b class=\"prazo venceu\">Cadastro vencido.</b> " : ""}${p ? pode("renovar") ? "Renove só com a pessoa presente. " : "Só o Master pode renovar. " : ""}Sem data, o cadastro não vence.</small></section>
  ${err}<button class="pri">${p ? "Salvar cadastro" : "Cadastrar"}</button></form>
  ${p && p.id !== est.eu.id ? `<section class="f-sec acesso"><h3>Acesso</h3><div class="ln"><span>${p.papel === "admin" ? "Senha" : "PIN"}<small>${p.papel === "admin" ? "Se a pessoa esqueceu a senha" : "Se a pessoa esqueceu o PIN"}</small></span>${btn("novopin", p.papel === "admin" ? "Gerar senha" : est.pinCpf ? "Voltar ao padrão" : "Gerar PIN", `data-id="${p.id}"`)}</div>
  <div class="ln"><span>${p.inativo ? "Cadastro desativado" : "Desativar"}<small>${p.inativo ? "A pessoa não consegue entrar" : "Tira o acesso e guarda o histórico"}</small></span>${btn("ativo", p.inativo ? "Reativar" : "Desativar", `data-id="${p.id}" data-on="${p.inativo ? 1 : ""}"`)}</div>
  ${pode("excluir") ? `<div class="ln"><span>Excluir<small>Apaga tudo, sem volta</small></span>${btn("excluir", "Excluir", `data-id="${p.id}"`, "sec perigo")}</div>` : ""}</section>` : ""}${btn("fechar", "Cancelar")}`, !!p);
  dados.aberta = p?.id;
  for (const x of document.querySelectorAll("#lista .ln")) x.classList.toggle("atual", +x.dataset.id === dados.aberta);
}
const rotuloPin = p => p.papel === "admin" ? "Nova senha provisória" : est.pinCpf ? "Voltar ao PIN padrão" : "Gerar novo PIN";
const mostrarPin = (nome, r, papel) => abrir(r.padrao
  ? `<h2 id="folha-titulo">PIN de ${esc(nome)}</h2><p>O PIN é formado pelos <b>seis primeiros números do CPF</b> da pessoa.</p><br><p>Ao entrar, ela precisa criar um PIN próprio. Peça que faça isso logo: até lá, quem souber o CPF consegue entrar no lugar dela.</p>${btn("fechar", "Entendi", "", "pri")}`
  : `<h2 id="folha-titulo">${papel === "admin" ? "Senha provisória" : "PIN provisório"} de ${esc(nome)}</h2><p class="pin">${r.pin}</p><p>Anote e entregue só a esta pessoa. ${papel === "admin" ? "A senha" : "O PIN"} aparece só agora. No primeiro acesso, a pessoa cria ${papel === "admin" ? "a própria" : "o próprio"}.</p>${btn("fechar", "Já anotei", "", "pri")}`);
// Trajetos do aluno escolhido: mostra o que ele já tem no dia e oferece só os turnos do cadastro.
const trechosIncluir = p => ["ida", "volta"].map(x => {
  const tem = T.find(t => dados.viagens[t][x].some(y => y.id === p.id));
  return campoSel(x, x === "ida" ? "Ida" : "Volta", [["", tem ? "Manter " + tem : "Não incluir"], ...p.periodos.filter(t => t !== tem)], "");
}).join("");
// risco: botão vermelho, para o que não tem volta.
const confirmar = (titulo, texto, acao, d, rotulo, risco, quem = "") => abrir(`<h2 id="folha-titulo">${esc(titulo)}</h2>${quem}<p>${esc(texto)}</p>${err}${btn(acao, rotulo, d, risco ? "pri risco" : "pri")}${btn("fechar", "Cancelar")}`);

// Dias que a pessoa já conhece pela tela aberta: Início traz os próximos, Agenda traz o mês.
const diasDaTela = () => [...new Map([...(dados.agenda || []), ...(dados.ini ? [dados.ini.hoje, ...dados.ini.proximos] : [])].map(x => [x.dia, x])).values()].sort((a, b) => a.dia < b.dia ? -1 : 1);
const escolhas = (nome, l, x, tipo = "radio") => `<div class="esc n${l.length}">${l.map(([valor, texto, cor = "", nomeLido = ""]) => `<label class="${cor}"><input type="${tipo}" name="${nome}" value="${esc(valor)}" ${[].concat(x).includes(valor) ? "checked" : ""} ${nomeLido ? `aria-label="${esc(nomeLido)}"` : ""}><span>${texto}</span></label>`).join("")}</div>`;
function programar(dias) {
  dias = [...dias].sort();
  const l = diasDaTela(), d = l.find(x => x.dia === dias[0]) || {}, e = est.eu, per = e.periodos, op = d.op === 4 ? 1 : d.op ?? 0;
  // Os dias escolhidos e, até completar cinco, os próximos que ainda podem ser programados.
  const livres = l.filter(x => x.editavel && !dias.includes(x.dia)).map(x => x.dia), mostra = [...dias, ...[...livres.filter(x => x > dias[0]), ...livres.filter(x => x < dias[0]).reverse()].slice(0, Math.max(0, 5 - dias.length))].sort();
  const max = [soma(est.hoje, 366), e.valido_ate || "9999"].sort()[0], turno = x => per.includes(x) ? x : per[0], quandoT = t => t === "Manhã" ? "de manhã" : "à " + t.toLowerCase();
  const linha = (dir, vai, nao, atual) => `<fieldset><legend>${dir === "ida" ? "Ida" : "Volta"}</legend>${escolhas(dir, [...per.map(t => [t, per.length === 1 ? `${vai} ${quandoT(t)}` : t, "vai"]), ["", nao, "nao"]], atual)}</fieldset>`;
  abrir(`<h2 id="folha-titulo">Programar viagem</h2><form data-f="programar" class="prog">
  <fieldset><legend>Dias</legend>${escolhas("dias", mostra.map(x => [x, `<small>${x === est.hoje ? "hoje" : S[dt(x).getUTCDay()].slice(0, 3)}</small>${curta(x)}`, "", longa(x)]), dias, "checkbox")}</fieldset>
  ${linha("ida", "Vou", "Não vou", [0, 1].includes(op) ? turno(d.ida || e.per_ida) : "")}
  ${linha("volta", "Volto", "Não volto", [0, 2].includes(op) ? turno(d.volta || e.per_volta) : "")}
  <fieldset class="fio"><legend>Repetir</legend>${escolhas("repetir", [["nao", ""], ["semana", ""], ["todos", "Todos os dias"]], "nao")}</fieldset>
  <div id="cx-ate" hidden><p class="ate-linha"><span>Até ${br(max)}${max === e.valido_ate ? ", fim do seu cadastro" : ""}</span><button type="button" data-a="mudarate">Mudar</button></p><label hidden>Repetir até<input type="date" name="ate" value="${max}" max="${max}"></label></div>
  ${err}<button class="pri">Salvar programação</button></form>
  ${btn("desfazer", "")}${btn("fechar", "Cancelar")}`);
  ajustarFolha();
}
const diasMarcados = f => [...f.querySelectorAll("[name=dias]:checked")].map(x => x.value).sort();
function ajustarFolha() {
  const f = folha.querySelector('[data-f="programar"]');
  if (!f) return;
  const dias = dados.dias = diasMarcados(f), varios = dias.length > 1, texto = (v, t) => { f.querySelector(`[name=repetir][value=${v}]+span`).textContent = t; };
  texto("nao", varios ? "Só nestes dias" : "Só neste dia");
  texto("semana", dias.length === 1 ? "Toda " + S[dt(dias[0]).getUTCDay()] : "Toda semana");
  $("#cx-ate").hidden = f.repetir.value === "nao";
  f.ate.min = dias.at(-1) || est.hoje;
  const des = folha.querySelector("[data-a=desfazer]"), l = diasDaTela();
  des.hidden = !dias.length || !dias.some(x => l.find(y => y.dia === x)?.origem === "dia");
  des.textContent = "Desfazer a alteração " + (varios ? "destes dias" : "deste dia");
}

const NAV = { aluno: [["inicio", "Início"], ["agenda", "Agenda"], ["onibus", "Ônibus"], ["avisos", "Avisos"], ["conta", "Conta"]], motorista: [["embarque", "Embarque"], ["rastreio", "Rastreamento"], ["conta", "Conta"]],
  admin: [["movimentacao", "Viagens"], ["pessoas", "Pessoas"], ["bloqueios", "Bloqueios"], ["comunicar", "Avisar"], ["ajustes", "Ajustes"]] };
NAV.administrador = [...NAV.admin.slice(0, -1), ["conta", "Conta"]]; // os Ajustes são do Master
const selo = () => est.naoLidas ? `<b class="selo" aria-label="${pl(est.naoLidas, "aviso novo", "avisos novos")}">${est.naoLidas > 9 ? "9+" : est.naoLidas}</b>` : "";
// A barra continua na página ao trocar de tela, e a marca azul desliza até o ícone escolhido.
function marcarNav(t) {
  const nav = $("nav"), b = nav?.querySelector(`[data-v="${t}"]`), antes = nav?.querySelector("[aria-current]");
  if (!nav || b && b === antes) return;
  const i = nav.querySelector(".desliza") || Object.assign(document.createElement("i"), { className: "desliza" }), de = i.isConnected && i.getBoundingClientRect();
  const pecas = [...nav.querySelectorAll("button>svg,button>.selo,button>.vivo")].map(x => [x, x.getBoundingClientRect().left]);
  antes?.removeAttribute("aria-current");
  if (!b) return i.remove();
  b.setAttribute("aria-current", "page");
  nav.getAnimations({ subtree: true }).forEach(a => a instanceof CSSTransition || a.cancel());
  b.prepend(i);
  if (!de || matchMedia("(prefers-reduced-motion:reduce)").matches) return;
  const p = i.getBoundingClientRect();
  const modo = { duration: 360, easing: "cubic-bezier(.32,.72,0,1)" };
  i.animate([{ transformOrigin: "0 0", transform: `translate(${de.left - p.left}px,${de.top - p.top}px) scaleX(${de.width / p.width})` }, { transformOrigin: "0 0", transform: "none" }], modo);
  if (getComputedStyle(nav).flexDirection !== "row") return;
  let passo = 0;
  for (const [x, antesX] of pecas) { const d = antesX - x.getBoundingClientRect().left; if (x.parentNode === b && x.matches("svg")) passo = d; if (Math.abs(d) > .5) x.animate([{ transform: `translateX(${d}px)` }, { transform: "none" }], modo); }
  const nome = b.querySelector("span"); // o nome anda junto com o ícone dele
  nome.animate([{ transform: `translateX(${passo}px)` }, { transform: "none" }], modo);
  nome.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 100, easing: "ease-out", fill: "backwards" });
}
let vez = 0, inicioNaTela = ""; // desenho atual do Início: tocar nele de novo só volta ao topo se nada mudou
// O botão Voltar do celular percorre as telas visitadas em vez de fechar o sistema.
let onde = { t: "", n: 0 }, trocaEntrada = true, retomando = false;
history.scrollRestoration = "manual";
const anotar = (modo, s) => { onde = s; try { history[modo](s, ""); } catch { /* página isolada: segue sem histórico */ } };
function registrar(t) {
  if (trocaEntrada) { trocaEntrada = false; anotar("replaceState", { t, n: history.state?.n ?? onde.n }); }
  else if (t !== onde.t) anotar("pushState", { t, n: onde.n + 1 });
}
addEventListener("popstate", async e => {
  if (retomando) { retomando = false; return; }
  const s = e.state;
  if (!s?.t) return;
  // Com uma folha aberta, Voltar só fecha a folha.
  if (folha.open) { tentarFechar(); if (onde.n !== s.n) { retomando = true; history.go(onde.n - s.n); return; } }
  onde = s;
  if (!est.eu || est.eu.trocar || est.termo?.pendente || tela === "escolher") return;
  const telas = [...NAV[menuDe(est.eu)].map(x => x[0]), ...(est.eu.papel === "admin" ? ["conta", "onibus"] : [])];
  if (!telas.includes(s.t)) onde = { ...s, t: telas[0] };
  sel.clear();
  await desenhar(onde.t, true);
  if (tx.fase === "ativo" && !onde.n) abrir(`<h2 id="folha-titulo">O rastreamento está ligado</h2><p>Se tocar em Voltar de novo, o sistema fecha e os alunos deixam de ver o ônibus.</p>${err}${btn("fechar", "Continuar aqui", "", "pri")}${btn("rastfim", "Encerrar rastreamento")}`);
});
async function desenhar(t = tela, foco = false) {
  const n = ++vez;
  let h;
  if ($(`nav [data-v="${t}"]`)) marcarNav(t); // desliza na hora do toque, sem esperar a resposta
  try { h = await TELAS[t](); }
  catch (e) { if (n !== vez) return; h = topo("Falha ao abrir", "") + `<main><p>${esc(e.message)}</p>${btn("ir", "Tentar de novo", `data-v="${t}"`, "pri")}</main>`; }
  if (n !== vez) return;
  if (t === "inicio" && tela === t && h === inicioNaTela && $(".rota")) { if (foco) scrollTo({ top: 0, behavior: calmo() ? "auto" : "smooth" }); pintarTrilha(); return; }
  inicioNaTela = t === "inicio" ? h : "";
  mapa?.fechar(); mapa = null;
  if (tela !== t) dados.busPedida = "";
  if (tela !== t) { if (aoLado()) fechar(); v.varios = false; marcados.clear(); }
  tela = t;
  registrar(t);
  const nav = est.eu && !est.eu.trocar && !est.termo?.pendente && t !== "escolher" ? NAV[menuDe(est.eu)] : null;
  app.className = t !== "escolher" && est.eu && est.eu.papel !== "aluno" ? "largo" : "";
  h += t === "entrar" ? "" : LOGO;
  const barra = $("nav");
  if (nav && barra?.dataset.papel === menuDe(est.eu)) {
    for (const x of [...app.children]) if (x !== barra) x.remove();
    barra.insertAdjacentHTML("beforebegin", h);
    const b = barra.querySelector('[data-v="avisos"]');
    if (b && (b.querySelector(".selo")?.outerHTML || "") !== selo()) { b.querySelector(".selo")?.remove(); b.insertAdjacentHTML("beforeend", selo()); }
  } else app.innerHTML = h + (nav ? `<nav aria-label="Principal" data-papel="${menuDe(est.eu)}"><div class="marca">${MARCA_H}</div>${nav.map(x => `<button data-a="ir" data-v="${x[0]}">${svg(`<g class="vazio-i">${ICO[x[0]]}</g><g class="cheio">${CHEIO[x[0]]}</g>`)}<span>${x[1]}</span>${x[0] === "avisos" ? selo() : ""}</button>`).join("")}</nav>` : "");
  marcarNav(t);
  pintarVivo();
  pintar();
  if (nav) $("header").insertAdjacentHTML("beforeend", `<div class="topo-acs">${btnTema()}${btn("sair", "Sair", "", "sair")}</div>`);
  pintarRastreio();
  if (t === "inicio" && !dados.trilhaNova) pintarTrilha(); // acabou de ser buscada: não consulta duas vezes
  if (t === "onibus" && $("#mapa")) ligarMapa();
  if (foco) { scrollTo(0, 0); const x = $("h1"); x.tabIndex = -1; x.focus({ preventScroll: true }); }
}
const ALVO = /^#(avisos|onibus)(?:-(\d+))?$/;
async function iniciar(entrou) {
  try { est = await api("GET", "/api/estado"); }
  catch (e) { app.innerHTML = topo("TRILHUS", "Gestão e mobilidade escolar") + `<main><p>${esc(e.message)}</p>${btn("recarregar", "Tentar de novo", "", "pri")}</main>`; return; }
  dados = {}; sel.clear(); trocaEntrada = true;
  v.dia = est.hoje; v.mes = est.hoje.slice(0, 7); v.rde = v.mes + "-01"; v.rate = est.hoje;
  const e = est.eu, [, alvo, dono] = ALVO.exec(location.hash) || [];
  // A notificação pode ser de outro cadastro da mesma pessoa.
  if (e && !e.trocar && +dono && +dono !== e.id && tx.fase !== "ativo" && est.perfis?.some(x => x.id === +dono)) { await api("POST", "/api/perfil", { id: +dono }); return iniciar(); }
  await desenhar(!e ? (est.configurar ? "configurar" : "entrar") : e.trocar ? "trocar" : est.termo?.pendente ? "termo" : entrou === true && est.perfis?.length > 1 && !dono ? "escolher" : alvo && e.papel === "aluno" ? alvo : e.papel === "motorista" && (nesteAparelho() || tx.fase === "ativo") ? "rastreio" : NAV[menuDe(e)][0][0], true);
  if (alvo && tela === alvo) history.replaceState(history.state, "", location.pathname); // o próximo acesso volta a abrir no Início
}
addEventListener("hashchange", () => { if (ALVO.test(location.hash)) iniciar(); }); // toque na notificação com o sistema já aberto
const depois = async m => { fechar(); sel.clear(); await desenhar(); avisar(m); };

async function desligarPush() {
  const s = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
  if (s) { await api("POST", "/api/push/remover", { endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe(); }
  grava("avisos-de", null);
}
async function push() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !isSecureContext)
    throw new Error("Este navegador não recebe notificações. No iPhone, adicione o sistema à Tela de Início e abra por lá.");
  if (await Notification.requestPermission() !== "granted") throw new Error("Permissão não concedida. Libere as notificações nas configurações do navegador.");
  const { chave } = await api("GET", "/api/push"), reg = await navigator.serviceWorker.ready;
  const bin = Uint8Array.from(atob(chave.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bin });
  await api("POST", "/api/push", { endpoint: s.endpoint });
  grava("avisos-de", est.eu.id);
  await desenhar(); avisar("Notificações ativadas neste aparelho.");
}

const ACOES = {
  fecharx: () => tentarFechar(),
  continuar: () => { folha.querySelector(".descarte").remove(); folha.querySelector(".f-pe").hidden = false; focar(); },
  validade: d => { const x = dt(est.hoje), dia = x.getUTCDate(); x.setUTCMonth(x.getUTCMonth() + +d.m); if (x.getUTCDate() !== dia) x.setUTCDate(0); folha.querySelector("[name=valido_ate],[name=ate]").value = +d.m ? x.toISOString().slice(0, 10) : ""; },
  quadro: async d => { v.turno = d.t; v.traj = d.x; await desenhar(); },
  mais: (d, b) => {
    const m = b.nextElementSibling, abrirEste = !m.classList.contains("aberto");
    fecharMenu();
    if (!abrirEste) return;
    m.classList.add("aberto"); b.setAttribute("aria-expanded", "true");
    if (m.getBoundingClientRect().bottom > innerHeight - 90) m.classList.add("acima"); // não fica atrás da barra
    if (!calmo()) moverMenu(m);
  },
  ver: (d, b) => {
    const i = b.previousElementSibling, mostrar = i.type === "password";
    i.type = mostrar ? "text" : "password";
    b.innerHTML = svg(OLHO + (mostrar ? RISCO : ""));
    b.setAttribute("aria-pressed", mostrar); b.title = mostrar ? "Esconder" : "Mostrar";
  },
  instalar: async () => {
    if (!convite) return comoInstalar();
    const c = convite; convite = null; // o navegador só aceita usar cada convite uma vez
    await c.prompt();
  },
  recarregar: () => iniciar(), fechar, imprimir: () => print(), push,
  ir: d => { sel.clear(); return desenhar(d.v, true); },
  pushdepois: () => { grava("avisos-depois", soma(est.hoje, 7)); return desenhar(); },
  pararpush: async () => { await desligarPush(); await desenhar(); avisar("Notificações desativadas neste aparelho."); },
  tema: () => { grava("tema", escuro() ? "light" : "dark"); mudarTema(); },
  rastinicio: async () => {
    const x = $("#rast-viagem").value;
    if (!x) throw new Error("Escolha a volta de hoje.");
    dados.rastEscolha = x;
    const [turno, dir] = x.split(".");
    try { await iniciarRastreio({ turno, dir }); dados.rastEscolha = ""; avisar("Rastreamento iniciado. Os alunos já podem ver o ônibus."); }
    catch (e) { if (e.status === 409) { await desenhar(); } throw e; }
  },
  rastretoma: () => retomarRastreio(dados.rast.minha),
  rastfim: () => confirmar("Encerrar o rastreamento?", "Os alunos deixam de ver o ônibus. A localização é apagada.", "rastfim2", "", "Encerrar rastreamento", true),
  rastfim2: async () => { fechar(); await encerrarRastreio(tx.viagem?.id || dados.rast.minha?.id); if (tela === "rastreio") await desenhar().catch(() => {}); avisar(tx.fim); },
  busver: d => { dados.busPedida = d.v; return desenhar(); },
  buscentro: () => mapa?.centralizar(),
  busatual: () => mapa?.consultar(),
  busfim: () => confirmar("Encerrar o rastreamento?", "O celular do motorista para de enviar a localização desta viagem.", "busfim2", "", "Encerrar rastreamento", true),
  busfim2: async () => { await api("POST", "/api/rastreio/encerrar", { id: dados.bus.viagem.id }); await depois("Rastreamento encerrado."); },
  sair: async d => {
    if (tx.fase === "ativo") throw new Error("Encerre o rastreamento antes de sair.");
    if (pushAtivo() && !d.modo) return abrir(`<h2 id="folha-titulo">Sair deste aparelho?</h2><p>Você recebe notificações aqui. Se continuar recebendo depois de sair, elas dizem só que há um aviso novo, sem mostrar o conteúdo.</p>${err}
      ${btn("sair", "Sair e continuar recebendo", 'data-modo="manter"', "pri")}${btn("sair", "Sair e parar de receber", 'data-modo="parar"', "bot largo-todo")}${btn("fechar", "Cancelar")}`);
    if (d.modo === "parar" || !le("avisos-de")) await desligarPush().catch(() => { /* sair mesmo assim */ });
    fechar();
    await api("POST", "/api/sair"); history.replaceState(history.state, "", location.pathname); await iniciar();
  },
  perfil: async d => { if (tx.fase === "ativo") throw new Error("Encerre o rastreamento antes de trocar de cadastro."); await api("POST", "/api/perfil", { id: +d.id }); await iniciar(); },
  aba: d => { v.aba = d.v; return desenhar(); },
  verdia: d => { v.dia = d.dia; v.aba = "dia"; return desenhar(tela, true); },
  vdia: d => { v.dia = d.dia; return desenhar(); },
  mes: d => { const x = dt(v.mes + "-01"); x.setUTCMonth(x.getUTCMonth() + +d.n); v.mes = x.toISOString().slice(0, 7); sel.clear(); return desenhar(); },
  sel: (d, b) => {
    sel.has(d.dia) ? sel.delete(d.dia) : sel.add(d.dia);
    b.setAttribute("aria-pressed", sel.has(d.dia));
    const p = $("#bprog"); p.hidden = !sel.size; p.textContent = "Programar " + pl(sel.size, "dia", "dias");
  },
  programar: () => programar(sel),
  dia: d => programar([d.dia]),
  // Lembrete: usa o cadastro a que ele pertence e abre a programação daquele dia.
  verbus: async d => {
    if (+d.id !== est.eu.id) { await api("POST", "/api/perfil", { id: +d.id }); await iniciar(); }
    await desenhar("onibus", true);
  },
  responder: async d => {
    if (+d.id !== est.eu.id) { await api("POST", "/api/perfil", { id: +d.id }); await iniciar(); }
    await desenhar("inicio", true);
    if (!dados.ini) return;
    if ([dados.ini.hoje, ...dados.ini.proximos].find(x => x.dia === d.dia)?.editavel) programar([d.dia]);
    else avisar(`Não é mais possível alterar o dia ${curta(d.dia)}.`);
  },
  naovou: d => {
    const p = [dados.ini?.hoje, ...dados.ini?.proximos || []].find(x => x?.dia === d.dia);
    if (p?.estado !== "programado" || p.op === 3) return ACOES.naovou2(d);
    const quando = d.dia === est.hoje ? "hoje" : d.dia === soma(est.hoje, 1) ? "amanhã" : curta(d.dia);
    abrir(`<h2 id="folha-titulo">Retirar o nome da lista de ${quando}?</h2>${err}${btn("naovou2", "Sim, não vou", `data-dia="${d.dia}"`, "pri risco")}${btn("fechar", "Cancelar")}`);
  },
  naovou2: async d => { await api("POST", "/api/programar", { dias: [d.dia], op: 3 }); await salvo([d.dia], 3); },
  outrodia: () => { fechar(); return desenhar("agenda", true); },
  mudarate: (d, b) => { b.parentElement.hidden = true; const c = b.parentElement.nextElementSibling; c.hidden = false; c.querySelector("input").focus(); },
  desfazer: async () => { await api("POST", "/api/desfazer", { dias: dados.dias }); await depois("Alteração desfeita."); },
  pres: async (d, b) => {
    const x = b.getAttribute("aria-pressed") === "true" ? null : d.v === "1";
    await api("POST", "/api/embarque", { dia: dados.dia, dir: d.dir, id: +d.id, embarcou: x });
    b.parentNode.querySelectorAll("button").forEach(o => o.setAttribute("aria-pressed", o === b && x !== null));
    const [et] = escolhida(dados), l = dados.viagens[et][d.dir], p = l.find(p => p.id === +d.id);
    if (p) { p.embarcou = x; $("#marcados").textContent = marcados1(l); $("#papel").innerHTML = paraPapel(dados); }
  },
  incluir: async () => {
    const l = dados.incluir = (await api("GET", "/api/admin/pessoas")).filter(p => p.papel === "aluno" && !p.inativo && !(p.valido_ate && p.valido_ate < dados.dia));
    if (!l.length) throw new Error("Não há alunos com cadastro válido nesta data.");
    abrir(`<h2 id="folha-titulo">Incluir aluno em ${curta(dados.dia)}</h2><form data-f="incluir"><label>Aluno<input type="search" id="inc-busca" placeholder="Digite o nome" autocomplete="off"></label>
    <div class="escolher" role="radiogroup" aria-label="Alunos" tabindex="-1">${l.map(p => `<label class="op"><input type="radio" name="id" value="${p.id}" data-incluir required><span>${esc(p.nome)}<small>${esc(p.instituicao)}, ${juntar(p.periodos).toLowerCase()}</small></span></label>`).join("")}<p hidden>Nenhum aluno com esse nome.</p></div>
    <div class="duas" id="inc-trechos"></div><small>Vale mesmo depois do prazo, só para este dia. O aluno recebe um aviso.</small>${err}<button class="pri">Incluir</button></form>${btn("fechar", "Cancelar")}`);
  },
  atraso: () => abrir(`<h2 id="folha-titulo">Avisar atraso de hoje</h2><form data-f="atraso">${campoSel("viagem", "Viagem", comGente(dados.viagens), escolhida(dados).join("."))}
    <fieldset><legend>Quanto tempo?</legend>${fichas("min", [["10", "10 min"], ["15", "15 min"], ["20", "20 min"], ["30", "30 min"], ["45", "45 min"], ["60", "1 hora"], ["0", "Sem previsão"]], "15")}</fieldset>
    <label>Motivo (opcional)<input name="motivo" maxlength="120" placeholder="Ex.: pneu furado" autocomplete="off"></label><small>Só quem está na lista desta viagem recebe o aviso.</small>${err}<button class="pri">Enviar aviso</button></form>${btn("fechar", "Cancelar")}`),
  modelo: (d, b) => { const t = $("[name=termo]"); t.value = dados.modelo; b.remove(); t.focus(); avisar("Modelo inserido. Revise o texto e salve os ajustes."); },
  renovar: d => {
    const p = dados.pessoas.find(p => p.id === +d.id), s = p.valido_ate >= est.hoje ? p.valido_ate : "";
    abrir(`<h2 id="folha-titulo">Validade do cadastro</h2>${quemE(p)}<p class="explica">${p.valido_ate ? `${p.valido_ate < est.hoje ? "Venceu em" : "Vale até"} ${br(p.valido_ate)}.` : "Este cadastro não tem data para vencer."} Renove só com a pessoa presente e a matrícula conferida.</p>
    <form data-f="renovar" data-id="${p.id}"><label>Nova validade<input type="date" name="ate" min="${est.hoje}" value="${s}"></label>${PRAZOS}<small>Os botões contam a partir de hoje.</small>${err}<button class="pri">Salvar validade</button></form>${btn("fechar", "Cancelar")}`);
  },
  nova: () => formPessoa(),
  ordenar: d => { v.desc = v.ord === d.c && !v.desc; v.ord = d.c; mostrarLista(); $(`[data-a=ordenar][data-c=${d.c}]`).focus({ preventScroll: true }); },
  varios: () => { if (aoLado()) fechar(); v.varios = !v.varios; marcados.clear(); mostrarLista(); $(v.varios ? "[data-a=todos]" : "[data-a=varios]")?.focus({ preventScroll: true }); },
  todos: () => {
    const l = filtradas().filter(p => !fixo(p)), tirar = l.every(p => marcados.has(p.id));
    for (const p of l) tirar ? marcados.delete(p.id) : marcados.add(p.id);
    mostrarLista(); $("[data-a=todos]")?.focus({ preventScroll: true });
  },
  avisarvarios: () => {
    const l = recebem(), fora = marcados.size - l.length;
    abrir(`<h2 id="folha-titulo">Avisar ${pl(l.length, "pessoa", "pessoas")}</h2>${fora ? `<p class="nota">${pl(fora, "selecionada não recebe", "selecionadas não recebem")} avisos: motorista, administração ou cadastro desativado.</p>` : ""}<details class="nova"><summary>Ver quem vai receber</summary>${nomes(l)}</details>
    <form data-f="avisovarios"><label>Título<input name="titulo" maxlength="100" required></label><label>Mensagem<textarea name="texto" rows="5" maxlength="2000" required></textarea></label>${err}<button class="pri">Enviar aviso</button></form>${btn("fechar", "Cancelar")}`);
  },
  desativarvarios: () => {
    const l = ativos();
    abrir(`<h2 id="folha-titulo">Desativar ${pl(l.length, "pessoa", "pessoas")}?</h2>${nomes(l)}<p>Elas perdem o acesso e as viagens futuras são canceladas. O histórico continua nos relatórios.</p>${err}${btn("desativarvarios2", "Desativar " + pl(l.length, "pessoa", "pessoas"), "", "pri risco")}${btn("fechar", "Cancelar")}`);
  },
  desativarvarios2: async () => { const r = await api("POST", "/api/admin/pessoas/desativar", { ids: ativos().map(p => p.id) }); await fimLote(pl(r.desativados, "pessoa desativada", "pessoas desativadas") + "."); },
  pessoa: d => formPessoa(dados.pessoas.find(p => p.id === +d.id)),
  inst: async () => {
    const i = $("#nova-inst"), r = await api("POST", "/api/admin/instituicoes", { nome: i.value }), s = folha.querySelector("[name=instituicao]");
    if (![...s.options].some(o => o.value === r.nome)) { s.add(new Option(r.nome)); dados.inst.push(r.nome); }
    s.value = r.nome; i.value = ""; i.closest("details").open = false; s.focus();
  },
  novopin: d => { const p = dados.pessoas.find(p => p.id === +d.id); confirmar(rotuloPin(p) + "?", p.papel === "admin" ? "A pessoa precisará entrar de novo com a senha que será mostrada." : est.pinCpf ? "A pessoa precisará entrar de novo com os seis primeiros números do CPF e criar outro PIN." : "O PIN atual deixa de valer. A pessoa entra com o PIN que será mostrado e cria outro.", "novopin2", `data-id="${p.id}"`, p.papel === "admin" ? "Gerar senha" : est.pinCpf ? "Voltar ao padrão" : "Gerar PIN", false, quemE(p)); },
  novopin2: async d => { const p = dados.pessoas.find(p => p.id === +d.id), r = await api("POST", `/api/admin/pessoas/${p.id}/pin`); await desenhar(); mostrarPin(p.nome, r, p.papel); },
  ativo: async d => {
    const p = dados.pessoas.find(p => p.id === +d.id);
    if (d.on) { await api("POST", `/api/admin/pessoas/${p.id}/ativo`, { ativo: true }); return depois(p.nome + " foi reativado."); }
    confirmar("Desativar este cadastro?", "A pessoa perde o acesso e as viagens futuras são canceladas. O histórico continua nos relatórios.", "desativar2", `data-id="${p.id}"`, "Desativar", true, quemE(p));
  },
  desativar2: async d => { await api("POST", `/api/admin/pessoas/${d.id}/ativo`, { ativo: false }); await depois("Acesso desativado."); },
  excluir: d => { const p = dados.pessoas.find(p => p.id === +d.id); confirmar("Excluir este cadastro?", "O cadastro, a programação e as presenças serão apagados, inclusive dos relatórios. Não é possível desfazer. Para manter o histórico, use Desativar.", "excluir2", `data-id="${p.id}"`, "Excluir para sempre", true, quemE(p)); },
  excluir2: async d => { await api("DELETE", "/api/admin/pessoas/" + d.id); await depois("Pessoa excluída."); },
  editarbloq: d => {
    const b = dados.bloqueios.find(b => b.id === +d.id), h = est.hoje, comecou = b.de < h;
    abrir(`<h2 id="folha-titulo">Editar bloqueio</h2><form data-f="editarbloq" data-id="${b.id}"><div class="duas"><label>Data inicial<input name="de" type="date" value="${b.de}" ${comecou ? "readonly" : `min="${h}"`} required></label><label>Data final<input name="ate" type="date" value="${b.ate}" min="${h}" required></label></div>
    ${comecou ? "<small>Este bloqueio já começou, por isso a data inicial não muda.</small><br>" : ""}<label>Motivo<input name="motivo" maxlength="120" value="${esc(b.motivo)}" required></label>
    <small>Os alunos só são avisados se as datas mudarem.</small>${err}<button class="pri">Salvar bloqueio</button></form>${btn("fechar", "Cancelar")}`);
  },
  feriado: d => {
    const o = dados.feriados.find(o => o.chave === d.c), h = est.hoje, comecou = o.de < h;
    abrir(`<h2 id="folha-titulo">Alterar ${esc(o.nome)}</h2><form data-f="feriado" data-c="${o.chave}"><fieldset><legend>Nesta data</legend>${fichas("ativo", [["1", "Sem ônibus"], ["0", "Com ônibus"]], o.ativo ? "1" : "0", "data-ativo")}</fieldset>
    <div id="fer-datas" ${o.ativo ? "" : "hidden"}><label>Nome<input name="nome" maxlength="120" value="${esc(o.nome)}" required></label><div class="duas"><label>Data inicial<input name="de" type="date" value="${o.de}" ${comecou ? "readonly" : `min="${h > o.ano + "-01-01" ? h : o.ano + "-01-01"}" max="${o.ano}-12-31"`} required></label><label>Data final<input name="ate" type="date" value="${o.ate}" min="${h}" required></label></div></div>
    <fieldset><legend>Esta mudança vale para</legend>${fichas("todos", [["0", `Só em ${o.ano}`], ["1", `${o.ano} e os anos seguintes`]], "", "required")}</fieldset>
    ${o.chave === "santa" ? "<small>A data muda a cada ano e o sistema calcula sozinho. Por isso, outra data só pode valer para um ano.</small>" : ""}<small>Os alunos são avisados se algum dia útil mudar.</small>${err}<button class="pri">Salvar alteração</button></form>${btn("fechar", "Cancelar")}`);
  },
  tirarferiado: d => {
    const o = dados.feriados.find(o => o.chave === d.c);
    abrir(`<h2 id="folha-titulo">Remover ${esc(o.nome)}?</h2><p>Haverá ônibus normalmente. Os alunos são avisados se algum dia útil mudar.</p>${err}${btn("tirarferiado2", "Só em " + o.ano, `data-c="${o.chave}"`, "bot largo-todo")}${btn("tirarferiado2", o.ano + " e todos os anos seguintes", `data-c="${o.chave}" data-todos="1"`, "bot largo-todo")}${btn("fechar", "Cancelar")}`);
  },
  tirarferiado2: async d => {
    const o = dados.feriados.find(o => o.chave === d.c), r = await api("PUT", "/api/admin/feriados", { chave: o.chave, ano: o.ano, ativo: false, todos: !!d.todos });
    await depois(`${o.nome}: haverá ônibus ${d.todos ? "a partir de" : "em"} ${o.ano}. ${pl(r.avisados, "pessoa avisada", "pessoas avisadas")}.`);
  },
  ajuste: d => { v.ajuste = d.v; return desenhar(tela, true); },
  copiar: async () => { await api("POST", "/api/admin/copias"); await depois("Cópia feita. Ficam guardadas as duas mais recentes."); },
  baixarcopia: d => abrir(`<h2 id="folha-titulo">Baixar a cópia de ${esc(d.q)}?</h2><p>O arquivo tem CPF e telefone de todas as pessoas. Guarde em lugar seguro e não envie por WhatsApp ou e-mail.</p>
    <form data-f="baixarcopia" data-n="${esc(d.n)}">${campoSenha()}${err}<button class="pri">Baixar cópia</button></form>${btn("fechar", "Cancelar")}`),
  maisregistro: async (d, b) => { const l = await buscaRegistro(d.antes); b.remove(); $("#registro").insertAdjacentHTML("beforeend", linhasRegistro(l) + maisRegistro(l)); },
  desconectar: d => confirmar(`Desconectar ${d.nome}?`, "A pessoa sai de todos os aparelhos e precisa entrar de novo. O PIN ou a senha não mudam.", "desconectar2", `data-id="${d.id}"`, "Desconectar", true),
  desconectar2: async d => { await api("POST", "/api/admin/acessos/encerrar", { id: +d.id }); await depois("Pessoa desconectada."); },
  todosfora: () => confirmar("Desconectar todos?", "Todos precisam entrar de novo, menos você neste aparelho. Motoristas transmitindo uma viagem continuam conectados. Os PINs e as senhas não mudam: se desconfia de um deles, gere outro em Pessoas.", "todosfora2", "", "Desconectar todos", true),
  todosfora2: async () => { const r = await api("POST", "/api/admin/desconectar"); await depois(pl(r.pessoas, "pessoa desconectada", "pessoas desconectadas") + "."); },
  passar: () => abrir(`<h2 id="folha-titulo">Passar o Master</h2><p>A pessoa escolhida passa a controlar os Ajustes e os administradores. Você continua como Administrador, e só ela poderá devolver o comando.</p>
    <form data-f="passar">${campoSel("id", "Novo Master", [["", "Escolha a pessoa"], ...dados.outros.map(p => [String(p.id), p.nome])], "", "required")}${campoSenha()}${err}<button class="pri risco">Passar o Master</button></form>${btn("fechar", "Cancelar")}`),
  restaurar: d => abrir(`<h2 id="folha-titulo">Restaurar a cópia de ${esc(d.q)}?</h2><p>Os dados voltam a ser como eram nesse momento. O que foi feito depois se perde:</p><ul class="perdas"><li>cadastros e programações</li><li>presenças marcadas</li><li>bloqueios e ajustes</li></ul><p class="explica">Pessoas excluídas depois da cópia voltam a aparecer, e todos entram de novo com o PIN ou a senha daquele momento. Antes de restaurar, o sistema guarda uma cópia do estado atual, para você poder voltar atrás.</p>
    <form data-f="restaurar" data-n="${esc(d.n)}"><label>Sua senha atual<input name="senha" type="password" autocomplete="current-password" maxlength="200" required></label>${err}<button class="pri risco">Restaurar esta cópia</button></form>${btn("fechar", "Cancelar")}`),
  desbloquear: d => { const b = dados.bloqueios.find(b => b.id === +d.id); confirmar("Remover este bloqueio?", `${b.motivo}, ${periodo(b)}. O ônibus volta a rodar nesses dias, o que já estava programado volta a valer e os alunos são avisados.`, "desbloquear2", `data-id="${b.id}"`, "Remover bloqueio", true); },
  desbloquear2: async d => { const r = await api("DELETE", "/api/admin/bloqueios/" + d.id); await depois(`Bloqueio removido. ${pl(r.avisados, "pessoa avisada", "pessoas avisadas")}.`); },
};
const FORMS = {
  entrar: async f => { f.senha.type = "password"; f.querySelector("[data-a=ver]").innerHTML = svg(OLHO); await api("POST", "/api/entrar", { cpf: f.cpf.value, senha: f.senha.value }).catch(async e => { await recusado(f, e); throw e; }); await iniciar(true); },
  configurar: async f => { await api("POST", "/api/configurar", { codigo: f.codigo.value, nome: f.nome.value, cpf: f.cpf.value, senha: f.senha.value }); await iniciar(); },
  pin: async f => {
    if (f.novo.value !== f.novo2.value) throw new Error("Digite o mesmo valor nos dois campos.");
    await api("POST", "/api/trocar-pin", { atual: f.atual?.value, novo: f.novo.value, ciente: f.ciente?.checked });
    const primeiro = est.eu.trocar;
    await iniciar(primeiro); avisar("Acesso atualizado.");
  },
  termo: async f => { await api("POST", "/api/termo", { aceito: f.aceito.checked, versao: est.termo.versao }); await iniciar(true); avisar("Termo aceito."); },
  incluir: async f => {
    await api("POST", "/api/admin/incluir", { id: +f.elements.id.value, dia: dados.dia, ida: f.ida?.value, volta: f.volta?.value });
    await depois("Viagem salva. O aluno foi avisado.");
  },
  atraso: async f => {
    const [turno, dir] = f.viagem.value.split("."), r = await api("POST", "/api/atraso", { turno, dir, min: +f.min.value, motivo: f.motivo.value.trim() });
    fechar(); avisar(`Atraso avisado para ${pl(r.avisados, "pessoa", "pessoas")}.`);
  },
  renovar: async f => { await api("POST", `/api/admin/pessoas/${f.dataset.id}/renovar`, { ate: f.ate.value || null }); await depois(f.ate.value ? `Cadastro válido até ${br(f.ate.value)}.` : "Cadastro sem data para vencer."); },
  programar: async f => {
    const dias = diasMarcados(f), ida = f.ida.value, volta = f.volta.value, op = ida && volta ? 0 : ida ? 1 : volta ? 2 : 3, repetir = f.repetir.value, ate = f.ate.value;
    if (!dias.length) throw new Error("Escolha pelo menos um dia.");
    await api("POST", "/api/programar", { dias, op, ida, volta, repetir, ate });
    await salvo(dias, op, ida, volta, repetir === "nao" ? "" : ate);
  },
  pessoa: async f => {
    const d = Object.fromEntries(new FormData(f));
    d.periodos = [...f.querySelectorAll("[name=periodos]:checked")].map(x => x.value);
    if (f.dataset.id) {
      const p = dados.pessoas.find(p => p.id === +f.dataset.id);
      if (p.papel === "aluno" && pode("renovar") && (d.valido_ate || null) !== p.valido_ate) { await api("POST", `/api/admin/pessoas/${p.id}/renovar`, { ate: d.valido_ate || null }); p.valido_ate = d.valido_ate || null; }
      await api("PUT", "/api/admin/pessoas/" + f.dataset.id, d); return depois("Cadastro salvo."); }
    const r = await api("POST", "/api/admin/pessoas", d);
    if (!r.pin && !r.padrao) return depois(`${d.nome} tem mais um cadastro e entra com o mesmo PIN ou senha que já usa.`);
    await desenhar(); mostrarPin(d.nome, r, d.papel);
  },
  bloqueio: async f => { const r = await api("POST", "/api/admin/bloqueios", { de: f.de.value, ate: f.ate.value, motivo: f.motivo.value, anual: f.anual.value === "1" }); await depois(`${f.anual.value === "1" ? "Data bloqueada todos os anos" : "Período bloqueado"}. ${pl(r.avisados, "pessoa avisada", "pessoas avisadas")}.`); },
  feriado: async f => {
    const o = dados.feriados.find(o => o.chave === f.dataset.c), todos = f.todos.value === "1";
    const r = await api("PUT", "/api/admin/feriados", { chave: o.chave, ano: o.ano, todos, ativo: f.ativo.value === "1", nome: f.nome.value, de: f.de.value, ate: f.ate.value });
    await depois(`Salvo ${todos ? "para todos os anos" : "só para " + o.ano}. ${r.avisados ? pl(r.avisados, "pessoa avisada", "pessoas avisadas") + "." : ""}`);
  },
  restaurar: async f => { await api("POST", "/api/admin/copias/restaurar", { nome: f.dataset.n, senha: f.senha.value }); fechar(); await iniciar(); avisar("Cópia restaurada. Entre de novo."); },
  editarbloq: async f => {
    const r = await api("PUT", "/api/admin/bloqueios/" + f.dataset.id, { de: f.de.value, ate: f.ate.value, motivo: f.motivo.value });
    await depois(`Bloqueio alterado. ${r.avisados ? pl(r.avisados, "pessoa avisada", "pessoas avisadas") + "." : ""}`);
  },
  avisovarios: async f => { const r = await api("POST", "/api/admin/comunicados", { ids: recebem().map(p => p.id), titulo: f.titulo.value, texto: f.texto.value }); await fimLote(`Aviso enviado para ${pl(r.enviados, "pessoa", "pessoas")}.`); },
  comunicado: async f => { const r = await api("POST", "/api/admin/comunicados", { dest: f.dest.value, titulo: f.titulo.value, texto: f.texto.value }); await depois(`Comunicado publicado para ${pl(r.enviados, "pessoa", "pessoas")}.`); },
  // Cada parte dos Ajustes envia só os campos que tem; o resto continua como está.
  config: async f => {
    const c = {}, tem = f.elements;
    if (tem.termo) {
      c.termo = f.termo.value; c.prazos = {}; c.pausa = { ativa: f.pausa.checked, recado: f.recado.value };
      c.toleranciaRastreio = +f.tolerancia.value;
      for (const t of T) { c.prazos[t] = {}; for (const d of ["ida", "volta"]) {
        const g = n => tem[`${n}.${t}.${d}`].value;
        c.prazos[t][d] = { hora: g("hora"), vespera: g("vesp") === "1" };
      } }
    }
    if (tem.pinInicial) {
      c.pinInicial = tem.pinInicial.value; c.acesso = {}; c.permissoes = Object.fromEntries(PODERES.map(([x]) => [x, tem["pode." + x].checked]));
      for (const p in LIMITE_ACESSO) c.acesso[p] = +tem["tempo." + p].value * (tem["unid." + p].value === "d" ? 24 : 1);
    }
    if (tem.retencao) c.retencaoMeses = +f.retencao.value;
    await api("PUT", "/api/admin/config", c);
    if (c.retencaoMeses) est.privacidade.retencaoMeses = c.retencaoMeses;
    if (c.pausa) est.pausa = c.pausa.ativa ? c.pausa.recado : null;
    if (c.pinInicial) est.pinCpf = c.pinInicial === "cpf";
    await depois("Ajustes salvos.");
  },
  registro: async f => { const l = await buscaRegistro(); $("#registro").innerHTML = linhasRegistro(l) + maisRegistro(l) || "Nada encontrado. Mude o nome ou as datas."; },
  baixarcopia: async f => {
    const r = await api("POST", "/api/admin/copias/baixar", { nome: f.dataset.n, senha: f.senha.value }), l = document.createElement("a");
    l.href = URL.createObjectURL(new Blob([r.base64 ? Uint8Array.from(atob(r.base64), x => x.charCodeAt(0)) : r.texto]));
    l.download = r.nome; l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 60000);
    fechar(); avisar("Cópia baixada. Guarde o arquivo em lugar seguro.");
  },
  passar: async f => { await api("POST", "/api/admin/master", { id: +f.elements.id.value, senha: f.senha.value }); fechar(); v.ajuste = "regras"; await iniciar(); avisar("Pronto. Agora você é Administrador."); },
};
// Entrada: o CPF é conferido assim que fica completo; o PIN, só depois de tocar em Entrar.
const soNumeros = t => t.replace(/\D/g, ""), consultas = new Map();
function cpfCerto(n) {
  const dig = k => { let s = 0; for (let i = 0; i < k; i++) s += +n[i] * (k + 1 - i); return s * 10 % 11 % 10; };
  return n.length === 11 && !/^(\d)\1+$/.test(n) && dig(9) === +n[9] && dig(10) === +n[10];
}
// true: tem cadastro; false: não tem; null: sem resposta (internet ou limite de consultas).
function consultarCpf(n) {
  if (!cpfCerto(n)) return Promise.resolve(false);
  if (!consultas.has(n)) consultas.set(n, api("POST", "/api/cpf", { cpf: n }).then(r => typeof r.cadastrado === "boolean" ? r.cadastrado : null, () => null).then(r => { if (!r) consultas.delete(n); return r; }));
  return consultas.get(n);
}
const erroCpf = n => cpfCerto(n) ? "CPF não cadastrado. Confira os números ou procure a Sec. de Educação." : "CPF inválido. Confira os números.";
function tremer(f, campos, msg) {
  for (const c of [f.cpf, f.senha]) c.removeAttribute("aria-invalid");
  for (const c of campos) {
    const x = c.closest(".olho") || c;
    c.setAttribute("aria-invalid", "true");
    x.classList.remove("treme"); void x.offsetWidth; x.classList.add("treme"); // recomeça a cada vez
  }
  f.querySelector(".erro").textContent = msg;
}
async function conferirCpf(f) {
  const n = soNumeros(f.cpf.value);
  if (n.length < 11) return;
  if (await consultarCpf(n) === false && f.isConnected && soNumeros(f.cpf.value) === n) tremer(f, [f.cpf], erroCpf(n));
}
async function recusado(f, e) {
  if (!/^CPF ou PIN incorreto/.test(e.message)) return;
  const n = soNumeros(f.cpf.value), tem = await consultarCpf(n);
  if (tem !== null) e.message = tem ? "PIN incorreto. Confira e tente de novo." : erroCpf(n);
  tremer(f, tem === null ? [f.cpf, f.senha] : [tem ? f.senha : f.cpf], e.message);
}
// Leva até o campo com problema e marca em vermelho.
function apontar(f, msg) {
  const [n] = [["cpf", /CPF/], ["nome", /nome/i], ["tel", /telefone/i], ["periodos", /per[ií]odo/i], ["valido_ate", /validade/i]].find(([n, r]) => r.test(msg) && f.elements[n]) || [];
  if (!n) return;
  const c = f.elements[n] instanceof RadioNodeList ? f.elements[n][0] : f.elements[n];
  c.setAttribute("aria-invalid", "true"); c.focus({ preventScroll: true }); c.scrollIntoView({ block: "center" });
}
// Em caso de erro nada é redesenhado: o que a pessoa digitou continua na tela.
async function executar(fn, el, alvo) {
  if (el.dataset.ocupado && (el.dataset.a !== "ir" || el.hasAttribute("aria-current"))) return; // voltar a uma tela ainda carregando vale: fica o último toque
  el.dataset.ocupado = 1;
  if (alvo) alvo.textContent = "";
  try { await fn(); } catch (e) { if (alvo?.isConnected) alvo.textContent = e.message; else avisar(e.message); if (el.dataset.f === "pessoa") apontar(el, e.message); }
  delete el.dataset.ocupado;
  // Com o GPS ligado, sempre há uma etapa antes de o Voltar fechar o sistema.
  if (tx.fase === "ativo" && !onde.n) anotar("pushState", { t: tela, n: 1 });
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-a]"), s = e.target.closest(".viagem>summary");
  // Com o cadastro ao lado: tocar em outra pessoa troca, tocar em um espaço vazio fecha, e nada digitado se perde.
  if (aoLado() && !folha.contains(e.target)) {
    if (mexido()) { if (b && b.dataset.a !== "tema") { e.preventDefault(); return tentarFechar(); } }
    else if (!b && !e.target.closest("a,button,input,select,label,summary")) fechar();
  }
  if (s && !calmo()) { if (s.parentElement.open) { e.preventDefault(); dobrar(s.parentElement); } else requestAnimationFrame(() => desdobrar(s.parentElement)); }
  if (b?.dataset.a !== "mais") fecharMenu();
  if (b && !folha.contains(b)) lembrarOrigem(b);
  if (b) { $("#msg").hidden = true; executar(() => ACOES[b.dataset.a](b.dataset, b), b, folha.contains(b) ? folha.querySelector(".erro") : null); }
});
document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if ($(".menu.aberto")) fecharMenu(true); else tentarFechar(); });
document.addEventListener("submit", e => { e.preventDefault(); const f = e.target; executar(() => FORMS[f.dataset.f](f), f, (folha.contains(f) ? folha : f).querySelector(".erro")); });
const cpf = t => t.replace(/\D/g, "").slice(0, 11).replace(/(\d{3})(?=\d)/, "$1.").replace(/(\d{3}\.\d{3})(?=\d)/, "$1.").replace(/(\.\d{3}\.\d{3})(?=\d)/, "$1-");
const tel = t => t.replace(/\D/g, "").slice(0, 11).replace(/^(\d{2})(?=\d)/, "($1) ").replace(/(\d)(?=\d{4}$)/, "$1-");
document.addEventListener("input", e => {
  const t = e.target;
  const entrada = t.form?.dataset.f === "entrar" && t.form;
  if (entrada && (t.name === "cpf" || t.hasAttribute("aria-invalid"))) { for (const x of entrada.querySelectorAll("[aria-invalid]")) x.removeAttribute("aria-invalid"); entrada.querySelector(".erro").textContent = ""; }
  t.removeAttribute("aria-invalid");
  if ("cpf" in t.dataset) {
    // O cursor fica onde a pessoa está mexendo, para trocar só o número errado.
    const antes = soNumeros(t.value.slice(0, t.selectionStart)).length, novo = cpf(t.value);
    if (novo !== t.value) {
      t.value = novo;
      let i = 0; for (let k = 0; k < antes && i < novo.length; i++) if (/\d/.test(novo[i])) k++;
      if (document.activeElement === t) t.setSelectionRange(i, i);
    }
    if (entrada) conferirCpf(entrada);
  }
  if ("tel" in t.dataset) t.value = tel(t.value);
  if ("num" in t.dataset) t.value = t.value.replace(/\D/g, "");
  if (t.id === "inc-busca") {
    const limpo = x => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), l = [...folha.querySelectorAll(".escolher .op")];
    for (const x of l) x.hidden = !limpo(x.querySelector("span").firstChild.data).includes(limpo(t.value.trim()));
    folha.querySelector(".escolher>p").hidden = l.some(x => !x.hidden);
  }
  if (t.id === "busca") { v.busca = t.value; mostrarLista(); }
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.type === "date" && t.value && t.value < "2020") return; // ano ainda sendo digitado
  if (t.name === "aparencia") { grava("tema", t.value); mudarTema(); }
  if (t.id === "nomes") { v.nomes = t.checked; desenhar(); }
  if (t.dataset.v && t.value) { v[t.dataset.v] = t.value; desenhar(); }
  if (t.dataset.l || ["inativos", "renovar"].includes(t.id)) { t.id ? v[t.id] = t.checked : v[t.dataset.l] = t.value; mostrarLista(); }
  if (t.dataset.marca) { t.checked ? marcados.add(+t.dataset.marca) : marcados.delete(+t.dataset.marca); pintarLote(); }
  if ("ativo" in t.dataset) $("#fer-datas").hidden = t.value === "0";
  // Data única: a final acompanha a inicial quando ficaria antes dela.
  if (t.name === "de" && t.form?.dataset.f === "feriado" && (t.form.ate.value < t.value || t.defaultValue === t.form.ate.defaultValue)) t.form.ate.value = t.value;
  if ("incluir" in t.dataset) { const p = dados.incluir.find(p => p.id === +t.value); $("#inc-trechos").innerHTML = p ? trechosIncluir(p) : ""; $("#inc-trechos").scrollIntoView({ block: "nearest" }); }
  if ("papel" in t.dataset) $("#so-aluno").hidden = t.value !== "aluno";
  if (t.name === "periodos") {
    const p = [...folha.querySelectorAll("[name=periodos]:checked")].map(x => x.value);
    $("#habitual").hidden = p.length < 2;
    for (const n of ["per_ida", "per_volta"]) { const s = folha.querySelector(`[name=${n}]`), a = s.value; s.innerHTML = opts(p, p.includes(a) ? a : p[0]); }
  }
  ajustarFolha();
});
// Detalhe do gráfico ao passar o mouse, tocar ou chegar pelo teclado.
const dica = document.body.appendChild(Object.assign(document.createElement("div"), { id: "dica", hidden: true }));
const mostrarDica = e => {
  const g = e.target.closest?.("[data-dica]");
  dica.hidden = !g;
  if (!g) return;
  dica.textContent = g.dataset.dica;
  const r = g.getBoundingClientRect(), w = dica.offsetWidth;
  dica.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
  dica.style.top = Math.max(8, r.top - dica.offsetHeight + 4) + "px";
};
for (const ev of ["pointerover", "focusin"]) document.addEventListener(ev, mostrarDica);
addEventListener("scroll", () => { dica.hidden = true; }, { passive: true });
addEventListener("resize", pintar);
// No papel, as listas recolhidas precisam sair abertas.
let recolhidas = [];
addEventListener("beforeprint", () => { recolhidas = [...document.querySelectorAll("details:not([open])")]; recolhidas.forEach(d => d.open = true); });
addEventListener("afterprint", () => recolhidas.forEach(d => d.open = false));
const rede = () => { $("#rede").hidden = navigator.onLine; };
addEventListener("online", rede); addEventListener("offline", rede); rede();
// Confere avisos novos ao voltar para o aplicativo, quando chega uma notificação e a cada 3 minutos com a tela aberta.
// Cada conferência é uma chamada ao servidor: um intervalo menor gasta o plano gratuito à toa.
async function conferir(voltou) {
  if (document.hidden || !est.hoje) return;
  if (tela === "inicio" && est.eu) pintarTrilha();
  const id = est.eu?.id, r = await pedir("GET", "/api/estado").then(r => r.json()).catch(() => null);
  if (id) if (r?.eu === null && est.eu?.id === id) { fechar(); await iniciar(); return avisar("Seu tempo de acesso terminou. Entre de novo."); }
  // Em outro dia, recarrega as datas.
  if (voltou && r?.hoje && r.hoje !== est.hoje && !folha.open) return iniciar();
  if (!id || est.eu?.trocar || !r?.eu || r.eu.id !== id || est.eu?.id !== id || r.naoLidas === est.naoLidas) return;
  const novo = r.naoLidas > est.naoLidas;
  est.naoLidas = r.naoLidas;
  const b = $('nav [data-v="avisos"]');
  if (!b) return;
  if (tela === "avisos" && novo) return desenhar();
  b.querySelector(".selo")?.remove();
  b.insertAdjacentHTML("beforeend", selo());
  if (novo) avisar("Você tem um novo aviso. Veja em Avisos.");
}
document.addEventListener("visibilitychange", () => conferir(true));
setInterval(conferir, 180000);
navigator.serviceWorker?.addEventListener("message", e => { if (e.data === "aviso") conferir(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
iniciar();
// Os arquivos para baixar também precisam da sessão, que um link comum não envia.
document.addEventListener("click", e => {
  const a = e.target.closest('a[href^="/api/"]');
  if (!a) return;
  e.preventDefault();
  executar(async () => {
    const r = await pedir("GET", a.getAttribute("href"));
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || "Não foi possível baixar. Tente de novo.");
    const l = document.createElement("a");
    l.href = URL.createObjectURL(await r.blob());
    l.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || "arquivo";
    l.click();
    setTimeout(() => URL.revokeObjectURL(l.href), 60000);
  }, a);
});
