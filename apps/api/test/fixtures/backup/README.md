Resultados do backup, sintéticos, no formato de `docs/runbook/backup-integration.md`. Cada arquivo é
um exemplo do `run/backup-result.json`: `success.json` também é copiado para `.dev-data/run/` pelo
`dev:prepare`. `invalid-broken.txt` não é JSON de propósito (o Prettier recusaria um `.json` assim). Os `invalid-*` devem ser recusados; `future-fields.json` traz um campo que a versão 1
ainda não conhece e deve ser aceito.
