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
├── 📁 apps/                         aplicações publicadas (cada uma vira um contêiner)
│   ├── 🖥️  web/                      frontend: SPA React (Vite) → servida pelo Caddy
│   ├── ⚙️  api/                      backend principal: Fastify + SQLite + regras de negócio
│   └── 🔒 controller/               backend auxiliar: único com acesso ao Docker
│
├── 📦 packages/
│   └── 🔗 shared/                   contratos Zod e tipos usados pelo front E pelo back
│
├── 🚀 deploy/                       como rodar na VPS
│   ├── compose.yaml                 caddy + api + controller (produção)
│   ├── compose.local-game.yaml      opcional: jogo real na máquina local (ADR-0010)
│   ├── Caddyfile                    HTTPS, cabeçalhos de segurança, proxy da /api
│   └── .env.example                 todas as variáveis, só com valores de exemplo
│
├── 🧪 e2e/                          testes Playwright (fluxos de ponta a ponta)
├── 📚 docs/                         PRD, arquitetura, ADRs, backlog (em pt-BR)
│
├── ⚙️  .github/
│   ├── workflows/ci.yml             lint, typecheck, testes, build, E2E, gitleaks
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
│   └── changes.ts          tipos de pendência (mod.install, mod.remove, sandbox.set)
├── api/                    um arquivo por recurso: requisição + resposta de cada endpoint
│   ├── auth.ts
│   ├── server.ts
│   ├── mods.ts
│   ├── changes.ts
│   ├── activity.ts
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
├── cli.ts                          comandos administrativos (criar usuário, redefinir senha e 2FA)
│
├── app/                            🔌 liga tudo
│   ├── composition-root.ts         cria os adaptadores e entrega aos módulos (injeção manual)
│   ├── http.ts                     Fastify: plugins, erros, cookies, CSRF, rate limit
│   └── self-check.ts               autoverificação das pastas montadas (ADR-0010)
│
├── modules/                        🧩 uma pasta por funcionalidade
│   ├── auth/
│   │   ├── auth.routes.ts          rotas HTTP (camada de entrada)
│   │   ├── auth.service.ts         casos de uso: login, TOTP, primeiro acesso, sessões
│   │   ├── auth.repository.ts      acesso ao banco
│   │   ├── auth.ports.ts           interfaces que o módulo precisa (relógio, hash…)
│   │   └── auth.service.test.ts    testes ao lado do código
│   ├── server/                     supervisor, energia, jogadores
│   ├── mods/                       instalados, Workshop, instalar e remover
│   ├── changes/                    pendências, aplicar, descartar, desfazer
│   ├── activity/                   registro de atividade
│   ├── metrics/                    coleta e histórico
│   ├── alerts/                     cálculo dos alertas, "marcar como visto"
│   ├── backup/                     trava e resultado do backup
│   └── world/                      (F2) SandboxVars
│
├── core/                           🧠 regras puras: sem disco, sem rede, sem banco
│   ├── ini/                        lê o district.ini e troca só Mods=, WorkshopItems=, Map=
│   ├── lua/                        (F2) lê e grava o SandboxVars.lua
│   ├── mod-order/                  ordem por dependência, mapa antes de "Muldraugh, KY"
│   ├── server-state/               máquina de estados (evento → estado)
│   └── log-markers/                reconhece SteamCMD, etapas, SERVER STARTED, mods
│
├── platform/                       🔧 adaptadores para o mundo de fora
│   ├── db/                         SQLite + Drizzle: schema.ts, migrations/
│   ├── controller-client/          cliente HTTP do controller + simulador (só fora de produção)
│   ├── steam/                      cliente da Steam Web API
│   ├── files/                      gravação atômica, cópias, restrição de caminhos
│   ├── events/                     barramento de eventos interno
│   ├── clock/ · logger/ · config/
│
└── test/
    ├── fixtures/                   arquivos de exemplo sintéticos (ini, logs, respostas da Steam)
    └── msw/                        handlers da Steam para os testes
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

## 5. `apps/controller`: o serviço mínimo

```
apps/controller/src/
├── main.ts            servidor node:http
├── auth.ts            confere o segredo compartilhado (tempo constante)
├── routes.ts          as 6 operações permitidas; o resto é 404
├── docker-client.ts   chamadas escritas à mão para a API do Docker (lista fixa)
├── log-stream.ts      separa stdout/stderr do fluxo de log do Docker
└── docker-client.test.ts   confere a lista exata de chamadas (Testcontainers no CI)
```

## 6. `apps/web`: o frontend

```
apps/web/src/
├── main.tsx
│
├── app/                            🏠 a "casca" da aplicação
│   ├── providers.tsx               TanStack Query, roteador, toasts
│   ├── router.tsx                  rotas do Specs (/login, /, /mods, /mundo…)
│   ├── layout/                     SideNav, barra de ações, área dos alertas
│   └── guards/                     exige login; DesktopOnlyNotice no celular
│
├── routes/                         rotas finas: só montam a tela com as features
│   ├── login.tsx · login.2fa.tsx · login.recuperacao.tsx
│   ├── primeiro-acesso.$etapa.tsx
│   ├── index.tsx                   Painel
│   ├── mods.tsx · atividade.tsx · conta.tsx
│   └── mundo.tsx (F2) · backups.tsx · log.tsx (F3)
│
├── features/                       🧩 uma pasta por funcionalidade (espelha os módulos da API)
│   ├── auth/
│   │   ├── api.ts                  hooks do TanStack Query (useLogin, useVerifyTotp…)
│   │   ├── components/             LoginForm, OtpStep, RecoveryCodes…
│   │   └── model/                  funções puras (validações, textos)
│   ├── panel/                      MetricCard, HistoryChart, lista de jogadores
│   ├── power/                      PowerControls, ServerStepper, falha ao ligar
│   ├── mods/                       ModCard, InstallModDialog, RemoveModDialog, Workshop
│   ├── changes/                    PendingChanges
│   ├── alerts/                     banners do Painel
│   ├── activity/                   ActivityItem, linha do tempo
│   ├── account/                    senha, 2FA, sessões
│   └── world/                      (F2) CategoryNav, SettingRow, ReviewDialog
│
├── shared/
│   ├── ui/
│   │   ├── theme.css               tokens --dz-* do design + ligação com o Tailwind
│   │   ├── primitives/             componentes do shadcn (Button, Dialog, Select, Drawer…)
│   │   └── StatusBadge.tsx, Banner.tsx, NumberField.tsx…   componentes usados em várias telas
│   ├── api/
│   │   ├── client.ts               fetch tipado (cookies, CSRF, erros)
│   │   └── events.ts               EventSource → cache do TanStack Query
│   └── lib/                        datas em America/Sao_Paulo, números pt-BR, useIsMobile
│
└── test/msw/                       handlers da /api e do SSE para os testes de componentes
```

## 7. Como uma funcionalidade atravessa front e back

Exemplo: **instalar um mod**. Cada camada tem o seu lugar, e o contrato em `shared` amarra as
duas pontas.

```mermaid
flowchart LR
  subgraph web["apps/web"]
    dialog["features/mods/components/<br/>InstallModDialog.tsx"]
    hook["features/mods/api.ts<br/>useInstallMod()"]
  end
  contract["packages/shared/src/api/mods.ts<br/>InstallModRequest / Response"]
  subgraph api["apps/api"]
    route["modules/mods/mods.routes.ts"]
    svc["modules/mods/mods.service.ts<br/>installMod()"]
    changes["modules/changes<br/>grava agora ou vira pendência"]
    ini["core/ini + core/mod-order"]
    files["platform/files<br/>cópia + gravação atômica"]
  end
  dialog --> hook --> contract --> route --> svc --> changes --> ini
  changes --> files
```

| Passo | Onde fica | O que faz |
|---|---|---|
| 1 | `packages/shared/src/api/mods.ts` | Define o formato do pedido e da resposta (Zod) |
| 2 | `apps/api/src/core/ini`, `core/mod-order` | Regras puras: como as linhas `Mods=`, `WorkshopItems=` e `Map=` mudam |
| 3 | `apps/api/src/modules/mods` + `modules/changes` | Caso de uso: valida, decide entre gravar agora e virar pendência |
| 4 | `apps/api/src/platform/files` | Copia o arquivo e grava de forma atômica |
| 5 | `apps/web/src/features/mods/api.ts` | Hook que chama a API com o mesmo contrato |
| 6 | `apps/web/src/features/mods/components` | A tela, montada com os componentes de `shared/ui` |
| 7 | `e2e/mods.spec.ts` | O fluxo inteiro, com o simulador |

As tarefas do [backlog](backlog.md) seguem essa mesma ordem: contrato → back → front → teste de
ponta a ponta.
