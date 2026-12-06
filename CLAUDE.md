# District Zero Dashboard · instruções para a Claude

Dashboard web para administrar um servidor dedicado de Project Zomboid (Build 42) que roda em
Docker numa VPS. Repositório **público**.

## Como trabalhar
- Responda sempre em **português (pt-BR)**, de forma simples, explicando cada passo: a mantenedora
  quer entender as decisões, não só recebê-las.
- Quando houver uma escolha a fazer, dê uma recomendação clara com o motivo.

## Leia antes de agir
1. [`docs/backlog.md`](docs/backlog.md): o rascunho da quebra de tarefas e os próximos passos.
2. [`docs/architecture.md`](docs/architecture.md) e os ADRs em [`docs/adr/`](docs/adr/).
3. [`docs/folder-structure.md`](docs/folder-structure.md): onde cada coisa fica.
4. [`docs/prd-dashboard.md`](docs/prd-dashboard.md): o que o produto faz e por quê.

O design está num projeto do Claude Design (link com a mantenedora). A página "Specs React + TS"
define tokens, componentes, máquina de estados e rotas.

## Estado atual (2026-12-06)
- PRD, arquitetura e ADRs 0001 a 0012 aceitos (o 0009 foi substituído pelo 0010).
- Design pronto.
- **Backlog em rascunho, aguardando revisão.** Nada de issue antes da aprovação.
- Próximo passo: revisar o backlog → criar labels, milestones, Project e issues → começar a F0.

## Idiomas
- Interface e documentação (README, CONTRIBUTING, PRD, arquitetura, ADRs, backlog, issues) em
  **português**.
- Código, comentários no código, nomes de branch e mensagens de commit em **inglês**.
- Commits em **Conventional Commits**: `tipo: descrição curta` (feat, fix, docs, chore, refactor,
  test, ci, build, style, perf).

## Git e GitHub ([ADR-0012](docs/adr/0012-branches-and-releases.md))
- Toda mudança, inclusive documentação, entra por **PR para a `develop`**, revisado no GitHub.
- A `main` só recebe o **PR de release** vindo da `develop`.
- Nunca fazer push direto na `main` ou na `develop`, nem pedir exceção nas proteções.
- Commit, push, PR e issue **só quando a mantenedora pedir**. Issues sempre em português, e só
  depois de ela aprovar os rascunhos.

## Segurança (repositório público)
- Nunca colocar no Git: segredos, senhas, tokens, chaves, IP ou hostname da VPS, arquivos reais de
  configuração do servidor, nomes reais de jogadores ou dados pessoais.
- Arquivos de teste são sintéticos ou reduzidos e revisados.
- Nada que mude a VPS acontece sem um "sim" explícito (tarefas marcadas com 🔧 no backlog).
- Uma sessão na nuvem não tem acesso SSH à VPS: tarefas na VPS são feitas numa sessão local.
