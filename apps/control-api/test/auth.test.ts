import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app";
import { RateLimiter } from "../src/auth/rate-limit";
import { newToken, readTokenFile, TokenStore, TOKEN_RE } from "../src/auth/tokens";
import { runCli } from "../src/tokens-cli";
import { AUTH, isoHoursAgo, TEST_TOKEN, tempRoot, testConfig } from "./helpers";

const tmp = () => mkdtempSync(join(tmpdir(), "hl-auth-"));

async function cli(file: string, ...args: string[]) {
  const lines: string[] = [];
  const code = await runCli([file, ...args], (s) => lines.push(s));
  return { code, lines };
}

describe("tokens: geracao, hash e verificacao", () => {
  it("formato, entropia e hash (o token nunca e armazenado)", () => {
    const a = newToken();
    const b = newToken();
    expect(a.token).toMatch(TOKEN_RE);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).not.toContain(a.token.split("_")[2]);
  });

  it("CLI: create mostra o token uma vez e grava so o hash (0600); list nao expoe hash; revoke", async () => {
    const f = join(tmp(), "tokens.json");
    const c = await cli(f, "create", "wristops");
    expect(c.code).toBe(0);
    const token = c.lines.find((l) => TOKEN_RE.test(l))!;
    expect(token).toBeTruthy();
    const raw = readFileSync(f, "utf8");
    expect(raw).not.toContain(token);
    expect(raw).not.toContain(token.split("_")[2]);
    if (process.platform !== "win32") expect(statSync(f).mode & 0o777).toBe(0o600);

    const store = new TokenStore(f, 0);
    expect(await store.verify(`Bearer ${token}`)).toMatchObject({ name: "wristops", scope: "read" });

    const l = await cli(f, "list");
    expect(l.lines.join("\n")).not.toMatch(/[0-9a-f]{64}|hlc_/);
    expect(l.lines[0]).toContain("ativo");

    expect((await cli(f, "create", "wristops")).code).toBe(1); // nome ativo duplicado
    expect((await cli(f, "create", "nome;invalido")).code).toBe(2);

    const id = (await readTokenFile(f)).tokens[0]!.id;
    expect((await cli(f, "revoke", id)).code).toBe(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(await store.verify(`Bearer ${token}`)).toBeNull();
    expect((await cli(f, "list")).lines[0]).toContain("REVOGADO");
  });

  it("recusa ausente, malformado, segredo errado, id desconhecido e arquivo invalido (falha fechada)", async () => {
    const dir = tmp();
    const f = join(dir, "tokens.json");
    const c = await cli(f, "create", "painel");
    const token = c.lines.find((l) => TOKEN_RE.test(l))!;
    const store = new TokenStore(f, 0);
    const wrongSecret = token.slice(0, -4) + (token.endsWith("AAAA") ? "BBBB" : "AAAA");
    for (const h of [undefined, "", "Bearer", `Basic ${token}`, `Bearer ${token} x`, `Bearer ${wrongSecret}`, `Bearer hlc_ffffffff_${"A".repeat(43)}`, `bearer ${token}`]) {
      expect(await store.verify(h), String(h)).toBeNull();
    }
    writeFileSync(f, "{ corrompido");
    await new Promise((r) => setTimeout(r, 20));
    expect(await new TokenStore(f, 0).verify(`Bearer ${token}`)).toBeNull();
    expect(await new TokenStore(null, 0).verify(`Bearer ${token}`)).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });

  it("requisicoes simultaneas na primeira carga sao todas aceitas (sem corrida)", async () => {
    const f = join(tmp(), "tokens.json");
    const token = (await cli(f, "create", "painel")).lines.find((l) => TOKEN_RE.test(l))!;
    const store = new TokenStore(f, 2000);
    const results = await Promise.all(Array.from({ length: 6 }, () => store.verify(`Bearer ${token}`)));
    expect(results.every((r) => r?.name === "painel")).toBe(true);
  });

  it("CLI serializada: criacoes e revogacoes simultaneas nao se perdem", async () => {
    const f = join(tmp(), "tokens.json");
    const created = await Promise.all(Array.from({ length: 12 }, (_, i) => cli(f, "create", `cliente-${i}`)));
    expect(created.every((c) => c.code === 0)).toBe(true);
    const ids = (await readTokenFile(f)).tokens.map((t) => t.id);
    expect(new Set(ids).size).toBe(12);
    const extra = Array.from({ length: 6 }, (_, i) => cli(f, "create", `novo-${i}`));
    const revokes = ids.slice(0, 6).map((id) => cli(f, "revoke", id));
    await Promise.all([...extra, ...revokes]);
    const after = (await readTokenFile(f)).tokens;
    expect(after).toHaveLength(18);
    expect(after.filter((t) => t.revokedAt !== null).map((t) => t.id).sort()).toEqual(ids.slice(0, 6).sort());
  });

  it("substituicao atomica do arquivo e sempre percebida (inode novo)", async () => {
    const dir = tmp();
    const f = join(dir, "tokens.json");
    const token = (await cli(f, "create", "a")).lines.find((l) => TOKEN_RE.test(l))!;
    const store = new TokenStore(f, 0);
    expect(await store.verify(`Bearer ${token}`)).not.toBeNull();
    const id = (await readTokenFile(f)).tokens[0]!.id;
    await cli(f, "revoke", id); // grava via temporario + rename, imediatamente
    expect(await store.verify(`Bearer ${token}`)).toBeNull();
  });

  it("rate limiter: janela fixa, Retry-After e liberacao", () => {
    let t = 0;
    const rl = new RateLimiter(2, 60_000, () => t);
    expect(rl.hit("a")).toBeNull();
    expect(rl.hit("a")).toBeNull();
    expect(rl.hit("a")).toBe(60);
    expect(rl.blocked("a")).toBe(true);
    expect(rl.hit("b")).toBeNull();
    t = 60_000;
    expect(rl.hit("a")).toBeNull();
  });
});

describe("API autenticada", () => {
  let t: ReturnType<typeof tempRoot>;
  let app: FastifyInstance;
  let logs: string;
  const DATA = ["/api/v1/summary", "/api/v1/host", "/api/v1/backup", "/api/v1/containers", "/api/v1/monitors"];

  const build = (extra: Record<string, string> = {}) => {
    logs = "";
    const stream = new Writable({ write: (c, _e, cb) => ((logs += String(c)), cb()) });
    app = buildApp(testConfig(t.root, extra), { logger: { level: "info", stream } as object });
    return app;
  };

  beforeEach(() => {
    t = tempRoot();
    t.write("var/backups/homelab-backup.status", `ok ${isoHoursAgo(2)} snapshot=0a1b2c3d repo=32M\n`);
    t.write("var/backups/homelab-restore-test.status", `ok ${isoHoursAgo(48)} itens=5 dbs_ok\n`);
  });
  afterEach(async () => {
    await app?.close();
    t.cleanup();
  });

  it("autorizado: os cinco endpoints de dados respondem 200 com token valido", async () => {
    build();
    for (const url of DATA) expect((await app.inject({ url, headers: AUTH })).statusCode, url).toBe(200);
  });

  it("nao autorizado: sem token, token invalido ou de outro esquema = 401 identico, sem dados", async () => {
    build({ HL_CONTROL_AUTH_FAILURES_PER_MIN: "100" });
    const bodies = new Set<string>();
    for (const headers of [{}, { authorization: "Bearer hlc_0123abcd_" + "B".repeat(43) }, { authorization: `Basic ${TEST_TOKEN}` }, { authorization: "Bearer lixo" }]) {
      for (const url of DATA) {
        const r = await app.inject({ url, headers });
        expect(r.statusCode).toBe(401);
        expect(r.headers["www-authenticate"]).toBe('Bearer realm="homelab-control"');
        expect(r.body).not.toContain('"data"');
        bodies.add(r.body);
      }
    }
    expect(bodies.size).toBe(1); // nenhuma diferenca que sirva de oraculo
  });

  it("revogado: deixa de funcionar sem reiniciar a API", async () => {
    build();
    expect((await app.inject({ url: "/api/v1/host", headers: AUTH })).statusCode).toBe(200);
    const f = join(t.root, "tokens.json");
    const d = JSON.parse(readFileSync(f, "utf8"));
    d.tokens[0].revokedAt = "2026-12-01T01:00:00Z";
    await new Promise((r) => setTimeout(r, 30));
    writeFileSync(f, JSON.stringify(d));
    await new Promise((r) => setTimeout(r, 2100)); // releitura do arquivo (~2 s)
    expect((await app.inject({ url: "/api/v1/host", headers: AUTH })).statusCode).toBe(401);
  });

  it("publicos: /api/health (Kuma) sem token; nao ha rota de dados sem autenticacao", async () => {
    build();
    expect((await app.inject("/api/health")).statusCode).toBe(200);
    for (const url of ["/api/v1/host?x=1", "/api/v1/host/", "/API/V1/HOST", "/api//v1/host", "/api/v1/../v1/host"]) {
      const r = await app.inject({ url });
      expect([401, 404], url).toContain(r.statusCode);
      expect(r.body).not.toContain('"data"');
    }
  });

  it("escrita continua inexistente, mesmo com token", async () => {
    build();
    for (const method of ["POST", "PUT", "DELETE"] as const) expect((await app.inject({ method, url: "/api/v1/host", headers: AUTH })).statusCode).toBe(404);
  });

  it("rate limit por token: 429 com Retry-After", async () => {
    build({ HL_CONTROL_RATE_LIMIT_PER_MIN: "10" });
    for (let i = 0; i < 10; i++) expect((await app.inject({ url: "/api/health" })).statusCode).toBe(200);
    for (let i = 0; i < 10; i++) expect((await app.inject({ url: "/api/v1/host", headers: AUTH })).statusCode).toBe(200);
    const r = await app.inject({ url: "/api/v1/host", headers: AUTH });
    expect(r.statusCode).toBe(429);
    expect(Number(r.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("tentativas invalidas recebem 429 apos o limite, mas NAO bloqueiam um token valido", async () => {
    build({ HL_CONTROL_AUTH_FAILURES_PER_MIN: "3" });
    for (let i = 0; i < 3; i++) expect((await app.inject({ url: "/api/v1/host" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/v1/host" })).statusCode).toBe(429);
    expect((await app.inject({ url: "/api/v1/host", headers: AUTH })).statusCode).toBe(200);
  });

  it("healthcheck fica fora de autenticacao e de limites", async () => {
    build({ HL_CONTROL_RATE_LIMIT_PER_MIN: "10", HL_CONTROL_AUTH_FAILURES_PER_MIN: "1" });
    for (let i = 0; i < 3; i++) await app.inject({ url: "/api/v1/host" });
    for (let i = 0; i < 30; i++) expect((await app.inject({ url: "/api/health" })).statusCode).toBe(200);
  });

  it("origem real so via gateway confiavel; X-Forwarded-For de outro remetente e ignorado", async () => {
    build({ HL_CONTROL_TRUSTED_PROXY: "10.88.0.2", HL_CONTROL_AUTH_FAILURES_PER_MIN: "2" });
    const via = (client: string, remote = "10.88.0.2") => app.inject({ url: "/api/v1/host", remoteAddress: remote, headers: { "x-forwarded-for": client } });
    // Atras do gateway: cada cliente tem seu proprio contador.
    expect((await via("192.0.2.10")).statusCode).toBe(401);
    expect((await via("192.0.2.10")).statusCode).toBe(401);
    expect((await via("192.0.2.10")).statusCode).toBe(429);
    expect((await via("192.0.2.20")).statusCode).toBe(401);
    // Remetente nao confiavel: o cabecalho forjado nao cria origens novas (contador do proprio IP).
    expect((await via("198.51.100.1", "10.88.0.9")).statusCode).toBe(401);
    expect((await via("198.51.100.2", "10.88.0.9")).statusCode).toBe(401);
    expect((await via("198.51.100.3", "10.88.0.9")).statusCode).toBe(429);
  });

  it("o token nunca aparece nos logs (nem em acesso negado)", async () => {
    build();
    await app.inject({ url: "/api/v1/host", headers: AUTH });
    await app.inject({ url: "/api/v1/host", headers: { authorization: `Bearer ${TEST_TOKEN.slice(0, -1)}B` } });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs).not.toContain(TEST_TOKEN);
    expect(logs).not.toContain("A".repeat(43));
    expect(logs).toContain('"token":"0123abcd"'); // so o id publico
  });
});
