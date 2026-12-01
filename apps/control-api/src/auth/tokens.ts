// Tokens de acesso (Bearer) individuais por cliente, escopo SOMENTE leitura.
// Formato: hlc_<id>_<segredo>  (id: 8 hex publicos; segredo: 32 bytes aleatorios em base64url).
// Guardado: apenas o SHA-256 do segredo (o segredo tem 256 bits: hash lento nao acrescenta seguranca).
// O token completo so existe na saida do comando "create"; nunca em logs, arquivos ou respostas.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, rename, stat, writeFile, chmod } from "node:fs/promises";
import { z } from "zod";

export const TOKEN_RE = /^hlc_([0-9a-f]{8})_([A-Za-z0-9_-]{43})$/;

const RecordSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{8}$/),
  name: z.string().regex(/^[A-Za-z0-9 ._-]{1,48}$/),
  scope: z.literal("read"),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  createdAt: z.string(),
  revokedAt: z.string().nullable(),
});
const FileSchema = z.object({ version: z.literal(1), tokens: z.array(RecordSchema).max(100) });

export type TokenRecord = z.infer<typeof RecordSchema>;
export type TokenFile = z.infer<typeof FileSchema>;
/** Visao publica de um token (sem hash). */
export type TokenInfo = Omit<TokenRecord, "hash">;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function newToken(): { id: string; token: string; hash: string } {
  const id = randomBytes(4).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  return { id, token: `hlc_${id}_${secret}`, hash: sha256(secret) };
}

export async function readTokenFile(path: string): Promise<TokenFile> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, tokens: [] };
    throw err;
  }
  return FileSchema.parse(JSON.parse(raw));
}

/** Gravacao atomica (temporario + rename), modo 0600. */
export async function writeTokenFile(path: string, data: TokenFile): Promise<void> {
  FileSchema.parse(data);
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  await chmod(tmp, 0o600);
  await rename(tmp, path);
}

export type Principal = { id: string; name: string; scope: "read" };

/**
 * Armazem somente leitura usado pela API: rele o arquivo quando ele muda (revogacao vale sem reiniciar).
 * Arquivo ilegivel ou invalido => nenhum token aceito (falha fechada).
 */
export class TokenStore {
  private byId = new Map<string, TokenRecord>();
  private mtimeMs = -1;
  private checkedAt = 0;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly path: string | null,
    private readonly recheckMs = 2000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Uma unica releitura por vez; requisicoes simultaneas aguardam a MESMA carga (sem janela de 401 falso). */
  private refresh(): Promise<void> {
    if (this.loading) return this.loading;
    if (!this.path || (this.checkedAt !== 0 && this.now() - this.checkedAt < this.recheckMs)) return Promise.resolve();
    this.loading = this.load().finally(() => {
      this.checkedAt = this.now();
      this.loading = null;
    });
    return this.loading;
  }

  private async load(): Promise<void> {
    const path = this.path!;
    try {
      const st = await stat(path);
      if (st.mtimeMs === this.mtimeMs) return;
      const f = await readTokenFile(path);
      this.byId = new Map(f.tokens.map((t) => [t.id, t]));
      this.mtimeMs = st.mtimeMs;
    } catch {
      this.byId = new Map();
      this.mtimeMs = -1;
    }
  }

  /** Valida um cabecalho Authorization. Retorna o principal ou null (sem dizer o motivo ao cliente). */
  async verify(authorization: string | undefined): Promise<Principal | null> {
    if (!authorization || authorization.length > 200) return null;
    const m = /^Bearer (\S+)$/.exec(authorization);
    const t = m ? TOKEN_RE.exec(m[1]!) : null;
    if (!t) return null;
    await this.refresh();
    const rec = this.byId.get(t[1]!);
    const given = Buffer.from(sha256(t[2]!), "hex");
    const stored = Buffer.from(rec?.hash ?? "0".repeat(64), "hex");
    const match = timingSafeEqual(given, stored);
    if (!rec || !match || rec.revokedAt !== null || rec.scope !== "read") return null;
    return { id: rec.id, name: rec.name, scope: rec.scope };
  }
}
