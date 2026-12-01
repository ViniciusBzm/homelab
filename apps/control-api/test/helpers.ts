import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, type Config } from "../src/config";
import { createHash } from "node:crypto";

/** Token de teste (sintetico) e seu registro: so o hash vai para o arquivo. */
export const TEST_TOKEN = "hlc_0123abcd_" + "A".repeat(43);
export const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
export function writeTestTokens(dir: string, extra: object[] = []): string {
  const f = join(dir, "tokens.json");
  const hash = createHash("sha256").update("A".repeat(43)).digest("hex");
  writeFileSync(f, JSON.stringify({ version: 1, tokens: [{ id: "0123abcd", name: "teste", scope: "read", hash, createdAt: "2026-12-01T00:00:00Z", revokedAt: null }, ...extra] }));
  return f;
}

export const FIXTURES = fileURLToPath(new URL("../fixtures/root", import.meta.url));

/** Copia as fixtures para um diretorio temporario (cada teste altera a sua copia). */
export function tempRoot(): { root: string; cleanup: () => void; write: (rel: string, text: string) => void; rm: (rel: string) => void } {
  const root = mkdtempSync(join(tmpdir(), "hl-control-"));
  cpSync(FIXTURES, root, { recursive: true });
  return {
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
    write: (rel, text) => writeFileSync(join(root, rel), text),
    rm: (rel) => rmSync(join(root, rel), { recursive: true, force: true }),
  };
}

export const STATFS_FIXTURE = fileURLToPath(new URL("../fixtures/statfs.json", import.meta.url));
/** Porta local fechada: garante que nenhum teste resolve nomes ou alcanca servicos reais. */
export const CLOSED = "http://127.0.0.1:9";

export function testConfig(root: string, extra: Record<string, string> = {}): Config {
  return loadConfig({
    HL_CONTROL_ROOT: root,
    HL_CONTROL_LABEL: "homelab-demo",
    HL_CONTROL_CACHE_TTL_SECONDS: "0",
    HL_CONTROL_STATFS_FIXTURE: STATFS_FIXTURE,
    HL_CONTROL_DOCKER_URL: CLOSED,
    HL_CONTROL_KUMA_URL: CLOSED,
    HL_CONTROL_TOKENS_FILE: writeTestTokens(root),
    ...extra,
  });
}

/** Data ISO com fuso -03:00, `hoursAgo` horas antes de agora. */
export function isoHoursAgo(hoursAgo: number, now = Date.now()): string {
  const d = new Date(now - hoursAgo * 3_600_000 - 3 * 3_600_000);
  return d.toISOString().replace(/\.\d{3}Z$/, "-03:00");
}
