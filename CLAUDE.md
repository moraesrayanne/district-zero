# District Zero Dashboard · instruções para a Claude

Dashboard web para administrar um servidor dedicado de Project Zomboid (Build 42) que roda em
Docker numa VPS. Repositório **público**.

## Como trabalhar
- Responda sempre em **português (pt-BR)**, de forma simples, explicando cada passo: a mantenedora
  quer entender as decisões, não só recebê-las.
- Quando houver uma escolha a fazer, dê uma recomendação clara com o motivo.

## Leia antes de agir
1. [`docs/backlog.md`](docs/backlog.md): a quebra de tarefas aprovada e os próximos passos.
   Para escrever issues, siga o [`docs/issue-guide.md`](docs/issue-guide.md).
2. [`docs/architecture.md`](docs/architecture.md) e os ADRs em [`docs/adr/`](docs/adr/).
3. [`docs/folder-structure.md`](docs/folder-structure.md): onde cada coisa fica.
4. [`docs/prd-dashboard.md`](docs/prd-dashboard.md): o que o produto faz e por quê.

O design está num projeto do Claude Design (link com a mantenedora) e, desde a issue #164, também
em [`docs/design/`](docs/design/README.md): **leitura obrigatória antes de qualquer trabalho de
tela**. O Specs (`specs.dc.html`) define tokens, componentes, máquina de estados e rotas; as telas
(`tela-*.dc.html`) definem o layout. Em caso de divergência entre uma tela e o Specs, perguntar à
mantenedora.

## Estado atual (2026-12-19)
- PRD, arquitetura e ADRs 0001 a 0018 aceitos (o 0009 foi substituído pelo 0010).
- Design pronto.
- **v1.0.0 publicada** (2026-12-19): tag e GitHub Release na `main`, com o MVP, o Mundo, os extras
  da F3, o aviso de atualização dos mods e os perfis Administrador e Operador
  ([ADR-0018](docs/adr/0018-permission-profiles.md)). Notas e checklist em
  [`docs/releases/v1.0.0.md`](docs/releases/v1.0.0.md). Épicos E1 a E18 concluídos na `develop`.
- **A v1.0.0 está em produção na VPS** desde 2026-12-19, publicada numa sessão local com SSH e o
  "sim" da mantenedora (cópia do banco antes; ponto de volta: rc.6 mais essa cópia). A validação na
  VPS foi parcial (#117, por decisão da mantenedora). A conta do Operador foi criada pela CLI.
- Testes de ponta a ponta com Playwright adiados para a F3 ([ADR-0013](docs/adr/0013-defer-e2e-tests.md),
  épico E16, #125): o CI roda Vitest (unidade, integração e componentes); o que só dá para ver
  no navegador vira conferência manual.
- Em aberto: configuração do repositório (#12 a #15), tarefas na VPS (#268, #280, #316, #326, #331,
  #373), categoria "Mods" do Mundo (#266) e o PR de dependências do TypeScript 7 (#200).
- O backup diário grava numa pasta local da VPS desde 2026-12-17; voltar ao Google Drive em janeiro.

## Idiomas
- Interface e documentação (README, CONTRIBUTING, PRD, arquitetura, ADRs, backlog, issues) em
  **português**.
- Código, comentários no código, nomes de branch, mensagens de commit e **labels** do GitHub em
  **inglês**.
- **Sem emojis** em documentação, issues, PRs, commits e interface. Para destacar, use o que o
  GitHub oferece: títulos, listas, checklists, tabelas, links e caixas `> [!NOTE]`.
- Commits em **Conventional Commits**: `tipo: descrição curta` (feat, fix, docs, chore, refactor,
  test, ci, build, style, perf).

## Git e GitHub ([ADR-0012](docs/adr/0012-branches-and-releases.md))
- Toda mudança, inclusive documentação, entra por **PR para a `develop`**, revisado no GitHub.
- A `main` só recebe o **PR de release** vindo da `develop`.
- Nunca fazer push direto na `main` ou na `develop`, nem pedir exceção nas proteções.
- Commit, push, PR e issue **só quando a mantenedora pedir**. Issues sempre em português, e cada
  épico só é criado no GitHub depois de ela aprovar o texto das issues dele.

## Segurança (repositório público)
- Nunca colocar no Git: segredos, senhas, tokens, chaves, IP ou hostname da VPS, arquivos reais de
  configuração do servidor, nomes reais de jogadores ou dados pessoais.
- Arquivos de teste são sintéticos ou reduzidos e revisados.
- Nada que mude a VPS acontece sem um "sim" explícito (tarefas marcadas com **[VPS]** no backlog).
- Uma sessão na nuvem não tem acesso SSH à VPS: tarefas na VPS são feitas numa sessão local.
