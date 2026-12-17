Resultados do backup, sintéticos, no formato de `docs/runbook/backup-integration.md`. Cada arquivo é
um exemplo do `run/backup-result.json`: `success.json` também é copiado para `.dev-data/run/` pelo
`dev:prepare`. `invalid-broken.txt` não é JSON de propósito (o Prettier recusaria um `.json` assim). Os `invalid-*` devem ser recusados; `future-fields.json` traz um campo que a versão 1
ainda não conhece e deve ser aceito.

## `history/`

Exemplos do `run/backup-history.jsonl`, o histórico das execuções terminadas (uma linha JSON por
execução; formato na seção "Histórico das execuções" de `docs/runbook/backup-integration.md`).
Tudo sintético: ids de snapshot e tamanhos inventados.

| Arquivo                            | O que mostra                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `valid.jsonl`                      | Sucesso, falha (`lock_timeout`) e sucesso, em ordem                                                     |
| `removed-and-manual.jsonl`         | Uma execução com `removed: true` e uma com `origin: "manual"`                                           |
| `truncated-last-line.jsonl`        | A última linha cortada no meio, sem quebra de linha final: o leitor a descarta                          |
| `invalid-line-in-the-middle.jsonl` | Uma linha que não é JSON no meio: o leitor a ignora e lê as outras                                      |
| `empty.jsonl`                      | Arquivo vazio: nenhuma execução                                                                         |
| `future-fields.jsonl`              | Campo que a versão 1 não conhece e motivo de falha novo (`disk_full`): aceitos, o motivo vira `unknown` |
| `different-version.jsonl`          | Uma linha com `version: 2`: o leitor a ignora, como o arquivo de resultado faz                          |
| `repeated-start.jsonl`             | O mesmo `startedAt` duas vezes (uma reescrita): vale a última linha                                     |
