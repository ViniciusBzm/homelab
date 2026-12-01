import { join, resolve } from "node:path";
import { z } from "zod";

const EnvSchema = z.object({
  HL_CONTROL_HOST: z.string().min(1).default("127.0.0.1"),
  HL_CONTROL_PORT: z.coerce.number().int().min(1).max(65535).default(8088),
  /** Prefixo dos caminhos lidos (permite fixtures). Em producao: "/". */
  HL_CONTROL_ROOT: z.string().min(1).default("/"),
  HL_CONTROL_LABEL: z.string().regex(/^[A-Za-z0-9 ._-]{1,64}$/).optional(),
  /** Caminho medido com statfs (um arquivo montado do / do host). Padrao: status do backup. */
  HL_CONTROL_DISK_PATH: z.string().min(1).optional(),
  /** Somente fixtures: JSON {blocks,bavail,bsize} usado no lugar do statfs real. */
  HL_CONTROL_STATFS_FIXTURE: z.string().min(1).optional(),
  HL_CONTROL_DOCKER_URL: z.string().url().regex(/^http:\/\//).default("http://socket-proxy:2375"),
  HL_CONTROL_KUMA_URL: z.string().url().regex(/^http:\/\//).default("http://uptime-kuma:3001"),
  /** Arquivo com a chave de API do Kuma (fora do Git). Ausente = fonte "monitors" nao configurada. */
  HL_CONTROL_KUMA_API_KEY_FILE: z.string().min(1).optional(),
  /** Lista dos monitores esperados (um por linha). Ausentes no /metrics = estado nao confirmado. */
  HL_CONTROL_EXPECTED_MONITORS_FILE: z.string().min(1).optional(),
  /** Arquivo de tokens (so hashes). Sem arquivo valido, NENHUM acesso a /api/v1 (falha fechada). */
  HL_CONTROL_TOKENS_FILE: z.string().min(1).optional(),
  /** Requisicoes por minuto por token (o painel usa ~24/min). */
  HL_CONTROL_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(10).max(10_000).default(120),
  /** Falhas de autenticacao por minuto por origem antes de responder 429. */
  HL_CONTROL_AUTH_FAILURES_PER_MIN: z.coerce.number().int().min(1).max(1000).default(10),
  /** IP (ou lista) do proxy confiavel para X-Forwarded-For. Em producao: o IP fixo do control-gateway. */
  HL_CONTROL_TRUSTED_PROXY: z.string().regex(/^[0-9a-fA-F.:/,]{2,200}$/).optional(),
  /** Diretorio do front-end compilado (apps/control-web/dist). Ausente = so a API. */
  HL_CONTROL_WEB_DIR: z.string().min(1).optional(),
  HL_CONTROL_BACKUP_MAX_AGE_HOURS: z.coerce.number().positive().default(26),
  HL_CONTROL_RESTORE_MAX_AGE_DAYS: z.coerce.number().positive().default(35),
  HL_CONTROL_CACHE_TTL_SECONDS: z.coerce.number().min(0).max(300).default(10),
  HL_CONTROL_SOURCE_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(3000),
});

export type Config = {
  host: string;
  port: number;
  label: string | null;
  backupMaxAgeMs: number;
  restoreMaxAgeMs: number;
  cacheTtlMs: number;
  sourceTimeoutMs: number;
  dockerUrl: string;
  kumaUrl: string;
  kumaApiKeyFile: string | null;
  expectedMonitorsFile: string | null;
  tokensFile: string | null;
  rateLimitPerMin: number;
  authFailuresPerMin: number;
  trustedProxy: string | null;
  statfsFixture: string | null;
  webDir: string | null;
  paths: {
    loadavg: string;
    meminfo: string;
    uptime: string;
    stat: string;
    hwmon: string;
    backupStatus: string;
    restoreStatus: string;
    disk: string;
  };
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = EnvSchema.parse(env);
  const r = (...p: string[]) => join(e.HL_CONTROL_ROOT, ...p);
  const backupStatus = r("var", "backups", "homelab-backup.status");
  return {
    host: e.HL_CONTROL_HOST,
    port: e.HL_CONTROL_PORT,
    label: e.HL_CONTROL_LABEL ?? null,
    backupMaxAgeMs: e.HL_CONTROL_BACKUP_MAX_AGE_HOURS * 3_600_000,
    restoreMaxAgeMs: e.HL_CONTROL_RESTORE_MAX_AGE_DAYS * 86_400_000,
    cacheTtlMs: e.HL_CONTROL_CACHE_TTL_SECONDS * 1000,
    sourceTimeoutMs: e.HL_CONTROL_SOURCE_TIMEOUT_MS,
    dockerUrl: e.HL_CONTROL_DOCKER_URL,
    kumaUrl: e.HL_CONTROL_KUMA_URL,
    kumaApiKeyFile: e.HL_CONTROL_KUMA_API_KEY_FILE ?? null,
    expectedMonitorsFile: e.HL_CONTROL_EXPECTED_MONITORS_FILE ?? null,
    tokensFile: e.HL_CONTROL_TOKENS_FILE ?? null,
    rateLimitPerMin: e.HL_CONTROL_RATE_LIMIT_PER_MIN,
    authFailuresPerMin: e.HL_CONTROL_AUTH_FAILURES_PER_MIN,
    trustedProxy: e.HL_CONTROL_TRUSTED_PROXY ?? null,
    statfsFixture: e.HL_CONTROL_STATFS_FIXTURE ?? null,
    webDir: e.HL_CONTROL_WEB_DIR ? resolve(e.HL_CONTROL_WEB_DIR) : null,
    paths: {
      loadavg: r("proc", "loadavg"),
      meminfo: r("proc", "meminfo"),
      uptime: r("proc", "uptime"),
      stat: r("proc", "stat"),
      hwmon: r("sys", "class", "hwmon"),
      backupStatus,
      restoreStatus: r("var", "backups", "homelab-restore-test.status"),
      disk: e.HL_CONTROL_DISK_PATH ?? backupStatus,
    },
  };
}
