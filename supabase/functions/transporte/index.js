// Entrada da função no Supabase. SUPABASE_DB_URL e SUPABASE_URL já existem lá; SITE e CODIGO_INSTALACAO são enviados na publicação.
import postgres from "npm:postgres@4.4.0";
import { criarBanco } from "./banco.js";
import { criarApp } from "./app.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL"), { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10 });
const db = criarBanco((t, p) => sql.unsafe(t, p), fn => sql.begin(tx => fn((t, p) => tx.unsafe(t, p))));
// Chave que assina os passes do mapa ao vivo. Sem ela o sistema funciona, mas o mapa só atualiza pelo botão.
function lerRealtime() {
  try {
    const jwk = JSON.parse(atob(Deno.env.get("CHAVE_REALTIME") || ""));
    const publica = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || Deno.env.get("SUPABASE_ANON_KEY");
    return jwk.kid && jwk.d && publica ? { jwk, publica, url: Deno.env.get("SUPABASE_URL") } : null;
  } catch { return null; }
}
const app = criarApp({ db, realtime: lerRealtime(), site: Deno.env.get("SITE") || "", codigo: Deno.env.get("CODIGO_INSTALACAO") || "", depois: p => { EdgeRuntime.waitUntil(p); return p; } });

// O agendamento do banco (pg_cron) precisa saber o endereço desta função.
let anotado = false;
Deno.serve(async req => {
  if (!anotado) {
    anotado = true;
    const url = Deno.env.get("SUPABASE_URL") + "/functions/v1/transporte";
    EdgeRuntime.waitUntil(db.run("INSERT INTO config(chave,valor) VALUES('url',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", url).catch(e => { anotado = false; console.error(e); }));
  }
  return await app.atender(req);
});
