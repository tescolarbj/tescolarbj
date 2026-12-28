// Cria a chave que assina os passes do mapa ao vivo. Rode: node ferramentas/gerar-chave.mjs
// O texto que aparece é secreto: cole no Supabase e no GitHub, e não guarde em arquivo.
const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", privateKey);
console.log(JSON.stringify({ kty, kid: crypto.randomUUID(), use: "sig", alg: "ES256", crv, x, y, d }));
