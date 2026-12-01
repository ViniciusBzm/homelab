// Gestao de tokens (somente pelo administrador, no host). Nunca registra o token em log.
//   node tokens.mjs <arquivo> create <nome>   -> imprime o token UMA vez (stdout); grava so o hash
//   node tokens.mjs <arquivo> list            -> id, nome, criacao, revogacao (sem hash)
//   node tokens.mjs <arquivo> revoke <id>     -> marca revogado (vale na API em ate ~2 s)
import { newToken, readTokenFile, updateTokenFile, type TokenInfo } from "./auth/tokens";

export async function runCli(argv: string[], out: (s: string) => void = (s) => process.stdout.write(s + "\n")): Promise<number> {
  const [file, cmd, arg] = argv;
  if (!file || !cmd) {
    out("uso: tokens <arquivo> create <nome> | list | revoke <id>");
    return 2;
  }
  if (cmd === "create") {
    if (!arg || !/^[A-Za-z0-9 ._-]{1,48}$/.test(arg)) {
      out("nome invalido (1-48: letras, numeros, espaco . _ -)");
      return 2;
    }
    const t = newToken();
    const ok = await updateTokenFile(file, (data) => {
      if (data.tokens.some((x) => x.name === arg && x.revokedAt === null)) return false;
      data.tokens.push({ id: t.id, name: arg, scope: "read", hash: t.hash, createdAt: new Date().toISOString(), revokedAt: null });
      return true;
    });
    if (!ok) {
      out(`ja existe token ativo com o nome "${arg}" (revogue antes)`);
      return 1;
    }
    out(`token criado para "${arg}" (id ${t.id}, escopo read). Guarde agora; ele nao sera exibido de novo:`);
    out(t.token);
    return 0;
  }
  if (cmd === "list") {
    const rows: TokenInfo[] = (await readTokenFile(file)).tokens.map(({ hash: _h, ...info }) => info);
    for (const r of rows) out(`${r.id}  ${r.revokedAt ? "REVOGADO" : "ativo   "}  ${r.scope}  ${r.createdAt}  ${r.name}`);
    if (rows.length === 0) out("(nenhum token)");
    return 0;
  }
  if (cmd === "revoke") {
    const rec = await updateTokenFile(file, (data) => {
      const r = data.tokens.find((x) => x.id === arg);
      if (r && !r.revokedAt) r.revokedAt = new Date().toISOString();
      return r ? { ...r } : null;
    });
    if (!rec) {
      out("id inexistente");
      return 1;
    }
    out(`token ${rec.id} (${rec.name}) revogado em ${rec.revokedAt}`);
    return 0;
  }
  out("comando desconhecido");
  return 2;
}

if (process.argv[1] && /tokens(-cli)?\.(m?js|ts)$/.test(process.argv[1])) {
  runCli(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: Error) => {
      process.stderr.write(`erro: ${err.message}\n`);
      process.exit(1);
    },
  );
}
