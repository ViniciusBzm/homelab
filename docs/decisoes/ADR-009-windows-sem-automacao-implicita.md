# ADR-009 — Windows sem automação implícita; cópia externa do backup só sob demanda

**Data:** 30/11/2026 · **Estado:** Aceita (decisão da pessoa)

## Contexto
O inventário só de leitura do PC Windows, em 30/11/2026, encontrou duas automações do HomeLab.

**1. Tarefa `\HomeLab\HomeLab Backup Pull`**
- Roda com o usuário da pessoa, todo dia às 12:00 e 10 min depois do logon.
- Executa um PowerShell que, mesmo com a janela oculta, pode piscar na área de trabalho.
- Estava **desabilitada** desde 28/11. A última execução foi interrompida (`0xC000013A`).
- A última cópia bem-sucedida foi em 27/11/2026 (geração `cc29ef0f`).

**2. Tarefa `\HomeLab\HomeLab ICS Watchdog`**
- Roda como SYSTEM, no boot e a cada 5 min, sem janela visível.
- Junto com o serviço ICS (automático) e a chave `EnableRebootPersistConnection = 1`, garante a internet do Wyse.

Não foram encontrados túneis SSH, servidores de desenvolvimento ou entradas de inicialização do HomeLab ativos.

A pessoa não quer processos executando automaticamente nem janelas abrindo de forma inesperada no Windows.

## Decisão
1. **Cópia externa do backup somente sob demanda:**
   - a tarefa `HomeLab Backup Pull` **permanece desabilitada**, sem ser excluída;
   - a cópia é executada **apenas quando a pessoa pedir**, manualmente;
   - script e módulo continuam em `%USERPROFILE%\.homelab\`;
   - as cópias existentes em `%USERPROFILE%\HomeLab-Backups\` são preservadas, incluindo `restic.validado-20261127-de8aeee0`.
2. **ICS e Watchdog mantidos provisoriamente,** porque o Wyse ainda depende do compartilhamento de internet do PC. A revisão fica para quando a topologia de rede mudar.
3. **Nenhuma automação nova no Windows sem autorização explícita da pessoa:** isso inclui tarefas agendadas, serviços, processos persistentes, entradas de inicialização e túneis SSH permanentes. Processos auxiliares de uma sessão de trabalho (servidor de desenvolvimento, túnel para o painel) são temporários e encerrados ao fim da sessão.

## Execução manual da cópia externa (quando solicitada)
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.homelab\pull-homelab-backup.ps1"
```
Resultado em `%USERPROFILE%\HomeLab-Backups\pull.log`. A cópia confere o manifesto do export antes de substituir a anterior.

## Consequências
- **Fim das janelas inesperadas:** o PowerShell não pisca mais ao meio-dia nem depois do logon.
- **A cópia externa envelhece entre as solicitações.** O backup diário no Wyse (03:30) e o teste mensal de restauração continuam automáticos *no servidor*. Recomenda-se pedir a cópia externa pelo menos uma vez por semana e depois de mudanças importantes.
- **Monitoramento:** o painel e o Kuma não acompanham a idade da cópia externa; ela fica sob responsabilidade da pessoa.
