# Estrutura de pastas

**Status:** Proposta para a Fase 0
**Base:** [`architecture.md`](architecture.md), ADRs [0001](adr/0001-monorepo-yarn-workspaces.md),
[0002](adr/0002-api-modular-monolith.md), [0007](adr/0007-frontend-spa-architecture.md),
[0010](adr/0010-environments-and-simulation.md) e [0011](adr/0011-shadcn-ui-tailwind.md)

Os nomes de pastas e arquivos ficam em inglês (código), os comentários aqui em português.

---

## 1. Visão geral do repositório

```
district-zero/
├── apps/                            aplicações publicadas (cada uma vira um contêiner)
│   ├── web/                         frontend: SPA React (Vite) → servida pelo Caddy
│   ├── api/                         backend principal: Fastify + SQLite + regras de negócio
│   └── controller/                  backend auxiliar: único com acesso ao Docker
│
├── packages/
│   └── shared/                      contratos Zod e tipos usados pelo front E pelo back
│
├── deploy/                          como rodar na VPS
│   ├── compose.yaml                 caddy + api + controller (produção)
│   ├── compose.local-game.yaml      opcional: jogo real na máquina local (ADR-0010)
│   ├── compose.sim.yaml             sobreposição com o simulador, pastas de exemplo e dz.localhost (teste do Caddy)
│   ├── Caddyfile                    HTTPS, cabeçalhos de segurança, proxy da /api
│   ├── check-compose.mjs            CI: socket só no controller, só o Caddy com portas, endurecimento e pastas do jogo
│   ├── backup/                      funções do histórico das execuções do backup (`history.sh`), para o `backup.sh` da VPS usar; teste com `node --test`. `request-wrapper.sh`: protótipo do envoltório do "Criar backup agora" (ADR-0016)
│   ├── test/                        teste de integração pelo Caddy (Vitest, sem navegador; `yarn test:caddy`)
│   └── .env.example                 todas as variáveis, só com valores de exemplo
│
├── docs/                            PRD, arquitetura, ADRs, backlog (em pt-BR)
│   ├── quality.md                   metas da §9: como medir (Lighthouse, navegadores, acessibilidade) e os resultados
│   ├── releases/                    rascunho das notas e o checklist do PR de release de cada versão (`v1.0.0.md`)
│   └── design/                      cópia do projeto de design (Specs, Design System e telas, *.dc.html)
│
├── .github/
│   ├── workflows/ci.yml             lint, typecheck, testes, build, imagens Docker, gitleaks
│   ├── dependabot.yml               atualizações automáticas (apontando para a develop)
│   ├── pull_request_template.md
│   └── ISSUE_TEMPLATE/              modelos de tarefa e de bug
│
├── .yarn/releases/                  binário do Yarn 4 versionado (sem Corepack)
├── .yarnrc.yml · package.json       workspaces e scripts da raiz
├── tsconfig.base.json               TypeScript estrito, herdado por todos
├── eslint.config.js · .prettierrc   regras únicas para o repositório inteiro
├── commitlint.config.js             Conventional Commits
├── .nvmrc · .editorconfig · .gitignore
├── CLAUDE.md · README.md · CONTRIBUTING.md · LICENSE (MIT)
```

## 2. Quem depende de quem

```mermaid
flowchart LR
  subgraph browser["Navegador"]
    web["apps/web"]
  end
  subgraph vps["VPS · rede interna do Docker"]
    api["apps/api"]
    controller["apps/controller"]
    game[("contêiner do jogo")]
  end
  shared["packages/shared<br/>(esquemas Zod)"]

  web -- "importa tipos e esquemas" --> shared
  api -- "importa tipos e esquemas" --> shared
  controller -- "importa só @dz/shared/controller" --> shared
  web -- "HTTP + SSE /api" --> api
  api -- "HTTP, operações fixas" --> controller
  controller -- "API do Docker" --> game
```

- O `shared` não importa nada das apps: é a "língua comum" entre elas.
- O `web` nunca fala com o `controller`, e o `controller` nunca vê o navegador.

## 3. `packages/shared`: o contrato entre front e back

```
packages/shared/src/
├── domain/                 vocabulário do produto (igual ao Specs do design)
│   ├── server-status.ts    ServerStatus, StartStep, StateTone
│   ├── author.ts           Author (usuário ou "Sistema")
│   ├── alerts.ts           tipos e severidades dos alertas
│   ├── auto-shutdown.ts    limites do tempo, motivos da espera e fases do desligamento automático
│   └── changes.ts          tipos de pendência (mod.install, mod.remove, sandbox.set)
├── api/                    um arquivo por recurso: requisição + resposta de cada endpoint
│   ├── auth.ts
│   ├── server.ts
│   ├── mods.ts
│   ├── changes.ts
│   ├── activity.ts
│   ├── backups.ts          `GET /api/backups`: execuções (`BackupRun`) e se o histórico existe
│   ├── server-log.ts       `GET /api/server/log`: linha, situação, nível e limites do fluxo do log ao vivo
│   ├── auto-shutdown.ts    estado, resposta e corpo de `/api/auto-shutdown` (sem "minutos restantes": o navegador calcula)
│   └── metrics.ts
├── events.ts               união de todos os eventos do SSE
├── errors.ts               formato único de erro + códigos estáveis
└── controller/             contrato API ↔ controller (subcaminho separado, fora do bundle do navegador)
    └── index.ts
```

## 4. `apps/api`: o backend principal

```
apps/api/src/
├── main.ts                         sobe o servidor HTTP
├── cli.ts                          comandos administrativos (criar usuário, mudar o perfil, redefinir senha e 2FA)
├── cli/                            registro de comandos, ajuda, saída e a raiz de composição sem HTTP
│   └── commands/                   um arquivo por comando (`version`; E3: usuário, senha, 2FA; E18: `set-role`)
│
├── app/                            liga tudo
│   ├── composition-root.ts         cria os adaptadores e entrega aos módulos (injeção manual)
│   ├── http.ts                     Fastify: plugins, erros, cookies, CSRF, rate limit
│   ├── session-protection.ts       o ponto único que confere CSRF, sessão, estágio e perfil (`config.permission`) de cada rota
│   ├── errors.ts                   tratador único de erros e 404 no formato de `shared/errors`
│   ├── shutdown.ts                 encerramento limpo no SIGTERM e no SIGINT (limite de 10 s)
│   └── self-check.ts               autoverificação das pastas montadas (ADR-0010)
│
├── modules/                        uma pasta por funcionalidade
│   ├── auth/
│   │   ├── routes.ts               rotas HTTP (camada de entrada)
│   │   ├── service.ts              casos de uso: login, TOTP, primeiro acesso, sessões
│   │   ├── repository.ts           acesso ao banco
│   │   ├── ports.ts                interfaces que o módulo precisa (relógio, hash…)
│   │   ├── index.ts                o que o módulo expõe para os outros (o serviço público)
│   │   └── service.test.ts         testes ao lado do código
│   ├── server/                     supervisor, energia e o fluxo do log ao vivo (`log-routes.ts`, `GET /api/server/log`)
│   │   └── players/                jogadores online: serviço, rota e portas (leitura do `*_user.txt`)
│   ├── mods/                       instalados, Workshop, instalar, remover, a situação depois de ligar e o aviso de atualização (`workshop-registry.ts`: leitor do `.acf`)
│   ├── changes/                    pendências, aplicar, descartar, desfazer
│   ├── activity/                   registro de atividade
│   ├── metrics/                    coleta e histórico
│   ├── alerts/                     cálculo dos alertas, "marcar como visto", consulta da versão do jogo
│   ├── players-history/            histórico de jogadores (BKP-04, ADR-0017): tabela `player_sessions` (só nome e horários), repositório, limpeza de 90 dias e o instante `ingestFrom`
│   ├── backup/                     trava, resultado e histórico do backup: `history-file.ts` (lê o `backup-history.jsonl`), `history-reader.ts`, `runs-service.ts` (junta histórico e resultado) e `request-service.ts` (o pedido do "Criar backup agora": pré-condições, intervalo e acompanhamento) e `routes.ts` (`GET` e `POST /api/backups`)
│   ├── auto-shutdown/              (F2) configuração (`settings`), rotas e o agendador do desligamento automático: reúne os dados da rodada, pede a decisão ao `core` e o desligamento ao executor
│   └── world/                      esquema e valores do SandboxVars.lua; `catalog/` guarda o catálogo pt-BR das opções e a tabela dos mods
│
├── core/                           regras puras: sem disco, sem rede, sem banco
│   ├── ini/                        lê o district.ini e troca só Mods=, WorkshopItems=, Map=
│   ├── lua/                        lê e grava o SandboxVars.lua
│   ├── mod-order/                  ordem por dependência, mapa antes de "Muldraugh, KY"
│   ├── errors/                     `AppError`: erro com código, lançado pelos módulos
│   ├── server-state/               máquina de estados (evento → estado) e o prazo de "Falhou ao ligar"
│   ├── auto-shutdown/              a decisão do desligamento automático (função pura: dados da rodada → contar, esperar ou desligar)
│   ├── app-manifest/               lê o `appmanifest_380870.acf` (KeyValues): build, data, ramo; o leitor KeyValues é compartilhado
│   ├── workshop-registry/          lê o `appworkshop_108600.acf` do SteamCMD: a data da versão instalada de cada mod (`timeupdated`)
│   ├── log-markers/                reconhece SteamCMD, etapas, SERVER STARTED, mods; sanitiza linhas de log (`sanitizeLiveLogLine` esconde senhas, IPs e SteamIDs do log ao vivo) e deriva o nível da linha (`logLevelOf`)
│   └── user-log/                   `*_user.txt` → entradas e saídas, e quem está online
│
├── platform/                       adaptadores para o mundo de fora
│   ├── db/                         SQLite + Drizzle: schema.ts, migrations/
│   ├── controller-client/          cliente HTTP do controller + simulador (só fora de produção)
│   ├── steam/                      cliente da Steam Web API, fonte do `buildid` do jogo, o modo gravado e os hosts das imagens
│   ├── workshop-files/             leitura da pasta da Workshop (somente leitura): mod.info e mapas de cada item
│   ├── files/                      gravação atômica, cópias, restrição de caminhos
│   ├── events/                     barramento de eventos interno e o que os fluxos SSE têm em comum (`sse.ts`: cabeçalhos, batimento, teto de bytes)
│   ├── game-logs/                  leitura incremental do `*_user.txt` atual (só leitura)
│   ├── crypto/ · clock/ · logger/ · config/
│
└── test/
    ├── fixtures/                   arquivos de exemplo sintéticos (ini, logs, respostas da Steam, pasta da Workshop)
    ├── integration/                testes que atravessam vários módulos: rotas, simulador e pastas reais
    ├── msw/                        a Steam dos testes: handlers sobre as respostas gravadas (`steam.ts`)
    └── workshop.ts                 o caminho da pasta da Workshop sintética (`fixtures/workshop`)
```

**A regra de dependência (Clean Architecture enxuta, ADR-0002):**

```mermaid
flowchart TB
  routes["routes<br/>(HTTP)"] --> service["service<br/>(casos de uso)"]
  service --> core["core<br/>(regras puras)"]
  service --> ports["ports<br/>(interfaces)"]
  platform["platform<br/>(SQLite, controller, Steam, disco)"] -. implementa .-> ports
  core -.-x platform
```

As setas só apontam para dentro: o `core` não conhece o `platform`, o Fastify nem o banco. O ESLint
bloqueia o import proibido.

Um módulo importa outro só pelo `index.ts` dele, nunca de dentro das pastas dele (por exemplo, o
`repository.ts`). O ESLint também confere essa regra.

## 5. `apps/controller`: o serviço mínimo

```
apps/controller/src/
├── main.ts            configuração → servidor → sinais
├── config.ts          lê e valida o ambiente (Zod); erro lista a variável, nunca o valor
├── logger.ts          logger mínimo: uma linha JSON por evento, sem cabeçalhos nem log do jogo
├── server.ts          servidor node:http (tempos limite, limite de conexões, encerramento)
├── shutdown.ts        SIGTERM e SIGINT: para de aceitar, fecha os fluxos e sai em até 5 s
├── auth.ts            confere o segredo compartilhado (tempo constante)
├── routes.ts          as 6 operações permitidas e o /health; o resto é 404
├── game-container.ts  a interface GameContainer e o ContainerError (o Docker implementa)
├── docker-client.ts   chamadas escritas à mão para a API do Docker (lista fixa)
├── log-stream.ts      separa stdout/stderr do fluxo de log do Docker
├── test-support/      falso do GameContainer, logger capturado e cliente HTTP dos testes
└── docker-client.test.ts   confere a lista exata de chamadas (Testcontainers no CI)
```

O `docker-client.ts`, o `log-stream.ts` e o `stats.ts` (conversão pura da resposta de estatísticas do
Docker) vieram com a E4-03; o `docker-time.ts` guarda a leitura dos horários do Docker, usada pelos dois.

## 6. `apps/web`: o frontend

```
apps/web/src/
├── main.tsx
│
├── app/                            a "casca" da aplicação
│   ├── providers.tsx               TanStack Query, roteador, toasts
│   ├── query-client.ts             o QueryClient da aplicação
│   ├── router.tsx                  cria o roteador a partir de routeTree.gen.ts (gerado, no Git)
│   ├── layout/                     AppShell, SideNav (computador), MobileHeader e AccountSheet (celular), PageHeader, área dos alertas, telas de erro
│   ├── provisional/                peça temporária da tela inicial (estado da API)
│   └── guards/                     exige login; DesktopOnlyNotice no celular; AdminOnly no lugar de uma tela só do Administrador
│
├── routes/                         rotas finas: só montam a tela com as features
│   ├── __root.tsx                  monta o layout (com ou sem menu, conforme a rota)
│   ├── login.index.tsx · login.2fa.tsx
│   ├── first-access.$step.tsx
│   ├── index.tsx                   Painel (/)
│   ├── mods.tsx · activity.tsx · account.tsx
│   └── world.tsx · backups.tsx · log.tsx · players.history.tsx
│
├── features/                       uma pasta por funcionalidade (espelha os módulos da API)
│   ├── mods/                       (exemplo completo de uma feature)
│   │   ├── api.ts                  funções que chamam a API: getInstalledMods(), installMod()…
│   │   ├── keys.ts                 chaves do cache do TanStack Query
│   │   ├── hooks/
│   │   │   ├── useInstalledMods.ts     consulta (useQuery sobre o api.ts)
│   │   │   ├── useInstallMod.ts        mutação (useMutation + invalidar o cache)
│   │   │   └── useWorkshopSearchParams.ts   busca, ordenação e página na URL
│   │   ├── components/             ModCard, ModStatus, InstallModDialog, RemoveModDialog…
│   │   ├── utils/                  funções puras (ordenar, formatar, montar textos)
│   │   └── index.ts                o que a feature expõe para as rotas
│   │
│   ├── auth/                       mesma estrutura: api.ts keys.ts hooks/ components/ utils/; `useRole` e `useIsOperator` leem o perfil da sessão
│   ├── panel/                      MetricCard, HistoryChart, lista de jogadores
│   ├── power/                      PowerControls, ServerStepper, falha ao ligar
│   ├── changes/                    PendingChanges
│   ├── alerts/                     banners do Painel
│   ├── dashboard/                  o Painel; `auto-shutdown/` guarda a API, os hooks, o cache do evento e a conta da contagem do cartão (o cartão em si é `shared/ui/AutoShutdownCard`)
│   ├── activity/                   ActivityItem, linha do tempo
│   ├── players-history/            histórico de jogadores (BKP-04): a tela só do computador, a lista por dia e o hook; o link "Ver histórico" fica no cartão de jogadores do Painel
│   ├── account/                    senha, 2FA, sessões
│   └── world/                      CategoryNav, SettingRow, ReviewDialog, ModGroupHeader
│
├── shared/
│   ├── ui/
│   │   ├── theme.css               tokens --dz-* do design (seção 1 do Specs) + ligação com o Tailwind
│   │   ├── fonts.css               Geist e Geist Mono servidas pelo próprio painel
│   │   ├── tokens.ts               o objeto `tokens` do Specs, para o que não é CSS
│   │   ├── icons.tsx               logo, ícones do menu e marcas de estado do design
│   │   ├── primitives/             componentes do shadcn (Button, Dialog, Select, Drawer…)
│   │   └── StatusBadge.tsx, Banner.tsx, NumberField.tsx…   componentes usados em várias telas
│   ├── api/
│   │   ├── client.ts               fetch tipado (cookies, CSRF, erros)
│   │   └── events.ts               EventSource → cache do TanStack Query
│   ├── hooks/                      hooks genéricos, sem regra de negócio
│   │   ├── useIsMobile.ts          corte de 767 px do design
│   │   ├── useServerEvents.ts      liga o SSE ao cache (usado uma vez, no app/)
│   │   └── useCopyToClipboard.ts
│   └── utils/                      funções puras: datas em America/Sao_Paulo, números pt-BR
│
└── test/msw/                       handlers da /api e do SSE para os testes de componentes
```

**Nomes de arquivo sem repetição:** a pasta já diz de qual funcionalidade é o arquivo, então o nome
não repete isso. É `features/mods/api.ts`, não `features/mods/api/mods.api.ts`; é
`modules/auth/service.ts`, não `modules/auth/auth.service.ts`. Componentes e hooks continuam com o
nome do que fazem (`InstallModDialog.tsx`, `useInstallMod.ts`).

**Por que separar `api.ts` e `hooks/`:**

- `api.ts` tem só funções que fazem a requisição. Não usam React, então são testadas sozinhas.
- `keys.ts` tem as chaves do cache, usadas pelos hooks e pelo SSE para atualizar a tela.
- `hooks/` tem o que usa React: as consultas e mutações do TanStack Query (que chamam as funções do
  `api.ts`) e hooks de interface da feature.
- Um hook usado por uma feature só fica na pasta dela; um hook genérico, usado por várias, vai para
  `shared/hooks/`.
- As rotas importam só pelo `index.ts` da feature, nunca de dentro das pastas dela.
- Rotas, arquivos e pastas sempre em inglês; só o texto da interface é em português.

## 7. Como uma funcionalidade atravessa front e back

Exemplo: **instalar um mod**. Cada camada tem o seu lugar, e o contrato em `shared` amarra as
duas pontas.

```mermaid
flowchart LR
  subgraph web["apps/web"]
    dialog["features/mods/components/<br/>InstallModDialog.tsx"]
    hook["features/mods/hooks/<br/>useInstallMod.ts"]
    fn["features/mods/<br/>api.ts · installMod()"]
  end
  contract["packages/shared/src/api/mods.ts<br/>InstallModRequest / Response"]
  subgraph api["apps/api"]
    route["modules/mods/routes.ts"]
    svc["modules/mods/service.ts<br/>installMod()"]
    changes["modules/changes<br/>grava agora ou vira pendência"]
    ini["core/ini + core/mod-order"]
    files["platform/files<br/>cópia + gravação atômica"]
  end
  dialog --> hook --> fn --> contract --> route --> svc --> changes --> ini
  changes --> files
```

| Passo | Onde fica                                           | O que faz                                                                          |
| ----- | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1     | `packages/shared/src/api/mods.ts`                   | Define o formato do pedido e da resposta (Zod)                                     |
| 2     | `apps/api/src/core/ini`, `core/mod-order`           | Regras puras: como as linhas `Mods=`, `WorkshopItems=` e `Map=` mudam              |
| 3     | `apps/api/src/modules/mods` + `modules/changes`     | Caso de uso: valida, decide entre gravar agora e virar pendência                   |
| 4     | `apps/api/src/platform/files`                       | Copia o arquivo e grava de forma atômica                                           |
| 5     | `apps/web/src/features/mods/api.ts`                 | Função que chama a API com o mesmo contrato (sem React, fácil de testar)           |
| 5b    | `apps/web/src/features/mods/hooks/useInstallMod.ts` | Hook do TanStack Query: chama a função, mostra carregando e erro, atualiza o cache |
| 6     | `apps/web/src/features/mods/components`             | A tela, montada com os componentes de `shared/ui`                                  |
| 7     | `apps/web/src/features/mods/components/*.test.tsx`  | A tela com a API simulada (MSW); o E2E com Playwright fica para a F3 (ADR-0013)    |

As tarefas do [backlog](backlog.md) seguem essa mesma ordem: contrato → back → front, cada
passo com os seus testes.
