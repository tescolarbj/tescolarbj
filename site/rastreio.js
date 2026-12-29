// Rastreamento do ônibus: transmissão pelo celular do motorista e mapa para quem acompanha.
export const INTERVALO = 30000; // regra da primeira versão: uma transmissão a cada 30 segundos
const GPS = { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 };
const PRECISAO_MAXIMA = 1000;

// ---------- Motorista ----------
// O estado vive fora da tela: trocar de aba dentro do sistema não interrompe a transmissão.
export const tx = { fase: "parado", viagem: null, em: 0, precisao: null, conexao: true, gps: true, trava: "", fim: "" };
let pedido, mudou = () => {}, vigia = null, relogio = null, ultima = null, enviada = 0, tique = 0, ocupado = false, bloqueio = null;
export const ligarTransmissor = (api, aviso) => { pedido = api; mudou = aviso; };

const valida = p => { const c = p?.coords; return !!c && [c.latitude, c.longitude, c.accuracy].every(Number.isFinite) && Math.abs(c.latitude) <= 90 && Math.abs(c.longitude) <= 180 && c.accuracy <= PRECISAO_MAXIMA; };
const idade = p => Math.max(0, Date.now() - p.timestamp);
const corpo = p => ({ lat: p.coords.latitude, lon: p.coords.longitude, precisao: p.coords.accuracy, velocidade: p.coords.speed, direcao: p.coords.heading, idade: idade(p) });
const ler = o => new Promise((ok, erro) => navigator.geolocation.getCurrentPosition(ok, erro, { ...GPS, ...o }));
const NEGADO = "A localização está bloqueada para este site. Libere nas configurações do navegador, no cadeado ao lado do endereço, e tente de novo.";

async function travar() {
  if (!("wakeLock" in navigator)) { tx.trava = "sem"; return; }
  try {
    bloqueio = await navigator.wakeLock.request("screen");
    tx.trava = "sim";
    bloqueio.addEventListener("release", () => { bloqueio = null; if (tx.fase === "ativo") { tx.trava = "nao"; mudou(); } });
  } catch { tx.trava = "nao"; }
}
function parar(fase, fim = "") {
  if (vigia !== null) navigator.geolocation.clearWatch(vigia);
  clearInterval(relogio);
  vigia = relogio = ultima = null; ocupado = false;
  Object.assign(tx, { fase, fim, viagem: null, precisao: null });
  bloqueio?.release().catch(() => {}); bloqueio = null;
  mudou();
}
async function comecar(v) {
  Object.assign(tx, { fase: "ativo", viagem: v, em: v.em, gps: true, conexao: true, fim: "" });
  // watchPosition só guarda a leitura mais nova; quem controla o envio é o relógio de 30 segundos.
  vigia = navigator.geolocation.watchPosition(p => {
    if (!valida(p)) return;
    ultima = p; tx.precisao = p.coords.accuracy;
    if (!tx.gps) { tx.gps = true; mudou(); }
  }, e => {
    if (e.code === 1) tx.fim = NEGADO;
    else if (ultima && idade(ultima) <= INTERVALO) return; // falha momentânea: ainda há leitura recente
    tx.gps = false; mudou();
  }, GPS);
  tique = Date.now();
  relogio = setInterval(enviar, INTERVALO);
  await travar();
  mudou();
}
async function enviar() {
  if (tx.fase !== "ativo" || ocupado) return;
  ocupado = true; tique = Date.now();
  const v = tx.viagem;
  try {
    let p = ultima;
    // Ônibus parado pode não gerar leitura nova: pede uma, em vez de repetir a antiga.
    if (!p || p.timestamp <= enviada || idade(p) > 15000) {
      // Com a tela escondida, o navegador suspende o GPS e pode não responder: o limite próprio evita travar os próximos envios.
      p = await Promise.race([ler({ maximumAge: 0, timeout: 8000 }).catch(() => null), new Promise(r => setTimeout(r, 9000, null))]);
      if (!p || ultima?.timestamp > p.timestamp) p = ultima; // a conferência abaixo recusa se for antiga ou já enviada
    }
    if (tx.viagem !== v) return;
    if (!valida(p) || p.timestamp <= enviada || idade(p) > INTERVALO) { tx.gps = false; return; }
    tx.gps = true; tx.precisao = p.coords.accuracy;
    const r = await pedido("POST", "/api/rastreio/posicao", { id: v.id, pos: corpo(p) });
    if (tx.viagem !== v) return;
    enviada = p.timestamp; tx.conexao = true;
    tx.em = r.em; // horário confirmado pelo servidor
  } catch (e) {
    if (tx.viagem !== v) return;
    if ([401, 403, 404, 409].includes(e.status)) return parar("encerrado", e.status === 401 ? "Sua sessão terminou. Entre de novo e retome o rastreamento." : e.message);
    tx.conexao = false; // tenta de novo no próximo envio
  } finally { ocupado = false; mudou(); }
}
export async function iniciarRastreio(viagem) {
  if (!("geolocation" in navigator) || !isSecureContext) throw new Error("Este navegador não permite usar o GPS. Abra o sistema no Chrome ou no Safari, pelo endereço com https.");
  if (tx.fase === "ativo" || tx.fase === "obtendo") return;
  const estado = await navigator.permissions?.query({ name: "geolocation" }).then(x => x.state).catch(() => "");
  if (estado === "denied") throw new Error(NEGADO);
  Object.assign(tx, { fase: "obtendo", fim: "" }); mudou();
  try {
    const p = await ler({ maximumAge: 0 }).catch(e => { throw new Error(e.code === 1 ? NEGADO : "Não foi possível obter o sinal do GPS. Ligue a localização do celular, vá para um lugar aberto e tente de novo."); });
    if (!valida(p)) throw new Error("O sinal do GPS está fraco demais. Vá para um lugar aberto e tente de novo.");
    const v = await pedido("POST", "/api/rastreio/iniciar", { ...viagem, pos: corpo(p) });
    enviada = p.timestamp; tx.precisao = p.coords.accuracy;
    await comecar(v);
  } catch (e) { parar("parado"); throw e; }
}
// A tela foi recarregada no meio da viagem: continua a mesma, sem criar outra.
export async function retomarRastreio(v) {
  if (tx.fase === "ativo" || tx.fase === "obtendo" || pendente === v.id) return;
  enviada = 0;
  await comecar(v);
  if (Date.now() - v.em > INTERVALO) await enviar();
}
// O envio para na hora, mesmo sem internet. A confirmação do servidor é repetida até chegar.
let pendente = null, insistir = null;
async function confirmarFim() {
  if (!pendente) return;
  const id = pendente;
  try { await pedido("POST", "/api/rastreio/encerrar", { id }); }
  catch (e) { if (!e.status || e.status >= 500) return; }
  if (pendente !== id) return;
  pendente = null; clearInterval(insistir);
  if (tx.fase === "encerrado") tx.fim = "O compartilhamento da localização foi encerrado.";
  mudou();
}
export async function encerrarRastreio(id = tx.viagem?.id) {
  if (!id) return;
  pendente = id;
  parar("encerrado", "O envio da localização parou neste aparelho. O encerramento será confirmado quando a internet voltar.");
  clearInterval(insistir); insistir = setInterval(confirmarFim, INTERVALO);
  await confirmarFim();
}
addEventListener("online", confirmarFim);
addEventListener("beforeunload", e => { if (tx.fase === "ativo") e.preventDefault(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden || tx.fase !== "ativo") return;
  if (!bloqueio) travar().then(mudou);
  if (Date.now() - tique >= INTERVALO) enviar();
});
addEventListener("offline", () => { if (tx.fase === "ativo") { tx.conexao = false; mudou(); } });

// ---------- Mapa ----------
const carregados = new Map();
const carregar = (tipo, url) => {
  if (!carregados.has(url)) carregados.set(url, new Promise((ok, erro) => {
    const e = document.createElement(tipo);
    if (tipo === "link") { e.rel = "stylesheet"; e.href = url; } else e.src = url;
    e.onload = ok; e.onerror = () => { carregados.delete(url); e.remove(); erro(new Error("Não foi possível carregar o mapa. Confira a internet.")); };
    document.head.append(e);
  }));
  return carregados.get(url);
};
// Ônibus da marca, com contorno branco para aparecer sobre qualquer rua.
const BUS = '<svg viewBox="60 46 392 412" aria-hidden="true"><path d="M148 366H178A22 22 0 0 1 200 388V416A22 22 0 0 1 178 438H148A22 22 0 0 1 126 416V388A22 22 0 0 1 148 366ZM334 366H364A22 22 0 0 1 386 388V416A22 22 0 0 1 364 438H334A22 22 0 0 1 312 416V388A22 22 0 0 1 334 366ZM166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#fff" stroke="#fff" stroke-width="52" stroke-linejoin="round"/><path d="M148 366H178A22 22 0 0 1 200 388V416A22 22 0 0 1 178 438H148A22 22 0 0 1 126 416V388A22 22 0 0 1 148 366ZM334 366H364A22 22 0 0 1 386 388V416A22 22 0 0 1 364 438H334A22 22 0 0 1 312 416V388A22 22 0 0 1 334 366ZM166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#0b477d" stroke="#0b477d" stroke-width="20" stroke-linejoin="round"/><path d="M166 66H346A86 86 0 0 1 432 152V316A86 86 0 0 1 346 402H166A86 86 0 0 1 80 316V152A86 86 0 0 1 166 66Z" fill="#f0b41c"/><path d="M158 130H354A28 28 0 0 1 382 158V206A28 28 0 0 1 354 234H290V330A22 22 0 0 1 268 352H244A22 22 0 0 1 222 330V234H158A28 28 0 0 1 130 206V158A28 28 0 0 1 158 130Z" fill="#0b477d"/><path d="M135 310A29 29 0 1 0 193 310A29 29 0 1 0 135 310ZM319 310A29 29 0 1 0 377 310A29 29 0 1 0 319 310Z" fill="#fff"/></svg>';

// Uma situação só por vez, calculada pela idade da última posição confirmada. idade em milissegundos.
export function situacaoOnibus(v, idade) {
  if (!v) return "nenhuma";
  if (v.status !== "ativa") return "encerrada";
  return idade > 120000 ? "indisponivel" : idade > 45000 ? "desatualizada" : "atual";
}

// el: elementos da tela. buscar(): consulta a situação e um passe novo. mostrar(situação, viagem, conectado): textos.
export function abrirMapa({ caixa, buscar, mostrar, folga = () => 0 }) {
  let vivo = true, dados = null, mapa = null, marca = null, canal = null, cliente = null, difs = 0, ligado = true, fila = null;
  const agora = () => Date.now() + difs;
  const pintar = () => {
    if (!vivo) return;
    const v = dados?.viagem, s = situacaoOnibus(v, v ? agora() - v.em : 0);
    caixa.hidden = !v || v.status !== "ativa";
    if (marca) marca.getElement()?.classList.toggle("velho", s !== "atual");
    mostrar(s, v, ligado && navigator.onLine);
  };
  // Centraliza na parte do mapa que o cartão não cobre.
  const centrar = (p, z) => mapa.setView(mapa.unproject(mapa.project(p, z).add([0, folga() / 2]), z), z);
  const aparece = p => { const a = mapa.latLngToContainerPoint(p), t = mapa.getSize(); return a.x > 40 && a.x < t.x - 40 && a.y > 40 && a.y < t.y - folga() - 40; };
  async function posicionar(v) {
    if (v?.status !== "ativa" || v.lat === null) return;
    await Promise.all([carregar("link", "bibliotecas/leaflet.css"), carregar("script", "bibliotecas/leaflet.js")]);
    if (!vivo || dados.viagem !== v) return;
    caixa.hidden = false;
    const L = self.L, p = [v.lat, v.lon];
    if (!mapa) {
      mapa = L.map(caixa, { zoomControl: false }).setView(p, 15);
      L.control.zoom({ zoomInTitle: "Aproximar", zoomOutTitle: "Afastar" }).addTo(mapa);
      mapa.attributionControl.setPrefix("Leaflet").setPosition("topright"); // embaixo, o cartão cobriria o crédito do mapa
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin", attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(mapa);
      marca = L.marker(p, { icon: L.divIcon({ className: "onibus-pino", html: BUS, iconSize: [48, 50], iconAnchor: [24, 25] }), keyboard: false, alt: "Ônibus" }).addTo(mapa);
      centrar(p, 15);
    } else {
      mapa.invalidateSize({ pan: false });
      marca.setLatLng(p); // só o marcador muda; o mapa continua onde a pessoa deixou
      if (!aparece(p)) centrar(p, mapa.getZoom());
    }
  }
  async function receber(v) {
    const a = dados.viagem;
    // Repetida, fora de ordem ou de uma viagem anterior: ignora.
    if (a && (a.id === v.id ? a.status === "encerrada" || v.status === "ativa" && v.em <= a.em : v.inicio < a.inicio)) return;
    dados.viagem = v;
    pintar();
    await posicionar(v); pintar();
  }
  // Consultas só ao abrir, ao reconectar e ao voltar para a tela; o resto chega pelo Realtime.
  const consultar = () => fila ||= (async () => {
    try {
      const d = await buscar();
      if (!vivo) return;
      difs = d.agora - Date.now(); ligado = true;
      const a = dados?.viagem;
      dados = d;
      if (a && d.viagem && a.id === d.viagem.id && a.em > d.viagem.em && d.viagem.status === "ativa") d.viagem = a;
      pintar(); await posicionar(d.viagem); pintar();
    } catch (e) { ligado = false; if (!dados) throw e; pintar(); } finally { fila = null; }
  })();
  async function assinar() {
    if (!dados?.passe || canal) return;
    await carregar("script", "bibliotecas/supabase.js");
    if (!vivo || canal) return;
    const p = dados.passe;
    let primeira = true;
    cliente ||= self.supabase.createClient(p.url, p.chave, { accessToken: async () => {
      // O passe vale 10 minutos: renova antes de vencer.
      if (vivo && dados.passe.vence - agora() < 120000) await consultar().catch(() => {});
      return dados.passe?.token || p.token;
    } });
    await cliente.realtime.setAuth(); // sem isto, a primeira entrada vai sem o passe e é recusada
    if (!vivo || canal) return;
    canal = cliente.channel(p.canal, { config: { private: true } })
      .on("broadcast", { event: "posicao" }, m => { if (vivo && m.payload?.id) receber(m.payload).catch(() => {}); })
      .subscribe(s => {
        if (!vivo) return;
        // O servidor fechou o canal (passe vencido com o celular dormindo, por exemplo): entra de novo.
        if (s === "CLOSED") { canal = null; setTimeout(voltar, 5000); }
        ligado = s === "SUBSCRIBED";
        if (ligado && !primeira) consultar(); // recupera o que passou enquanto estava sem conexão
        if (ligado) primeira = false;
        pintar();
      });
  }
  const voltar = () => { if (vivo && !document.hidden) consultar().then(async () => { await cliente?.realtime.setAuth(); await assinar(); }).catch(() => {}); };
  const caiu = () => pintar();
  document.addEventListener("visibilitychange", voltar); addEventListener("online", voltar); addEventListener("offline", caiu);
  const contador = setInterval(pintar, 5000); // só refaz os textos de idade; não consulta nada
  return {
    pronto: consultar().then(assinar), consultar, temPasse: () => !!dados?.passe,
    centralizar: () => { const v = dados?.viagem; if (mapa && v?.status === "ativa") centrar([v.lat, v.lon], Math.max(mapa.getZoom(), 15)); },
    fechar() {
      vivo = false; clearInterval(contador);
      document.removeEventListener("visibilitychange", voltar); removeEventListener("online", voltar); removeEventListener("offline", caiu);
      if (canal) cliente.removeChannel(canal).catch(() => {}).finally(() => cliente.realtime.disconnect());
      mapa?.remove(); mapa = marca = canal = null;
    },
  };
}
