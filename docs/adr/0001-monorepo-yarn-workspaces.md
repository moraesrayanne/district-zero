# ADR-0001: Monorepo com workspaces do Yarn 4

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

O produto tem três aplicações publicadas (web, API e controller) que compartilham contratos: os
mesmos esquemas Zod validam as requisições no navegador e na API, e a API e o controller têm um
contrato privado entre si. Tudo é publicado junto, com um único `docker compose up`, revisado pelas
mesmas pessoas e verificado por um único CI (PRD §12). O PRD já escolhe um monorepo com workspaces
do Yarn 4 (§11.7, §12). Falta decidir quanta ferramenta vai por cima disso e como os pacotes
internos são consumidos.

## Decisão

- Um repositório, workspaces do Yarn 4, `nodeLinker: node-modules`, binário do Yarn versionado em
  `.yarn/releases` (sem Corepack).
- **Sem Turborepo ou Nx.** Os scripts da raiz usam
  `yarn workspaces foreach --all --topological --parallel`.
- **Pacotes internos consumidos direto do código-fonte TypeScript** (`exports` apontando para
  `src/*.ts`). O `@dz/shared` não tem etapa de build: o Vite o compila no bundle do web e o
  esbuild o empacota na API e no controller.
- Um `tsconfig.base.json` na raiz, em modo estrito; cada workspace roda `tsc --noEmit`.
- Uma configuração do ESLint (flat config) e uma do Prettier na raiz.

## Opções consideradas

### Opção A: só workspaces do Yarn (escolhida)

| Dimensão       | Avaliação                        |
| -------------- | -------------------------------- |
| Complexidade   | Baixa                            |
| Custo          | Nenhum                           |
| Escalabilidade | Suficiente para 4 a 6 workspaces |
| Familiaridade  | Alta (Yarn puro)                 |

**Prós:** nada a mais para aprender ou configurar; o CI é um punhado de comandos; segue o PRD.
**Contras:** sem cache de tarefas, então o CI roda tudo em todo PR.

### Opção B: workspaces do Yarn + Turborepo

| Dimensão       | Avaliação            |
| -------------- | -------------------- |
| Complexidade   | Baixa a média        |
| Custo          | Nenhum (cache local) |
| Escalabilidade | Boa                  |
| Familiaridade  | Média                |

**Prós:** cache de lint, testes e build; roda só o que foi afetado.
**Contras:** mais uma ferramenta e configuração para um repositório cujo CI completo deve levar
poucos minutos.

### Opção C: Nx

**Prós:** grafo de dependências poderoso, geradores, regras de fronteira.
**Contras:** pesado para quatro pacotes; estrutura opinativa; dá mais manutenção do que economiza.

### Opção D: repositórios separados

**Prós:** versões independentes.
**Contras:** os contratos compartilhados precisariam ser publicados e versionados; uma mudança que
envolve web e API vira vários PRs; nada aqui é lançado de forma independente.

## Análise dos trade-offs

Cache só compensa quando o CI é lento. Com quatro workspaces pequenos, o tempo que o Turbo
economizaria é menor que o custo de configurá-lo. Consumir o `shared` direto do código-fonte evita
o atrito mais comum em monorepos (esquecer de recompilar um pacote, `dist/` desatualizado no modo
watch). O preço é que cada consumidor precisa de um bundler ou de um executor que entenda
TypeScript: o Vite no web, o esbuild no build e o `tsx` no desenvolvimento da API e do controller,
que usaríamos de qualquer forma.

## Consequências

- Fica mais fácil: PRs que mexem em front e back de uma vez; um único lockfile; um único CI.
- Fica mais difícil: nada garante as fronteiras entre pacotes além das regras de lint e da revisão.
- Rever: adicionar o Turborepo se o CI passar de ~5 minutos ou se surgirem mais pacotes.

## Itens de ação

1. [ ] Montar a raiz (`package.json`, `.yarnrc.yml`, `.nvmrc`, `tsconfig.base.json`, ESLint, Prettier).
2. [ ] Criar os quatro workspaces com nomes `@dz/*` e `exports` apontando para `src/` no `@dz/shared`.
3. [ ] Scripts da raiz: `lint`, `typecheck`, `test`, `build`, `dev`.
