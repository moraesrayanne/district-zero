<!--
PR de release: develop → main, com merge commit (ADR-0012).
Título: "chore: release vX.Y.Z". Para usar este modelo, abra o PR com ?template=release.md no fim do link.
-->

## Release vX.Y.Z

|                             |             |
| --------------------------- | ----------- |
| Versão anterior em produção | vX.Y.Z      |
| Candidato validado          | vX.Y.Z-rc.N |

## O que entra

<!-- Um item por PR mergeado na develop desde a última release. -->

**Novidades**

- feat: … (#)

**Correções**

- fix: … (#)

**Outros**

- docs / chore / ci / refactor: … (#)

## Validação

**CI e local**

- [ ] CI verde na develop
- [ ] Testado localmente com o simulador

**Janela de validação na VPS (ADR-0010)**
<!-- Só se a release grava arquivos ou mexe na energia. -->

- [ ] Backup feito na hora (restic) e cópia do banco do dashboard (`sqlite3 .backup`)
- [ ] Candidato `vX.Y.Z-rc.N` rodando na VPS
- [ ] Checklist do ADR-0010 cumprido: <!-- resultado resumido -->
- [ ] VPS de volta à tag de produção depois do teste

## Riscos

| Área                                 | Impacto |
| ------------------------------------ | ------- |
| Migrações do banco (só acrescentam?) |         |
| Mudanças nos arquivos do servidor    |         |
| Ação manual na VPS                   |         |

## Plano de volta

> [!IMPORTANT]
> Se algo der errado em produção, volte primeiro e investigue depois.

Passo a passo: `docs/runbook/release.md`, seção "Voltar atrás".

1. `git checkout vX.Y.Z` (a versão anterior) e `DZ_VERSION=vX.Y.Z docker compose -f deploy/compose.yaml up -d --wait`.
2. Se a nova versão aplicou uma migração, a API anterior recusa o banco: restaurar a cópia feita com `sqlite3 .backup`.
3. Se arquivos do jogo tiverem problema: restaurar o backup da janela de validação.

## Depois do merge

- [ ] Tag `vX.Y.Z` na main
- [ ] GitHub Release com as notas
- [ ] No Project, mover os itens desta release de "Na develop" para "Lançado"
- [ ] Publicação na VPS a partir da tag (com o "sim" da mantenedora)
- [ ] Conferência rápida em produção: login, Painel, ligar e desligar
