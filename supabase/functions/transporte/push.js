// Web Push sem conteúdo: o aparelho é acordado e busca o aviso no próprio sistema.
// Assim nenhum dado pessoal passa pelos servidores do Google, Apple ou Mozilla.
import { Buffer } from "node:buffer";

const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
const CURVA = { name: "ECDSA", namedCurve: "P-256" };

export function endpointValido(u) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.port && u.length < 1000 && HOSTS.some(h => h.test(x.hostname));
  } catch { return false; }
}

export async function chaves(con) {
  const ler = () => con.um("SELECT valor FROM config WHERE chave='vapid'");
  let l = await ler();
  if (!l) {
    const par = await crypto.subtle.generateKey(CURVA, true, ["sign", "verify"]), { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", par.privateKey);
    // Dois pedidos ao mesmo tempo: vale a primeira chave gravada.
    await con.run("INSERT INTO config(chave,valor) VALUES('vapid',?) ON CONFLICT DO NOTHING", JSON.stringify({ kty, crv, x, y, d }));
    l = await ler();
  }
  const jwk = JSON.parse(l.valor);
  return { jwk, publica: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url") };
}

export async function acordar(con, usuarios, site) {
  const alvos = await con.q(`SELECT DISTINCT i.endpoint FROM inscricoes i JOIN usuarios d ON d.id=i.usuario JOIN usuarios u ON u.cpf=d.cpf
    AND (u.papel='admin')=(d.papel='admin') WHERE u.id IN (SELECT x::int FROM json_array_elements_text(?::text::json) x)`, JSON.stringify(usuarios));
  if (!alvos.length) return;
  const { jwk, publica } = await chaves(con), key = await crypto.subtle.importKey("jwk", jwk, CURVA, false, ["sign"]);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  await Promise.all(alvos.map(async ({ endpoint }) => {
    try {
      const dados = b64({ typ: "JWT", alg: "ES256" }) + "." +
        b64({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: site });
      const jwt = dados + "." + Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(dados))).toString("base64url");
      const r = await fetch(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { Authorization: `vapid t=${jwt}, k=${publica}`, TTL: "43200", Urgency: "high", "Content-Length": "0" },
      });
      if (r.status === 404 || r.status === 410) await con.run("DELETE FROM inscricoes WHERE endpoint=?", endpoint);
      else if (!r.ok) console.error("Notificação recusada pelo serviço:", r.status);
    } catch (e) { console.error("Falha ao enviar notificação:", e.message); }
  }));
}
