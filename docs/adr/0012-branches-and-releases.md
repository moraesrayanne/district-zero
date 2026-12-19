# ADR-0012: Fluxo de branches, revisão e releases

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

O PRD (§12) pede a `main` protegida, verificações obrigatórias em todo PR e publicação manual a
partir da `main`. Os mantenedores definiram o fluxo:

- todo trabalho entra por **PR para a `develop`**, revisado no GitHub antes do merge;
- a `develop` é onde tudo é testado ao máximo;
- quando estiver tudo certo, abre-se uma **release para a `main`**;
- **documentação também entra por PR**;
- **ninguém tem exceção** nas proteções, nem quem administra o repositório.

## Decisão

### Branches

```
feat/…  fix/…  docs/…  chore/…  test/…  refactor/…  ci/…
        │  PR (squash)
        ▼
     develop ─────────── integração e testes
        │  PR de release (merge commit)
        ▼
       main ──────────── só versões aprovadas; tag vX.Y.Z; publicação manual
```

| Branch                                  | Recebe                                | Como                                                                                         |
| --------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------- |
| `feat/*`, `fix/*`, `docs/*`, `chore/*`… | commits do trabalho                   | criada a partir da `develop`                                                                 |
| `develop`                               | PRs das branches de trabalho          | **squash**: um commit por PR, com o título do PR em Conventional Commits                     |
| `main`                                  | só o PR de release vindo da `develop` | **merge commit**, para a `main` e a `develop` não divergirem                                 |
| `hotfix/*`                              | correção urgente                      | criada a partir da `main`, PR para a `main`, e depois a `main` volta para a `develop` por PR |

- A **branch padrão** do repositório é a `develop`, para que todo PR aponte para ela sem esforço.
- Nomes de branch em inglês e curtos: `feat/login-totp`, `docs/backlog`.

### Commits e PRs

- **Conventional Commits em inglês** (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`,
  `ci:`, `build:`, `style:`, `perf:`), conferidos pelo commitlint no hook local e no CI (título do
  PR, porque é ele que vira o commit no squash).
- Todo PR usa o modelo do repositório (`.github/pull_request_template.md`): resumo, contexto,
  o que mudou, decisões, telas, como testar, riscos e checklist. O PR de release usa
  `.github/PULL_REQUEST_TEMPLATE/release.md`, com validação, plano de volta e passos depois do merge.
- Revisão no GitHub antes de todo merge.

### Proteções (rulesets do GitHub), iguais na `main` e na `develop`

- PR obrigatório; sem push direto, sem force push, sem apagar a branch.
- Verificações do CI obrigatórias e atualizadas com a branch de destino.
- Conversas do PR resolvidas antes do merge.
- **Lista de exceções vazia**: nem a administração do repositório passa por cima.
- Na `main`, só o merge commit é permitido; na `develop`, só o squash.
- **Aprovações obrigatórias: 0 por enquanto.** O GitHub não deixa quem abriu o PR aprová-lo, então
  exigir uma aprovação bloquearia todo PR enquanto houver uma única pessoa desenvolvendo. A revisão
  acontece no próprio PR, e o número sobe para 1 quando houver uma segunda pessoa revisando.

### CI

- Roda em todo PR para a `develop` e para a `main`: `yarn install --immutable`, lint, typecheck,
  testes, build e gitleaks (os testes E2E foram adiados: ADR-0013).
- Um job final, sempre executado, resume o resultado e é a verificação obrigatória. Assim, um PR
  só de documentação pode pular os jobs pesados sem ficar travado esperando uma verificação que
  não rodou.

### Releases

- Versões em SemVer, começando em `0.1.0`; o MVP (F1) fecha a `1.0.0`.
- O PR de release (`develop` → `main`) tem o título `chore: release vX.Y.Z` e lista o que entra.
- Depois do merge: tag `vX.Y.Z` e uma GitHub Release com as notas (geradas a partir dos PRs).
- A publicação na VPS é manual e sempre de uma tag (`git checkout vX.Y.Z` +
  `docker compose up -d --build`), nunca de uma branch solta.

### Testes antes da `main`

"Testar ao máximo na `develop`" acontece em três lugares:

1. **CI** em cada PR (unidade, integração e telas com a API simulada; E2E adiado, ADR-0013).
2. **Local**, com a `develop` rodando com o simulador.
3. **Janela de validação** (ADR-0010), para o que grava arquivos ou mexe na energia: a VPS roda
   temporariamente um **candidato a release** (a `develop` num commit marcado como `vX.Y.Z-rc.N`),
   com backup feito na hora. Se passar, abre-se o PR de release e a VPS volta a rodar a tag final
   da `main`. Se falhar, a VPS volta para a tag anterior.

Como a janela roda código que ainda não está na `main`, duas regras protegem a volta atrás:

- antes de subir o candidato, uma cópia consistente do banco do dashboard (`sqlite3 .backup`);
- migrações do banco só **acrescentam** (colunas e tabelas novas), nunca removem ou renomeiam
  dentro da mesma release, para limitar o que se perde e facilitar a restauração. Mesmo assim, a
  API recusa subir com um banco que tem uma migração que ela não conhece (E1-04): voltar para a tag
  anterior depois de uma migração **restaura a cópia do banco** feita antes da publicação. O que se
  perde são as sessões e a Atividade desde a cópia (e contas criadas depois dela). O passo a passo
  está em [`docs/runbook/release.md`](../runbook/release.md), seção "Voltar atrás".

## Opções consideradas

### Opção A: `develop` + `main` com releases (escolhida)

**Prós:** a `main` só tem o que foi validado; histórico claro de versões; casa com a publicação
manual.
**Contras:** um passo a mais (o PR de release); hotfix precisa voltar para a `develop`.

### Opção B: só `main` (trunk-based)

**Prós:** mais simples.
**Contras:** tudo o que entra na `main` vira candidato a produção na hora; não há onde acumular e
testar várias mudanças antes de publicar.

### Opção C: Git Flow completo (branches `release/*` dedicadas)

**Prós:** muito estruturado.
**Contras:** cerimônia demais para uma equipe pequena; o PR direto `develop` → `main` resolve.

## Consequências

- Fica mais fácil: saber o que está em produção (a última tag); voltar atrás (a tag anterior).
- Fica mais difícil: documentação leva um PR, mesmo pequeno.
- Rever: aprovações obrigatórias, quando houver outra pessoa revisando.

## Itens de ação

1. [ ] Criar a `develop` e torná-la a branch padrão.
2. [ ] Configurar os rulesets da `main` e da `develop`, sem exceções.
3. [x] Modelos de PR (normal e de release).
4. [x] Commitlint e o job de resumo do CI.
5. [ ] Documentar o fluxo no `CONTRIBUTING.md`.
