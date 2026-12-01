# ADR-010 — Transporte criptografado: TLS no control-gateway com CA privada

**Data:** 01/12/2026 · **Estado:** Aceita como **direção técnica futura**. A implantação do HTTPS e a abertura na LAN ficam **adiadas** até a conectividade dos dispositivos móveis ser resolvida. Até lá, o acesso é só pelo túnel SSH.

## Contexto
- O M4.5 introduziu tokens Bearer. Pela ADR-008, um token não pode trafegar em HTTP aberto, então TLS é pré-requisito de qualquer acesso que não seja o túnel SSH.
- **Rede atual:** a rede do ICS (sub-rede privada do PC) contém só o PC e o Wyse. Não há domínio público nem exposição à internet, então um certificado público (ACME/Let's Encrypt) não é viável sem DNS público.
- **WristOps:** o relógio/celular não está na rede do ICS. Alcançar o Wyse a partir dele exige uma decisão de rede própria (por exemplo, o Wyse na rede doméstica ou uma VPN). Isso fica fora deste ADR.
- **Recursos:** o Wyse tem CPU fraco e o teto é de cerca de 2 GiB para contêineres. O `control-gateway` (nginx sem privilégios, cerca de 5–14 MiB) já existe.

## Opções

| Opção | Custo | Avaliação |
|---|---|---|
| Túnel SSH (atual) | zero | Criptografado e bom para administração; inviável para o WristOps |
| **TLS no `control-gateway` + CA privada** | zero serviço novo; poucos KB de certificados | **Escolhida**: o mais leve; o cliente valida o certificado contra a CA do HomeLab |
| Caddy com CA interna automática | +1 contêiner (~30–40 MiB) | Renovação automática, mas duplica o papel do gateway |
| WireGuard/Tailscale | novo serviço e chaves | Resolve alcance externo; reavaliar quando o WristOps precisar sair da LAN |

## Decisão (proposta)
1. **CA privada do HomeLab:**
   - ECDSA P-256, gerada com `openssl`;
   - a chave da CA fica **fora do servidor** (cópia protegida pela pessoa, como a chave de recuperação), e o Wyse recebe só o certificado folha e a chave dele.
2. **Certificado folha:**
   - SAN = IP do Wyse na LAN e nome local;
   - validade de 1 ano;
   - renovação manual documentada.

   **Não** se cria tarefa agendada no Windows (ADR-009).
3. **nginx (`control-gateway`):**
   - escuta `8443 ssl` (TLS 1.2/1.3, só cifras modernas);
   - certificado e chave montados `:ro`, a chave com `0600`;
   - `8088` (HTTP) continua **só em 127.0.0.1**, para o túnel SSH e o Kuma pela rede `monitoring`.
4. **Exposição na LAN, numa etapa futura e autorizada:**
   - **apenas `8443`** entra em `DOCKER_LAN_TCP`, via `homelab-apply` com guard;
   - tokens só por HTTPS.
5. **Clientes (painel no navegador, WristOps):**
   - confiam na CA do HomeLab (instalada no dispositivo ou fixada no app);
   - **validação de certificado nunca é desabilitada**;
   - o WristOps deve fixar a CA (ou a chave pública do certificado) e rejeitar qualquer outro emissor.

## Consequências
- Nenhum serviço novo e nenhum custo de memória relevante.
- A renovação anual é manual, e o painel/Kuma podem alertar a proximidade do vencimento numa etapa futura.
- A distribuição da CA aos dispositivos é um passo manual e único por cliente.
- O alcance do WristOps fora da rede do ICS continua pendente de decisão de rede.
