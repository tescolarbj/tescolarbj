// Rastreamento do ônibus, usado só nas voltas: a viagem é a volta de um turno em um dia.
// Só a última posição existe, e só enquanto a viagem está ativa.
import { Buffer } from "node:buffer";

const MIN_ENTRE_ENVIOS = 25e3; // o celular envia a cada 30 s; a folga cobre atrasos da rede
const IDADE_MAXIMA = 30e3;     // leitura do GPS mais velha que isto não é aceita como atual
const PRECISAO_MAXIMA = 1000;  // em metros; acima disso não é GPS, é estimativa pela internet
const GUARDA_DIAS = 30;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MS = c => `(EXTRACT(EPOCH FROM ${c})*1000)::float8`;
const CAMPOS = `id::text AS id, motorista_id, dia, turno, dir, latitude, longitude, precisao, velocidade, direcao, status, motivo, ${MS("iniciada_em")} AS inicio, ${MS("atualizado_em")} AS em, ${MS("encerrada_em")} AS fim`;

export const topico = v => `viagem:${v.dia}:${v.turno}:${v.dir}`;
const publica = v => ({ id: v.id, turno: v.turno, dir: v.dir, status: v.status, lat: v.latitude, lon: v.longitude, precisao: v.precisao, velocidade: v.velocidade, direcao: v.direcao, inicio: v.inicio, em: v.em, fim: v.fim, motivo: v.motivo });

// Passe do Realtime: vale 10 minutos e só abre o canal de uma viagem. Não dá acesso a nenhuma tabela.
export async function criarPasse(realtime, canal, agora) {
  if (!realtime?.jwk) return null;
  const { kid, kty, crv, x, y, d } = realtime.jwk, seg = Math.floor(agora / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const chave = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const dados = b64({ alg: "ES256", typ: "JWT", kid }) + "." + b64({ role: "authenticated", aud: "authenticated", iss: realtime.url + "/auth/v1", iat: seg, exp: seg + 600, canal });
  return { url: realtime.url, chave: realtime.publica, canal, vence: (seg + 600) * 1000, token: dados + "." + Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, Buffer.from(dados))).toString("base64url") };
}

export function rastreio({ con, R, relogio, agora, hoje, exigir, registrar, notificar, empurrar, contexto, movimentoDia, ativoEm, config, sinais, realtime }) {
  const { q, um } = con, { TURNOS } = R, iso = ms => new Date(ms).toISOString();
  const sinal = v => { sinais.push({ canal: topico(v), dados: publica(v) }); return publica(v); };
  const nome = v => `${v.dir}, ${v.turno}`;

  function posicao(p) {
    const n = x => typeof x === "number" && Number.isFinite(x);
    exigir(p && n(p.lat) && n(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && (p.lat || p.lon), "Localização inválida.");
    exigir(n(p.precisao) && p.precisao >= 0 && p.precisao <= PRECISAO_MAXIMA, "O sinal do GPS está fraco demais. Vá para um lugar aberto e tente de novo.", 422);
    exigir(n(p.idade) && p.idade >= 0 && p.idade <= IDADE_MAXIMA, "A localização recebida é antiga.", 422);
    const opcional = (x, max) => n(x) && x >= 0 && x <= max ? x : null;
    return [p.lat, p.lon, p.precisao, opcional(p.velocidade, 100), opcional(p.direcao, 360)];
  }
  const minha = async (id, eu) => {
    exigir(UUID.test(id || ""), "Viagem não encontrada.", 404);
    const v = await um(`SELECT ${CAMPOS} FROM rastreamento_viagens WHERE id=?::uuid`, id);
    exigir(v, "Viagem não encontrada.", 404);
    exigir(eu.papel === "admin" || v.motorista_id === eu.id, "Esta viagem é de outro motorista.", 403);
    return v;
  };
  const encerrar = async (v, motivo) => um(`UPDATE rastreamento_viagens SET status='encerrada', encerrada_em=?::timestamptz, motivo=?, latitude=NULL, longitude=NULL, precisao=NULL, velocidade=NULL, direcao=NULL
    WHERE id=?::uuid AND status='ativa' RETURNING ${CAMPOS}`, iso(relogio()), motivo, v.id);

  const rotas = [
    // Motorista
    ["GET", "/api/rastreio", "motorista", async c => {
      const h = hoje(), d = await movimentoDia(h), ativas = await q(`SELECT ${CAMPOS} FROM rastreamento_viagens WHERE status='ativa'`);
      const m = ativas.find(v => v.motorista_id === c.eu.id);
      return { agora: relogio(), hoje: h, motivo: d.motivo, minha: m ? publica(m) : null,
        viagens: d.motivo ? [] : TURNOS.map(turno => ({ turno, dir: "volta", alunos: d.viagens[turno].volta.length, ocupada: ativas.some(v => v.dia === h && v.turno === turno && v.dir === "volta" && v.motorista_id !== c.eu.id) })) };
    }],
    ["POST", "/api/rastreio/iniciar", "motorista", async c => {
      const { turno, dir } = c.b, h = hoje(), t = iso(relogio());
      exigir(TURNOS.includes(turno), "Escolha a volta.");
      exigir(dir === "volta", "O rastreamento funciona só nas voltas.");
      const p = posicao(c.b.pos), { motivo, viagens } = await movimentoDia(h);
      exigir(!motivo, `Hoje não há transporte: ${motivo}.`, 409);
      // Os índices únicos do banco garantem o mesmo, inclusive em pedidos simultâneos.
      const v = await um(`INSERT INTO rastreamento_viagens(motorista_id,dia,turno,dir,latitude,longitude,precisao,velocidade,direcao,iniciada_em,atualizado_em)
        VALUES(?,?,?,?,?,?,?,?,?,?::timestamptz,?::timestamptz) ON CONFLICT DO NOTHING RETURNING ${CAMPOS}`, c.eu.id, h, turno, dir, ...p, t, t);
      if (!v) {
        const eu = await um("SELECT 1 FROM rastreamento_viagens WHERE status='ativa' AND motorista_id=?", c.eu.id);
        exigir(false, eu ? "Você já tem um rastreamento ativo. Encerre antes de começar outro." : "Outro motorista já está transmitindo esta viagem.", 409);
      }
      // O acesso não pode vencer no meio da viagem.
      await q("UPDATE sessoes SET expira=GREATEST(expira,?) WHERE token=?", relogio() + 6 * 36e5, c.token);
      await registrar(c.eu.id, "Iniciou o rastreamento", null, nome(v));
      // Só quem está na lista desta viagem. A chave impede um segundo aviso se o motorista encerrar e iniciar de novo.
      empurrar(await notificar(viagens[turno][dir].map(x => x.id), "Seu ônibus saiu", `A volta da ${turno.toLowerCase()} começou às ${agora().slice(11, 16)}. Acompanhe no mapa.`, `saiu-${h}-${turno}-${dir}`));
      return sinal(v);
    }],
    ["POST", "/api/rastreio/posicao", "motorista", async c => {
      const p = posicao(c.b.pos), agora = relogio();
      exigir(UUID.test(c.b.id || ""), "Viagem não encontrada.", 404);
      const v = await um(`UPDATE rastreamento_viagens SET latitude=?, longitude=?, precisao=?, velocidade=?, direcao=?, atualizado_em=?::timestamptz
        WHERE id=?::uuid AND motorista_id=? AND status='ativa' AND atualizado_em<=?::timestamptz RETURNING ${CAMPOS}`, ...p, iso(agora), c.b.id, c.eu.id, iso(agora - MIN_ENTRE_ENVIOS));
      if (v) return sinal(v);
      const atual = await minha(c.b.id, c.eu);
      exigir(atual.status === "ativa", "Este rastreamento já foi encerrado.", 409);
      return { ...publica(atual), repetida: true }; // chegou antes da hora: a posição anterior continua valendo
    }],
    ["POST", "/api/rastreio/encerrar", "motorista admin", async c => {
      const v = await minha(c.b.id, c.eu), f = await encerrar(v, c.eu.papel === "admin" ? "encerrada pela administração" : "encerrada pelo motorista");
      if (!f) return publica(v);
      await registrar(c.eu.id, "Encerrou o rastreamento", null, nome(v));
      return sinal(f);
    }],

    // Aluno: só as viagens em que está hoje. Administração: as que estão em andamento.
    ["GET", "/api/onibus", "aluno admin", async c => {
      const h = hoje(), adm = c.eu.papel === "admin", ctx = await contexto(R.somaDias(h, -1), h, c.eu.id), motivo = R.semTransporte(h, ctx.bloqueios, ctx.ajustes);
      const doDia = await q(`SELECT ${CAMPOS} FROM rastreamento_viagens WHERE dia=? OR status='ativa' ORDER BY iniciada_em DESC`, h);
      const ultima = x => doDia.find(v => topico(v) === topico(x)), chave = x => `${x.dia}.${x.turno}.${x.dir}`, pedida = c.url.searchParams.get("viagem");
      const doAluno = dia => { const r = ativoEm(c.eu, dia) ? R.resolver(c.eu.id, dia, ctx) : {}; return r.volta ? [{ dia, turno: r.volta, dir: "volta" }] : []; };
      const viagens = adm ? doDia.filter(v => v.status === "ativa").map(({ dia, turno, dir }) => ({ dia, turno, dir }))
        // A volta da noite pode passar da meia-noite: a viagem de ontem continua visível enquanto estiver ativa.
        : [...doAluno(R.somaDias(h, -1)).filter(x => ultima(x)?.status === "ativa"), ...doAluno(h)];
      exigir(!pedida || adm || viagens.some(x => chave(x) === pedida), "Você não está na lista desta viagem hoje.", 403);
      const x = viagens.find(x => chave(x) === pedida) || viagens.find(x => ultima(x)?.status === "ativa") || viagens.find(x => !ultima(x)) || viagens.at(-1);
      const v = x && ultima(x);
      return { agora: relogio(), motivo, viagens: viagens.map(x => ({ chave: chave(x), turno: x.turno, dir: x.dir, ativa: ultima(x)?.status === "ativa" })), escolhida: x ? chave(x) : null, viagem: v ? publica(v) : null, passe: x ? await criarPasse(realtime, topico(x), relogio()) : null };
    }],
  ];

  // Encerra o que foi abandonado e apaga registros antigos. Uma falha curta de sinal não encerra a viagem.
  async function limpar() {
    const min = (await config()).toleranciaRastreio;
    for (const v of await q("SELECT id::text AS id FROM rastreamento_viagens WHERE status='ativa' AND atualizado_em<?::timestamptz", iso(relogio() - min * 60e3))) {
      const f = await encerrar(v, `sem atualização por ${min} minutos`);
      if (!f) continue;
      await registrar(null, "Encerrou rastreamento abandonado", f.motorista_id, `${nome(f)}: sem atualização por ${min} minutos`);
      sinal(f);
    }
    await q("DELETE FROM rastreamento_viagens WHERE status='encerrada' AND encerrada_em<?::timestamptz", iso(relogio() - GUARDA_DIAS * 864e5));
  }
  return { rotas, limpar };
}
