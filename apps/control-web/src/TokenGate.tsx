import { useState, type FormEvent } from "react";
import { setToken, TOKEN_FORMAT } from "./api";
import { IconShield } from "./icons";

/** Entrada do token de leitura (mesmo estilo do painel). O token nao e exibido nem registrado. */
export function TokenGate({ onSubmit, rejected }: { onSubmit: () => void; rejected: boolean }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const t = value.trim();
    if (!TOKEN_FORMAT.test(t)) {
      setError("Formato inválido. O token começa com hlc_.");
      return;
    }
    setToken(t);
    setValue("");
    setError(null);
    onSubmit();
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-[radial-gradient(1200px_600px_at_10%_-10%,rgba(91,141,239,0.10),transparent)] px-4">
      <form
        onSubmit={submit}
        data-testid="token-gate"
        className="w-full max-w-sm rounded-xl border border-ink-700/80 bg-ink-900/80 p-6 shadow-[0_1px_0_0_rgba(255,255,255,0.03)_inset]"
      >
        <div className="mb-5 flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-lg bg-accent-soft text-accent ring-1 ring-accent/30">
            <IconShield />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-ink-100">HomeLab Control</h1>
            <p className="text-xs text-ink-400">Acesso somente leitura</p>
          </div>
        </div>
        <label htmlFor="token" className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-ink-400">
          Token de acesso
        </label>
        <input
          id="token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full rounded-lg bg-ink-850 px-3 py-2 font-mono text-sm text-ink-100 ring-1 ring-ink-700 outline-none placeholder:text-ink-400 focus:ring-accent"
          placeholder="hlc_…"
        />
        {(error || rejected) && (
          <p className="mt-2 text-xs text-warn" data-testid="token-error">
            {error ?? "Token ausente, recusado ou revogado."}
          </p>
        )}
        <button
          type="submit"
          className="mt-4 w-full rounded-lg bg-accent/90 px-3 py-2 text-sm font-medium text-ink-950 transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          Entrar
        </button>
        <p className="mt-4 text-[11px] leading-relaxed text-ink-400">
          O token fica apenas nesta aba e é descartado ao fechá-la. Peça um token ao administrador (comando <span className="font-mono">tokens create</span>).
        </p>
      </form>
    </div>
  );
}
