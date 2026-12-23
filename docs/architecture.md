# Dashboard do District Zero · Arquitetura

**Status:** Aceito
**Data:** 2026-12-06
**Origem:** [`docs/prd-dashboard.md`](prd-dashboard.md) (os números de seção abaixo se referem a ele)

Este documento transforma o PRD em uma arquitetura concreta: como o repositório se organiza, como
cada aplicação é estruturada por dentro, como as partes conversam e quais decisões ainda estão em
aberto. Cada decisão, com as alternativas e os trade-offs, fica em um ADR em [`docs/adr/`](adr/).

---

## 1. O que direciona a arquitetura

O PRD define a forma geral (§11). Estas são as forças que guiam as decisões mais finas:

| Direcionador (PRD)                                                                            | Consequência na arquitetura                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dois usuários, uma VPS, nenhum custo extra (§4, §5)                                           | Uma única instância da API, SQLite, sem Redis, fila ou orquestrador. A concorrência é resolvida dentro do processo.                                                                         |
| VPS compartilhada, consumo baixo (§5)                                                         | Imagens pequenas, limites de CPU e memória por contêiner, nenhum processo pesado sempre ligado.                                                                                             |
| Os arquivos do jogo são frágeis e também editados à mão na VPS (§7.3, §7.6)                   | Um único escritor, releitura logo antes de alterar, gravação atômica e cópia antes de cada gravação.                                                                                        |
| Socket do Docker = root na máquina (§10, §11.4)                                               | Um controller isolado e mínimo, com lista fixa de operações em um único contêiner.                                                                                                          |
| Servidor desligado na maior parte do tempo; a inicialização pode levar minutos (§1.1, §6.2.3) | Operações longas com estado visível em tempo real: um **supervisor** dentro da API + SSE.                                                                                                   |
| Administradores sem SSH precisam conseguir se recuperar (§4, §6.2.3)                          | Operações e grupos de mudanças persistidos, para que "Desfazer as últimas mudanças" seja um fluxo de primeira classe.                                                                       |
| O jogo pode ser ligado fora do dashboard (`unless-stopped`, §7.7)                             | O estado é **reconciliado** a partir da observação (contêiner + log), nunca só deduzido dos comandos do próprio dashboard.                                                                  |
| O backup das 03:00 usa os mesmos arquivos (§7.5)                                              | Um protocolo de trava compartilhado com um script bash, conferido antes de toda alteração.                                                                                                  |
| Nenhum espaço extra na VPS (decisão dos mantenedores)                                         | Sem homologação na VPS. Validação em produção numa janela combinada, com backup feito na hora, e autoverificação das pastas montadas ([ADR-0010](adr/0010-environments-and-simulation.md)). |
| Repositório público (§5, §10)                                                                 | Nenhum segredo, IP ou arquivo real de configuração; arquivos de teste sintéticos; o jogo é simulado no desenvolvimento e no CI.                                                             |
| Painel em até 2 s no 4G (§9)                                                                  | SPA com divisão de código por rota e orçamento de tamanho do bundle; sem servidor de SSR.                                                                                                   |

## 2. Contêineres e redes

```
                Internet
                   │ 80/443
┌──────────────────┴───────────────────┐
│ caddy        TLS, cabeçalhos de       │  rede: edge
│              segurança, serve o web   │
└──────────────────┬───────────────────┘
                   │ /api/* (HTTP + SSE)
┌──────────────────┴───────────────────┐  redes: edge, control
│ api          Fastify, SQLite, regras  │  volumes: dados do dashboard (rw),
│              de negócio, supervisor,  │  zomboid/Server (rw), zomboid/Logs (ro),
│              SSE                      │  game/steamapps (ro, com a Workshop),
└──────────────────┬───────────────────┘  run/ (trava + resultado do backup)
                   │ operações fixas,
                   │ segredo compartilhado
┌──────────────────┴───────────────────┐  rede: control (internal: true)
│ controller   lista fixa de operações  │  volume: /var/run/docker.sock
│              sobre a API do Docker    │
└──────────────────┬───────────────────┘
                   │ API do Docker (um único contêiner)
            ┌──────┴───────┐
            │ district-zero │  contêiner do jogo, gerido fora deste repositório
            └──────────────┘
```

- A rede `edge` liga o Caddy à API. A rede `control` é `internal: true` e só a API e o controller
  participam dela. O Caddy não alcança o controller, e o controller não tem saída para a internet.
- Só o Caddy publica portas (§11.6). A API e o controller não publicam nenhuma.
- A rede `web-proxy` tem só o Caddy deste projeto. Por ela ele repassa um segundo site da mesma VPS
  (`DZ_SECOND_SITE_DOMAIN`, opcional), que entra na rede pelo próprio compose.
- Todo contêiner tem `mem_limit` e `cpus`, `read_only: true` sempre que possível,
  `cap_drop: [ALL]`, `no-new-privileges` e roda com usuário sem privilégios (o controller usa o
  grupo dono do socket do Docker).

## 3. Estrutura do repositório

Monorepo com workspaces do Yarn 4, sem ferramenta extra de orquestração de build
([ADR-0001](adr/0001-monorepo-yarn-workspaces.md)).

```
apps/
  web/              SPA React (Vite)
  api/              API Fastify + CLI administrativa (mesmo código, dois pontos de entrada)
  controller/       Serviço mínimo com acesso ao Docker
packages/
  shared/           Esquemas Zod, contratos da API e do SSE, contrato do controller, constantes
deploy/
  compose.yaml             Compose de produção (caddy, api, controller)
  compose.local-game.yaml  Ambiente local com o jogo real, sob demanda (ADR-0010)
  local-game/              Arquivos de exemplo do jogo para esse ambiente (sem segredos)
  Caddyfile
  .env.example             Todas as variáveis, só com valores de exemplo
docs/
  prd-dashboard.md, architecture.md, adr/
```

Os pacotes usam o escopo `@dz/*` (`@dz/web`, `@dz/api`, `@dz/controller`, `@dz/shared`).

## 4. Backend: API

### 4.1 Estilo

**Monólito modular** organizado por funcionalidade, seguindo a regra de dependência da Clean
Architecture de forma enxuta: o domínio no centro, sem depender de framework, banco ou disco
([ADR-0002](adr/0002-api-modular-monolith.md)).

**Stack:** tudo no backend roda em **Node.js** (versão LTS fixada no `.nvmrc`) com **TypeScript**.
O Node é o ambiente que executa o código; o **Fastify** é a biblioteca que cuida das rotas HTTP
da API, rodando dentro do Node; o **SQLite** é o banco, acessado pelo Drizzle. O controller usa o
módulo `node:http` do próprio Node, sem framework.

```
apps/api/src/
  main.ts                 Ponto de entrada do servidor HTTP
  cli.ts                  Ponto de entrada da CLI administrativa (criar usuário, redefinir senha e 2FA)
  app/
    composition-root.ts   Liga os adaptadores aos módulos (injeção manual, sem contêiner de DI)
    http.ts               Instância do Fastify, plugins, tratamento de erros, hooks de autenticação
  modules/
    auth/                 login, TOTP, sessões, bloqueio, nova senha em ações sensíveis
    server/               supervisor, máquina de estados, energia, jogadores
    mods/                 instalados, busca na Workshop, instalar e remover, proteções
    world/                esquema e valores do SandboxVars.lua, validação e catálogo pt-BR (a gravação é do `changes`)
    changes/              pendências, grupos de mudanças, aplicar, desfazer
    activity/             registro de atividade, retenção do IP
    metrics/              coleta, agregação, consultas de histórico
    alerts/               cálculo dos alertas, "marcar como visto" e a consulta da versão do jogo
    backup/               trava do backup, leitura do resultado do backup
    auto-shutdown/        configuração do desligamento automático e o agendador que decide e pede o desligamento (F2)
  core/                   Puro, sem dependências, muito testado
    ini/                  leitor do district.ini e troca das linhas Mods=, WorkshopItems=, Map=
    lua/                  leitor do SandboxVars.lua, extração dos comentários, gravador
    mod-order/            ordem de dependências em Mods=, regra de inserção em Map=
    server-state/         máquina de estados (eventos → estado)
    auto-shutdown/        a decisão do desligamento automático: função pura dos dados da rodada para "contar, esperar ou desligar"
    log-markers/          leitores de SteamCMD, etapas de inicialização, SERVER STARTED, mods carregados
    workshop-registry/    leitor do `appworkshop_108600.acf`: a data da versão instalada de cada mod (aviso de atualização, MOD-08)
  platform/               Adaptadores (implementam as portas que os módulos declaram)
    db/                   conexão SQLite, esquema, migrações
    controller-client/    cliente HTTP do controller e o simulador (só fora de produção)
    steam/                cliente da Steam Web API e da fonte do `buildid` mais novo do jogo
    files/                gravação atômica, cópias, restrição de caminhos
    crypto/               cifragem do segredo TOTP (AES-256-GCM, chave do ambiente)
    clock/, events/, logger/, config/
```

Regras:

- `core/` não importa nada de I/O do Node, do Fastify ou do banco. São funções puras sobre texto e
  dados, testadas só com arquivos de exemplo.
- Um módulo conversa com outro só pelo serviço exportado, nunca pelo repositório dele.
- Os módulos dependem de **portas** (interfaces pequenas); `platform/` as implementa; os testes
  as trocam por versões falsas.

### 4.2 O que roda dentro do processo da API

Um processo Node, uma instância (o SQLite e a fila interna dependem disso; ver ADR-0002). Além do
servidor HTTP, ele roda:

| Componente                | Responsabilidade                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Supervisor**            | Mantém o estado do servidor atualizado: consulta o controller (~2 s), acompanha o log do contêiner durante a inicialização, transforma as observações em estado (§6.2.3), detecta "Com problema" e "ligado fora do dashboard".                                                                                                                                                                                                                                                                                                                                   |
| **Executor de operações** | Roda toda alteração (energia, gravação, aplicar pendências, desfazer) uma de cada vez, atrás de uma única trava interna, depois de conferir a trava do backup. Cada operação é salva com a etapa atual ([ADR-0003](adr/0003-server-supervisor-and-operations.md)).                                                                                                                                                                                                                                                                                               |
| **Barramento de eventos** | Emissor tipado dentro do processo. Os módulos publicam eventos; o endpoint SSE e o registro de atividade os recebem.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Coletores**             | Amostras de métricas, leitura periódica do `*_user.txt` para os jogadores, leitura do resultado do backup.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Agendador**             | Temporizadores simples: limpeza por retenção (IP 90 d, métricas 30 d, 20 cópias). O do **desligamento automático** (F2) é mais do que um temporizador: a cada 5 s ele reúne o que sabe (jogadores, estado do servidor, trava do backup, janela do backup, operação em andamento, gravações), pergunta à função pura de `core/auto-shutdown/` e, só com certeza e depois de ler os jogadores de novo, pede o desligamento ao **mesmo executor** do botão Desligar, com o autor "Sistema". A contagem fica só na memória: ao reiniciar a API ela recomeça do zero. |

### 4.3 Modelo de dados (primeira versão)

Todos os horários são gravados em UTC e exibidos em `America/Sao_Paulo`.

| Tabela                             | Uso                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                            | usuário (minúsculas, único), hash argon2id (PHC), `must_change_password` e validade da senha temporária, segredo TOTP cifrado, segredo pendente (ainda não confirmado) e sua validade, último passo TOTP aceito, contadores e data de bloqueio, datas                                                     |
| `sessions`                         | hash do token, usuário, `stage` (`totp_required`, `first_access` ou `active`), criação e último uso, IP, navegador, encerrada (data e motivo)                                                                                                                                                             |
| `activity`                         | data, autor (`NULL` = Sistema), ação, detalhes (JSON), IP (apagado após 90 d)                                                                                                                                                                                                                             |
| `change_sets`                      | grupo de mudanças aplicado em um ciclo do servidor: `pending`, `applying`, `applied`, `discarded`, `rolled_back`; no máximo um grupo aberto (`pending` ou `applying`); `kind` (`normal` ou `undo`), operação que aplicou e as chaves alteradas com o valor de antes e o gravado                           |
| `changes`                          | intenção (`mod.install`, `mod.remove`, `sandbox.set`), dados, alvo (`mod:<workshopId>`), autor, situação, quando e quem aplicou ou descartou                                                                                                                                                              |
| `operations`                       | `start`, `stop`, `restart`, `recover`, `write`: quem pediu, situação, etapa atual, erro                                                                                                                                                                                                                   |
| `server_observations`              | último `StartedAt`/`RestartCount` do contêiner, estado desejado, última versão do jogo conhecida                                                                                                                                                                                                          |
| `metric_samples`, `metric_rollups` | amostras brutas (retenção curta) e agregados por minuto (30 d)                                                                                                                                                                                                                                            |
| `backup_runs`                      | ocorrências do backup observadas pela API (`run:<início>`, `missed:<data>`, `invalid:<data do arquivo>`): situação, motivo, início e fim; a chave única faz a falha ser registrada na Atividade uma vez só                                                                                                |
| `alert_acks`                       | qual ocorrência de alerta foi marcada como vista, e por quem                                                                                                                                                                                                                                              |
| `settings`                         | configurações do dashboard, uma linha por chave (`key`, `value` em JSON, `updated_at`, `updated_by`; sem linha vale o padrão). Hoje guarda `auto_shutdown` (ativo e minutos) e `auto_shutdown.last_idle_stop` (o último desligamento por inatividade, de onde vem o "desligou por inatividade" do Painel) |

As cópias de arquivo (as 20 da §7.6) são arquivos no volume de dados do dashboard, não linhas no
banco.

### 4.4 Fluxos principais

**Ligar**: o executor pega a trava interna → confere a trava do backup → aplica os grupos de
mudanças pendentes (relê + troca as linhas + grava de forma atômica, §7.3) → `start` no controller
→ o supervisor acompanha o log: `Atualizando` → `Ligando` (etapas) → `Ligado`, ou `Falhou ao ligar`
no tempo limite → confere quais mods novos carregaram → registra na Atividade.

**Instalar um mod com o servidor desligado**: valida (detalhes na Steam, Mod IDs, dependências) →
executor → cópia → relê o `district.ini` → troca as três linhas → gravação atômica → Atividade.
**Com o servidor ligado**: a mesma intenção é salva como pendência, e nenhum arquivo é tocado (§7.1).

**Ciclo de reinício (§7.4)**: `stop` no controller (120 s para salvar) → espera o contêiner parar →
cópia → aplica as pendências → `start` → o mesmo acompanhamento do Ligar. Cada etapa é salva; se a
API reiniciar no meio, o supervisor retoma ou marca a operação como falha a partir do que observa.

**Desfazer as últimas mudanças**: pede a senha (AUT-07) → cria um novo grupo de mudanças com o
inverso do último aplicado (valores anteriores das mesmas chaves, nos dois arquivos) → aplica →
liga.

## 5. Backend: controller

([ADR-0006](adr/0006-minimal-docker-controller.md))

- Node + TypeScript, só `node:http`, Zod para as entradas, **sem SDK do Docker**: ele chama a API
  do Docker pelo socket Unix com uma lista de requisições escritas à mão.
- O nome do contêiner alvo vem do ambiente na inicialização. Nunca vem de uma requisição.
- Operações: `GET /state`, `GET /stats`, `POST /start`, `POST /stop` (tempo de espera fixo),
  `POST /restart`, `GET /logs` (em fluxo contínuo, uma linha JSON por linha de log), mais
  `GET /health` sem segredo. Qualquer outra coisa responde 404.
- `Authorization: Bearer <segredo>`, comparado em tempo constante, em tudo menos no `/health`. O
  segredo só existe no `.env`.
- Tamanho esperado: algumas centenas de linhas, com testes que conferem a lista exata de chamadas
  ao Docker que ele pode fazer.

## 6. Frontend

([ADR-0007](adr/0007-frontend-spa-architecture.md), [ADR-0011](adr/0011-shadcn-ui-tailwind.md);
estrutura detalhada em [`folder-structure.md`](folder-structure.md))

Componentes com **shadcn/ui** (Radix) + **Tailwind CSS v4**, usando os tokens `--dz-*` do design
como fonte da verdade.

```
apps/web/src/
  main.tsx
  app/            providers, roteador, estrutura da tela (menu, barra de ações, alertas),
                  proteções de autenticação e de dispositivo
  routes/         rotas finas (caminhos em inglês): carregam dados e montam as funcionalidades
  features/
    auth/ panel/ power/ mods/ world/ activity/ account/ alerts/
      api.ts        funções que chamam a API (sem React)
      keys.ts       chaves do cache do TanStack Query
      hooks/        hooks do TanStack Query e hooks de interface da funcionalidade
      components/   interface da funcionalidade
      utils/        funções puras (formatação, dados prontos para a tela)
      index.ts      o que a funcionalidade expõe
  shared/
    api/            cliente fetch (cookies, cabeçalho CSRF, mapeamento de erros), cliente SSE
    hooks/          hooks genéricos (useIsMobile, useCopyToClipboard…)
    ui/             componentes do design system (shadcn + componentes compartilhados)
    utils/          data e hora em America/Sao_Paulo, números pt-BR
```

- **SPA**, arquivos estáticos servidos pelo Caddy. Sem SSR: não há o que indexar, e o SSR exigiria
  um servidor Node na borda.
- **Dados do servidor** no TanStack Query. **Tempo real**: um único `EventSource` aberto pela
  estrutura da aplicação; os eventos gravam direto no cache (estado, métricas, jogadores) ou
  invalidam consultas (pendências, atividade, mods). Ao reconectar, todas as consultas ativas são
  refeitas.
- **Formulários**: React Hook Form + os esquemas Zod de `@dz/shared`. A tela Mundo é montada
  de forma genérica a partir de um esquema que a API extrai do `SandboxVars.lua` (`GET /api/world`).
- **Restrições do celular (§8.2)**: uma proteção de rota baseada em media query mostra "Esta área
  só está disponível no computador". É uma questão de experiência, não de segurança: a API não
  diferencia dispositivos.
- **Fronteiras**: uma `features/*` não importa o interior de outra; `shared/` não importa nenhuma
  funcionalidade. Garantido por regra de ESLint.
- Os textos são só em pt-BR, escritos nos componentes; sem biblioteca de i18n enquanto não houver
  um segundo idioma.

## 7. Pacote compartilhado e contratos

([ADR-0005](adr/0005-rest-zod-contracts-and-sse.md))

`@dz/shared` exporta esquemas Zod e os tipos derivados deles, usados **direto do código-fonte**
(sem build):

- `api/*`: esquemas de requisição e resposta de cada endpoint, usados pelo Fastify
  (`fastify-type-provider-zod`) e pelo cliente web;
- `events`: a união de todos os eventos SSE;
- `controller`: o contrato entre API e controller, num subcaminho separado
  (`@dz/shared/controller`) para nunca ir parar no bundle do navegador;
- `domain`: estados do servidor, tipos de alerta, tipos de mudança, limites.

## 8. Temas transversais

| Tema                                 | Abordagem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sessões                              | Token aleatório opaco (32 bytes em base64url) no cookie `__Host-dz_session`, com `Secure; HttpOnly; SameSite=Strict; Path=/` e sem `Domain`; só o SHA-256 do token vai para o banco. A sessão `active` expira após 30 dias sem uso (AUT-06): o último uso é gravado só quando passam mais de 5 minutos, e o cookie é reenviado junto. Os estágios do login (`totp_required`, `first_access`) vencem em 10 e 30 minutos, contados da criação, e cada promoção troca o token. Toda rota exige o estágio declarado em `config.access` e, sem declarar, exige `active`; são públicas só `/api/health`, `/api/auth/session`, `/api/auth/login` e `/api/auth/logout`. O fluxo SSE (`/api/events`) exige sessão `active` e é fechado, no sinal de vida seguinte (até 15 s), quando a sessão deixa de valer, inclusive por uma ação da CLI em outro processo. A API apaga as sessões encerradas ou vencidas há mais de 1 dia ao subir e a cada 24 h. |
| CSRF                                 | Três camadas: `SameSite=Strict`, corpo só em JSON e, em toda requisição que não seja `GET`, `HEAD` ou `OPTIONS` (as rotas públicas e o login incluídos), o cabeçalho próprio `X-DZ-CSRF: 1` (`CSRF_HEADER` no `@dz/shared`, mandado pelo cliente web) mais a conferência da origem: `Origin` igual a `DZ_PUBLIC_ORIGIN` ou, sem `Origin`, `Sec-Fetch-Site: same-origin`. Falhou: `403 CSRF_REJECTED`. Um `GET` nunca muda estado no servidor, em nenhum módulo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Senha em ações sensíveis (AUT-07)    | Os endpoints sensíveis (desfazer as últimas mudanças, trocar a senha, reconfigurar o 2FA) recebem a senha no corpo da requisição. Não há estado de "sessão elevada" para gerenciar. A remoção de mod saiu dessa lista (veja a nota abaixo da tabela).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Perfis de permissão (AUT-10, AUT-11) | Dois perfis fixos, `admin` e `operator`, numa coluna do usuário e na sessão. Um único ponto da API verifica a permissão de cada rota restrita, responde `403` e registra a tentativa na Atividade; o front só esconde e explica ([ADR-0018](adr/0018-permission-profiles.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Força bruta                          | Contadores de bloqueio salvos por usuário (sobrevivem a reinícios), mais `@fastify/rate-limit` por IP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| TOTP                                 | Segredo cifrado no banco com uma chave do ambiente, para que um vazamento do backup do banco não o exponha; o último passo de tempo aceito é guardado para recusar reuso.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Segurança dos arquivos               | Acesso restrito às pastas montadas, gravação atômica (arquivo temporário + fsync + rename na mesma pasta), cópia antes de gravar, validação antes de gravar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| CSP e imagens da Steam               | A CSP do Caddy é `default-src 'self'`; só o `img-src` abre exceção, para os hosts das prévias da Workshop (`PREVIEW_HOSTS` em `apps/api/src/platform/steam/hosts.ts`, em `https`). A API só entrega a URL da prévia se o host estiver na lista (senão vira `null`), e um teste compara a lista com o `Caddyfile`. Script, estilo, conexão e fonte continuam só `'self'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Trava do backup                      | Diretório de trava criado com `mkdir` (operação atômica) em `run/`, com dono e horário, usado do mesmo jeito pelo bash e pelo Node; considerado abandonado após um tempo limite.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Horário                              | UTC no banco; `America/Sao_Paulo` na interface e no cálculo da janela das 03:00.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Logs da aplicação                    | JSON estruturado (pino, que o Fastify já usa), ocultando cookies, senhas e o conteúdo do `.ini`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Configuração                         | Um único objeto de configuração validado com Zod a partir das variáveis de ambiente; o processo não sobe se faltar alguma. As variáveis do projeto levam o prefixo `DZ_` (exceto `NODE_ENV`, `HOST`, `PORT` e `LOG_LEVEL`) e só `platform/config/` lê `process.env`, garantido por regra de lint.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Por que remover mod não pede a senha (2026-12-19).** A senha de novo (AUT-07) fica nas ações que
a pessoa não consegue desfazer sozinha ou que mexem na conta. A remoção de mod gerava mais atrito do
que proteção: ela já exige a confirmação do aviso de perda, passa pelas checagens de mapa em uso,
dependentes e backup recente, grava uma cópia do arquivo antes, aparece na Atividade com o autor e se
desfaz instalando o mod de novo. A rota continua exigindo sessão e CSRF; só o pedido extra da senha
saiu.

## 9. Ambientes, testes e desenvolvimento local

([ADR-0010](adr/0010-environments-and-simulation.md))

| Ambiente                       | Onde roda                               | Jogo                                                            |
| ------------------------------ | --------------------------------------- | --------------------------------------------------------------- |
| Local                          | máquina de quem desenvolve              | simulador dentro da API                                         |
| Local com jogo real (opcional) | máquina de quem desenvolve, sob demanda | a mesma imagem do jogo de produção, com arquivos de exemplo     |
| CI                             | GitHub, a cada PR                       | simulador; contêiner descartável para o controller              |
| Produção                       | VPS                                     | servidor real; também é onde acontece a **janela de validação** |

Não existe ambiente na VPS além da produção.

| Nível           | O quê                                                                                                                                                   | Ferramenta                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Unidade         | `core/` (ini, lua, ordem dos mods, máquina de estados, leitores de log) com arquivos sintéticos                                                         | Vitest                                                     |
| Módulo          | serviços com portas falsas e o simulador do controller com relógio falso                                                                                | Vitest                                                     |
| HTTP            | rotas via `fastify.inject`, incluindo autenticação e CSRF                                                                                               | Vitest                                                     |
| Steam           | cliente da Steam contra respostas reais gravadas                                                                                                        | Vitest + MSW                                               |
| Arquivos        | gravação atômica, cópias e releitura em pastas temporárias reais                                                                                        | Vitest                                                     |
| Controller      | Docker real do CI com um contêiner descartável; confere a lista de operações                                                                            | Vitest + Testcontainers                                    |
| Front           | componentes, com `/api` e SSE simulados                                                                                                                 | Vitest + Testing Library + MSW                             |
| SSE pelo Caddy  | compose com o simulador; os eventos chegam sem buffer                                                                                                   | Vitest + `fetch`                                           |
| Validação final | funcionalidades que gravam arquivos ou mexem na energia, no servidor real, numa janela sem jogadores e com backup feito na hora (checklist no ADR-0010) | manual                                                     |
| Acessibilidade  | axe nos testes de componente                                                                                                                            | Vitest + vitest-axe                                        |
| Ponta a ponta   | navegador + API com o simulador                                                                                                                         | adiado para a F3 ([ADR-0013](adr/0013-defer-e2e-tests.md)) |

`yarn dev` roda o Vite e a API em modo watch com o simulador (`DZ_CONTROLLER_MODE=simulated`) e uma
pasta local com arquivos de exemplo. Ninguém precisa do jogo para trabalhar no dia a dia. O
simulador é recusado pela configuração em produção, e o Painel mostra uma faixa "Simulação"
sempre que ele está ativo.

Em produção, a API faz uma **autoverificação** ao iniciar: cria, renomeia e apaga um arquivo
temporário em `zomboid/Server`, confere o dono e o acesso às outras pastas. Se algo falhar, ela
recusa gravações e o Painel mostra o motivo.

## 10. Build e publicação

- `web`: build do Vite copiado para uma imagem do Caddy (build em estágios).
- `api` e `controller`: empacotados com o esbuild (um `build.mjs` curto em cada app) em um
  arquivo cada; o SQLite é o `node:sqlite` do próprio Node ([ADR-0008](adr/0008-sqlite-access-library.md)),
  e o argon2 é o `crypto.argon2` do próprio Node (estável no Node 26), então a API não tem nenhum
  módulo nativo. As dependências de produção são instaladas com
  `yarn workspaces focus --production`. O tsup ficou de fora porque deixou de ser mantido
  ativamente.
  Imagem base `node:<lts>-slim` (glibc, para evitar surpresas com módulos nativos no musl).
- Publicação manual, sempre de uma tag da `main` (§12, [ADR-0012](adr/0012-branches-and-releases.md)):
  `git checkout vX.Y.Z && docker compose -f deploy/compose.yaml up -d --build`.
- Fluxo: branch de trabalho → PR para a `develop` → PR de release para a `main` → tag.

## 11. Riscos e pontos a validar cedo

Podem mudar o desenho e devem ser conferidos antes ou durante as primeiras tarefas:

1. **Desligamento controlado.** _Respondido: salva bem dentro dos 120 s._ O `entrypoint.sh` do
   servidor inicia o jogo com `exec`, então ele recebe o SIGTERM direto; o compose dá 120 s
   (`stop_grace_period`); e uma edição do `.ini` feita com o jogo parado já se manteve depois de
   religar. O log real da parada de 2026-12-05 (contêiner recriado pelo compose, que envia
   SIGTERM; o novo contêiner foi criado às 20:25:47) mostra o mundo salvo 48 ms depois do início
   do desligamento e o processo encerrado em 8,3 s
   (`apps/api/test/fixtures/logs/2026-12-05_18-43_DebugLog-server.txt`, linhas 4464 a 4481):

   ```text
   [05-12-26 20:25:38.328] LOG  : General      f:2131 st:225,089,531> Shutdown handling started.
   [05-12-26 20:25:38.376] LOG  : General      f:2131 st:225,089,579> Saving finish.
   [05-12-26 20:25:45.239] LOG  : General      f:2131 st:225,096,441> The id_manager_data.bin file is saved.
   [05-12-26 20:25:46.666] LOG  : General      f:2131 st:225,097,869> Shutdown handling finished.
   ```

   O controller não precisa enviar `quit`: o `stop?t=120` do ADR-0006 basta. As linhas
   `Shutdown handling started.` e `Shutdown handling finished.` servem para o leitor de log
   marcar o desligamento.

2. **Dono dos arquivos.** _Respondido._ O jogo roda como o usuário `pz`, **UID 1000**
   (`Dockerfile` do servidor). A API roda com o mesmo UID/GID. A autoverificação na inicialização
   confere isso em produção sem tocar nos arquivos reais.
3. **Rename atômico em bind mounts.** _Respondido._ O servidor monta `./game` e `./zomboid` como
   pastas. A API monta subpastas, nunca arquivos isolados. Por isso a versão do jogo é lida
   montando `game/steamapps` inteira (só leitura), e não o `appmanifest_380870.acf` sozinho: o
   SteamCMD substitui esse arquivo ao atualizar, e uma montagem de arquivo isolado continuaria
   mostrando a versão antiga.
4. **O que são as "métricas" (PAI-02).** _Respondido._ Do contêiner do jogo, como o `medir.sh`
   já faz hoje (CPU e RAM via `docker stats`), mais rede pelo mesmo `docker stats` e disco pelo
   volume do jogo. Quando o dashboard passar a coletar, o cron do `medir.sh` pode ser desligado
   (§13, item 8).
5. **Detecção de "Com problema".** Depende de o `StartedAt`/`RestartCount` do contêiner mudar sem
   uma operação nossa. Confirmar no ambiente local com o jogo real.
6. **Formato do log e particularidades da B42.** As marcas de inicialização e o formato do `Mods=`
   precisam vir de logs e arquivos reais (sem dados sensíveis) antes de escrever os leitores.
   _Amostras coletadas_ em `apps/api/test/fixtures/` (o README de lá diz a origem de cada uma e o
   que ainda falta). O log do contêiner e o `DebugLog-server.txt` do jogo têm formatos diferentes:
   o arquivo põe a data no começo de cada linha e um ponto no fim da mensagem.
7. **SSE pelo Caddy.** Confirmar que o fluxo não fica retido em buffer e que tempos de inatividade
   não derrubam a conexão (enviar um sinal de vida a cada ~15 s).
8. **Dados da Steam.** Os Mod IDs vêm do texto da descrição do item, e as dependências, dos itens
   filhos; os dois precisam ser validados com itens reais da Workshop (KI5 + `damnlib`).

## 12. Índice de decisões

| ADR                                                  | Decisão                                                                                         | Status                |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------- |
| [0001](adr/0001-monorepo-yarn-workspaces.md)         | Monorepo com workspaces do Yarn 4, sem Turbo/Nx, pacotes internos usados direto do código-fonte | Aceito                |
| [0002](adr/0002-api-modular-monolith.md)             | API como monólito modular de instância única, com Clean Architecture enxuta                     | Aceito                |
| [0003](adr/0003-server-supervisor-and-operations.md) | Supervisor dentro da API + operações em fila e persistidas                                      | Aceito                |
| [0004](adr/0004-pending-changes-as-intents.md)       | Pendências salvas como intenções em grupos de mudanças                                          | Aceito                |
| [0005](adr/0005-rest-zod-contracts-and-sse.md)       | REST + contratos Zod compartilhados, SSE para tempo real                                        | Aceito                |
| [0006](adr/0006-minimal-docker-controller.md)        | Controller mínimo sobre a API do Docker, sem SDK                                                | Aceito                |
| [0007](adr/0007-frontend-spa-architecture.md)        | SPA organizada por funcionalidade, TanStack Query + SSE, sem store global                       | Aceito                |
| [0008](adr/0008-sqlite-access-library.md)            | Drizzle ORM sobre SQLite                                                                        | Aceito                |
| [0009](adr/0009-fake-game-container.md)              | Contêiner de jogo falso para desenvolvimento e E2E                                              | Substituído pelo 0010 |
| [0010](adr/0010-environments-and-simulation.md)      | Ambientes (sem homologação na VPS), simulação por fronteira e janela de validação em produção   | Aceito                |
| [0011](adr/0011-shadcn-ui-tailwind.md)               | shadcn/ui + Tailwind CSS, com os tokens do design                                               | Aceito                |
| [0012](adr/0012-branches-and-releases.md)            | Fluxo de branches (`develop` → `main`), revisão por PR e releases                               | Aceito                |
| [0013](adr/0013-defer-e2e-tests.md)                  | Adiar os testes de ponta a ponta com Playwright para a F3                                       | Aceito                |
| [0014](adr/0014-game-update-detection.md)            | Detectar a nova versão do jogo pelo `api.steamcmd.net`, com falha silenciosa                    | Aceito                |
| [0017](adr/0017-player-history.md)                   | Histórico de jogadores: só nome e horários, 90 dias, tela só do computador (BKP-04)             | Aceito                |
| [0018](adr/0018-permission-profiles.md)              | Perfis de permissão: Administrador e Operador, verificados na API, mudança só pela CLI          | Aceito                |

O proxy reverso compartilhado (PRD §16, #1) foi resolvido assim: o Caddy deste projeto continua dono
das portas 80 e 443 e repassa também um segundo site da VPS, opcional.

Continuam em aberto no PRD (§16) e não são decididos aqui: tempos limite (#3), "Criar backup agora" (#5)
e domínio (#11). As decisões que aparecem durante as tarefas estão no [backlog](backlog.md).
