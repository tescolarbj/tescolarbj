// Acesso ao PostgreSQL. O sistema escreve os comandos com "?" e sem o nome do esquema; aqui eles são completados.
const PRAZOS = {
  Manhã: { ida: { hora: "18:00", vespera: true }, volta: { hora: "18:00", vespera: true } },
  Tarde: { ida: { hora: "10:00", vespera: false }, volta: { hora: "10:00", vespera: false } },
  Noite: { ida: { hora: "14:00", vespera: false }, volta: { hora: "14:00", vespera: false } },
};
export const CONFIG_PADRAO = {
  prazos: PRAZOS,
  retencaoMeses: 12,
  acesso: { admin: 12, motorista: 12, aluno: 720 }, // horas até precisar entrar de novo
  permissoes: { excluir: true, renovar: true, bloquear: true, avisar: true, relatorios: true }, // o que o Administrador pode fazer; o Master pode tudo
  pinInicial: "sorteado", // ou "cpf": os seis primeiros números
  pausa: { ativa: false, recado: "" },
  toleranciaRastreio: 15,
  responsavel: "",
  contato: "",
};
export const MODELO_TERMO = `Ao usar o transporte escolar do município, declaro que:

1. Meus dados de cadastro são verdadeiros e vou avisar a administração se algo mudar.
2. Vou informar no sistema, dentro do prazo, se vou usar o ônibus na ida e na volta.
3. Meu cadastro é pessoal. Não vou usá-lo em nome de outra pessoa nem passar meu PIN.
4. Vou chegar no horário, usar o cinto de segurança e seguir as orientações do motorista.
5. Vou respeitar os colegas e o motorista e cuidar do ônibus.
6. Sou responsável pelos meus objetos pessoais.
7. Sei que o cadastro tem validade e que a renovação é feita presencialmente, na Sec. de Educação.`;

const TABELAS = "usuarios termos sessoes tentativas excecoes repeticoes bloqueios feriados presencas comunicados notificacoes inscricoes instituicoes config auditoria copias rastreamento_viagens".split(" ");
const COM_ESQUEMA = new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+(${TABELAS.join("|")})\\b`, "g");
const CHAVE = { usuarios: "id", bloqueios: "id", comunicados: "id", termos: "versao" };
const prontos = new Map();
function completar(sql) {
  if (!prontos.has(sql)) {
    let n = 0;
    const nova = /^\s*INSERT INTO (\w+)/.exec(sql)?.[1], volta = CHAVE[nova] && !/RETURNING/.test(sql) ? ` RETURNING ${CHAVE[nova]} AS novo` : "";
    prontos.set(sql, sql.replace(COM_ESQUEMA, "$1 transporte.$2").replace(/\?/g, () => "$" + ++n) + volta);
  }
  return prontos.get(sql);
}

// consultar(sql, valores) -> linhas; transacao(fn) chama fn(consultar) dentro de uma transação.
const ligar = consultar => {
  const q = (sql, ...p) => consultar(completar(sql), p.map(x => x === undefined ? null : x));
  return { q, um: async (...a) => (await q(...a))[0], run: async (...a) => ({ lastInsertRowid: (await q(...a))[0]?.novo }) };
};
export const criarBanco = (consultar, transacao) => ({ ...ligar(consultar), transacao: fn => transacao(c => fn(ligar(c))) });

export const lerConfig = async con => { const l = await con.um("SELECT valor FROM config WHERE chave='geral'"); return l ? JSON.parse(l.valor) : null; };
export const gravarConfig = (con, v) => con.run("INSERT INTO config(chave,valor) VALUES('geral',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor", JSON.stringify(v));

// Cópias de segurança: ficam no próprio banco, as duas mais recentes. Ao chegar uma nova, a mais antiga sai, para não encher o plano gratuito.
// Acessos abertos, aparelhos e o registro de ações não entram.
const COPIADAS = ["usuarios", "termos", "excecoes", "repeticoes", "bloqueios", "feriados", "presencas", "comunicados", "notificacoes", "instituicoes"];
export function gerirCopias(con) {
  const hora = ms => new Date(ms).toLocaleString("sv-SE", { timeZone: "America/Fortaleza" });
  const TIPOS = { diaria: "Automática", manual: "Feita pela administração", "antes-de-restaurar": "Antes de uma restauração" };
  const criar = async (tipo, agora) => { const nome = `${hora(agora).replace(/[: ]/g, "-")}-${tipo}-${crypto.randomUUID().slice(0, 4)}`; await con.q(`INSERT INTO copias(nome,quando,tipo,dados) SELECT ?::text, ?::text, ?::text, json_build_object(
    ${COPIADAS.map(t => `'${t}', (SELECT COALESCE(json_agg(x), '[]'::json) FROM ${t} x)`).join(",\n    ")},
    'config', (SELECT COALESCE(json_agg(x), '[]'::json) FROM config x WHERE x.chave='geral'))::text`, nome, hora(agora).slice(0, 16).replace(" ", "T"), tipo); return nome; };
  const manter = () => con.q("DELETE FROM copias WHERE id NOT IN (SELECT id FROM copias ORDER BY id DESC LIMIT 2)");
  return {
    listar: async () => (await con.q("SELECT nome, quando, tipo FROM copias ORDER BY quando DESC, id DESC")).map(c => ({ ...c, tipo: TIPOS[c.tipo] })),
    criar, manter,
    ler: async nome => ({ nome: `transporte-${nome}.json`, texto: (await con.um("SELECT dados FROM copias WHERE nome=?", nome)).dados }),
    // Uma por dia, se ainda não houver outra de hoje.
    async diaria(agora) {
      if (await con.um("SELECT 1 FROM copias WHERE quando>=?", hora(agora).slice(0, 10))) return;
      await criar("diaria", agora);
      await manter();
    },
    // Roda dentro da transação do pedido: se algo falhar, nada muda.
    async restaurar(nome) {
      const c = await con.um("SELECT id, EXISTS(SELECT 1 FROM json_array_elements(dados::json->'usuarios') u WHERE u->>'papel'='admin' AND u->>'inativo_desde' IS NULL) AS boa FROM copias WHERE nome=?", nome);
      if (!c?.boa) return false;
      const aparelhos = await con.q("SELECT i.endpoint, u.id, u.cpf FROM inscricoes i JOIN usuarios u ON u.id=i.usuario");
      for (const t of [...COPIADAS].reverse()) await con.q(`DELETE FROM ${t}`);
      for (const t of [...COPIADAS, "config"]) {
        if (t === "config") await con.q("DELETE FROM config WHERE chave='geral'");
        await con.q(`INSERT INTO ${t} OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_recordset(NULL::transporte.${t}, (SELECT dados::json->'${t}' FROM copias WHERE id=?)) ON CONFLICT DO NOTHING`, c.id);
      }
      // Uma cópia anterior a dezembro de 2026 ainda traz os turnos com os nomes antigos.
      await con.q("SELECT transporte.converter_turnos()");
      // Os aparelhos com notificação ativada continuam ligados à mesma pessoa.
      for (const a of aparelhos) await con.q("INSERT INTO inscricoes(endpoint,usuario) SELECT ?::text, id FROM usuarios WHERE id=? AND cpf=? ON CONFLICT DO NOTHING", a.endpoint, a.id, a.cpf);
      return true;
    },
  };
}
