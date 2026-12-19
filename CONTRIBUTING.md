# Como contribuir

Obrigada por querer ajudar. Este documento explica o fluxo de trabalho do projeto. A decisão por
trás dele está no [ADR-0012](docs/adr/0012-branches-and-releases.md); se algo aqui parecer
contradizê-lo, vale o ADR.

Antes de começar, rode o projeto seguindo o [README](README.md#como-rodar) e leia o
[PRD](docs/prd-dashboard.md) e a [arquitetura](docs/architecture.md) para saber o que o produto
faz e como as peças se encaixam.

## Visão geral do fluxo

```
feat/…  fix/…  docs/…  chore/…  test/…  refactor/…  ci/…
        │  PR (squash)
        ▼
     develop ─────────── integração e testes
        │  PR de release (merge commit)
        ▼
       main ──────────── só versões aprovadas; tag vX.Y.Z; publicação manual
```

- Todo trabalho, **inclusive documentação**, entra por **pull request para a `develop`**.
- A `main` só recebe o **PR de release** vindo da `develop`.
- Nunca faça push direto na `main` nem na `develop`. As duas são protegidas e ninguém tem exceção,
  nem quem administra o repositório.

## Escolhendo uma tarefa

1. Abra o [backlog](docs/backlog.md) e as issues do repositório. Cada tarefa é uma issue
   (`type:task`) ligada a um épico (`type:epic`) como sub-issue.
2. Pegue uma que esteja na coluna **Pronto para começar** do Project. Isso quer dizer que tudo o que
   ela "Depende de" já está na `develop`.
3. Leia a issue inteira: contexto, escopo ("Inclui" e "Não inclui"), abordagem técnica e critérios
   de aceite. As **Decisões em aberto** trazem uma recomendação; se tiver outra ideia, comente na
   issue antes de começar.
4. Avise que vai trabalhar nela (comentário ou atribuição), para duas pessoas não fazerem a mesma
   coisa.

**Uma branch e um PR por tarefa.** Não misture tarefas num PR.

### Labels e colunas do Project

Os nomes das labels são em inglês.

| Label                                                                     | Significado                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `type:task`, `type:epic`, `type:spike`, `type:bug`                        | O tipo da issue (o modelo já escolhe a certa).                      |
| `layer:shared`, `layer:api`, `layer:controller`, `layer:web`, `layer:e2e` | A parte do código que a tarefa mexe.                                |
| `layer:docs`, `layer:infra`, `layer:ops`                                  | Documentação; repositório, CI e ferramentas; ação na VPS.           |
| `accessibility`                                                           | Barreira para pessoas com deficiência; vale com qualquer `layer:*`. |

O Project tem as colunas: **Backlog**, **Pronto para começar**, **Em andamento**,
**Em revisão (PR)**, **Na develop** e **Lançado**. A lista completa das labels e a forma de escrever
issues estão no [guia das issues](docs/issue-guide.md). Para abrir uma issue, use os modelos
(Tarefa, Épico, Spike e Bug) no botão "New issue".

## Preparando o ambiente

Siga o [README](README.md#como-rodar): Node da versão do `.nvmrc` e `yarn install`. O `yarn install`
também liga os [hooks locais](#hooks-locais).

## Branches

Crie a branch **a partir da `develop` atualizada**:

```powershell
git checkout develop
git pull --ff-only
git checkout -b feat/login-totp
```

- Formato: `tipo/descricao-curta`, em **inglês** e com hífens.
- Tipos: `feat`, `fix`, `docs`, `chore`, `test`, `refactor`, `ci`.
- Exemplos: `feat/login-totp`, `docs/backlog`, `chore/add-eslint`.
- Se a `main` precisar de uma correção urgente, a branch é `hotfix/*` a partir da `main`; o fluxo
  completo está no [ADR-0012](docs/adr/0012-branches-and-releases.md).

## Commits

Os commits seguem o **Conventional Commits**, **em inglês**: `tipo: descrição curta`.

| Tipo                               | Quando usar                                             |
| ---------------------------------- | ------------------------------------------------------- |
| `feat`                             | Funcionalidade nova.                                    |
| `fix`                              | Correção de erro.                                       |
| `docs`                             | Só documentação.                                        |
| `chore`                            | Manutenção, configuração e ferramentas.                 |
| `refactor`                         | Mudança de código sem mudar o comportamento.            |
| `test`                             | Testes.                                                 |
| `ci`                               | Workflows e automações do GitHub.                       |
| `build`, `style`, `perf`, `revert` | Build e dependências; formatação; desempenho; reversão. |

Exemplos: `feat: add TOTP verification`, `docs: explain the release flow`.

Dica: commits pequenos e frequentes na sua branch. No fim, eles viram **um único commit** na
`develop` (squash), então o que importa de verdade é o título do PR.

### Hooks locais

O `yarn install` instala, com o [lefthook](lefthook.yml), dois hooks no Git:

- **pre-commit:** ESLint nos arquivos JS/TS do commit, `prettier --check` nos arquivos do commit,
  `yarn typecheck` e `yarn test`.
- **commit-msg:** o [commitlint](commitlint.config.js) confere se a mensagem segue o Conventional
  Commits.

Se um hook falhar, corrija o problema e faça o commit de novo. **Não use `--no-verify`**: o CI
roda as mesmas conferências e o PR seria bloqueado do mesmo jeito.

## Antes de abrir o PR

Rode, na raiz do repositório:

```powershell
yarn lint
yarn typecheck
yarn test
yarn build
```

Os quatro precisam passar. Se a mudança mexe na interface, confira também no navegador (computador e
celular) e nos estados de erro e de carregamento.

## Pull request

1. Dê push da branch e abra o PR **para a `develop`**.
2. O **título** é um Conventional Commit em inglês (`feat: add TOTP verification`), porque é ele que
   vira o commit na `develop`. O CI confere o título.
3. Preencha o [modelo de PR](.github/pull_request_template.md): resumo, contexto, o que mudou,
   decisões, telas, como testar, riscos e checklist. Apague só as linhas que não se aplicam.
4. Ligue a issue com **`Closes #n`** no corpo do PR, para ela fechar sozinha no merge. Se a issue
   ainda tem um passo que não é arquivo (uma configuração no GitHub, por exemplo), use `Refs #n` e
   feche a issue depois de fazer esse passo.
5. Se uma decisão muda o PRD, a arquitetura ou um ADR, atualize o documento no **mesmo PR**.
6. Aguarde a revisão e responda a cada conversa. Correções entram como novos commits na mesma
   branch.

### O que o CI confere

O workflow [`ci.yml`](.github/workflows/ci.yml) roda em todo PR para a `develop` e para a `main`:

| Verificação | O que faz                                                           |
| ----------- | ------------------------------------------------------------------- |
| `pr-title`  | Confere se o título do PR segue o Conventional Commits.             |
| `gitleaks`  | Procura segredos no histórico do PR.                                |
| `quality`   | `yarn install --immutable`, lint, typecheck, testes e build.        |
| `ci-ok`     | Resume as três acima. **É a verificação obrigatória** para o merge. |

PR só de documentação (`docs/`, arquivos `.md`, `LICENSE` e modelos de issue) pula o `quality` e
passa mesmo assim, graças ao `ci-ok`.

### Merge

- O merge na `develop` é **squash**: um commit por PR, com o título do PR.
- É preciso o `ci-ok` verde, a branch atualizada com a `develop` e todas as conversas resolvidas.
- Por enquanto são **0 aprovações obrigatórias** (o GitHub não deixa quem abriu o PR aprová-lo), mas
  a revisão acontece no próprio PR. O número sobe para 1 quando houver uma segunda pessoa revisando.

### Releases

Quem mantém o projeto abre o PR de release (`develop` para `main`, título `chore: release vX.Y.Z`, merge
commit). Depois do merge vêm a tag `vX.Y.Z` e a GitHub Release. Quem contribui não precisa fazer
isso.

## Regras do projeto

### Idioma

| Onde                                                                             | Idioma    |
| -------------------------------------------------------------------------------- | --------- |
| Interface, README, CONTRIBUTING, PRD, arquitetura, ADRs, backlog, issues e PRs   | Português |
| Código, comentários no código, nomes de branch, mensagens de commit e **labels** | Inglês    |
| `LICENSE`                                                                        | Inglês    |

O título do PR é em inglês (ele vira o commit); o corpo do PR é em português.

### Sem emojis

Não use emojis em documentação, issues, PRs, commits nem na interface. Para destacar, use o que o
GitHub oferece: títulos, listas, checklists, tabelas, links e caixas como `> [!NOTE]`.

### Repositório público

O repositório é público, então **nunca** coloque no Git, em issues, em PRs ou em comentários:

- segredos, senhas, tokens e chaves;
- IP ou hostname da VPS;
- arquivos reais de configuração do servidor do jogo;
- nomes reais de jogadores ou outros dados pessoais.

Arquivos de teste são **sintéticos** ou reduzidos e revisados. Um arquivo `.env` real nunca é
versionado: só o `.env.example`, com valores de exemplo. Se algo sensível for publicado sem querer,
avise por um canal privado (veja a [política de segurança](SECURITY.md)) em vez de comentar
na issue.

### Tarefas com `[VPS]`

Tarefas marcadas com **`[VPS]`** no backlog (label `layer:ops`) mudam ou leem coisas na VPS. Elas só
acontecem com um **"sim" explícito** de quem mantém o projeto, na hora da implantação. Quem
contribui não precisa de acesso à VPS e **não deve pedir nem receber** credenciais dela: o
desenvolvimento local usa o jogo simulado ([ADR-0010](docs/adr/0010-environments-and-simulation.md)).

### Logs

A API tem um único logger (`apps/api/src/platform/logger/`), que oculta cookies, cabeçalhos de
autenticação, senhas, códigos, segredos e o conteúdo do `.ini` **pelo nome da chave**. Ele não
enxerga texto: um segredo colado numa mensagem ou numa mensagem de erro vai para o log.

- **Nunca** passe para o logger o conteúdo de um arquivo do jogo, o corpo de uma requisição ou um
  objeto de configuração inteiro. Registre identificadores, nomes e contagens.
- Use `logger.child({ component: "supervisor" })` para identificar de onde vem a linha.
- O log de requisições não leva IP, cabeçalhos, corpo nem query string. As chamadas a `/api/health`
  só aparecem no nível `debug`.
- Nos testes, `LOG_LEVEL=silent` mantém a saída limpa; para conferir o que foi registrado, use
  `createCapturedLogger`.

### Qualidade

- **Testes:** Vitest (unidade, integração e componentes). Os testes de ponta a ponta com Playwright
  foram adiados para a F3 ([ADR-0013](docs/adr/0013-defer-e2e-tests.md)); o que só dá para ver no
  navegador vira conferência manual, descrita no PR.
- **Acessibilidade:** teclado, foco visível, contraste AA e ícone mais texto em todo estado.
- **Fronteiras de arquitetura:** o ESLint barra importações que quebram as camadas descritas em
  [Estrutura de pastas](docs/folder-structure.md).

## Dúvidas

Abra uma issue com o modelo mais próximo ou comente na issue da tarefa. Vulnerabilidades **não** vão
em issue pública: use a [política de segurança](SECURITY.md).
