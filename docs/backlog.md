# Backlog · quebra de tarefas

**Status:** Aprovado em 2026-12-06. Cada tarefa vira uma issue escrita conforme o
[guia das issues](issue-guide.md).
**Base:** [PRD](prd-dashboard.md), [arquitetura](architecture.md), [ADRs](adr/),
[estrutura de pastas](folder-structure.md) e o Specs do design.

---

## 1. Como ler

- **Fase** → **Épico** → **Tarefa**. Cada tarefa vira uma issue no GitHub, em português.
- Cada épico de funcionalidade segue a mesma ordem, para front e back se encaixarem:
  **contrato (`shared`) → back (`api`/`controller`) → front (`web`)**. Os testes de ponta a
  ponta com Playwright foram adiados para a F3 ([ADR-0013](adr/0013-defer-e2e-tests.md)).
- **Camada**: `shared`, `api`, `controller`, `web`, `e2e`, `infra`, `docs`, `ops` (no GitHub, a label
  `layer:<camada>`).
- **`[VPS]`** e camada **`ops`** = ação na VPS. Só acontece com o "sim" explícito, na hora da implantação (PRD §13).
- **Depende de**: o que precisa estar pronto antes. "—" = pode começar a qualquer momento.

### Como fica no GitHub

| Item                | Proposta                                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Marcos (milestones) | `F0 · Fundação`, `F1 · MVP`, `F2 · Mundo`, `F3 · Extras`                                                                                       |
| Épicos              | Uma issue por épico, com as tarefas como sub-issues                                                                                            |
| Labels (em inglês)  | `layer:*` (a camada da tarefa: `layer:api`, `layer:web`, `layer:ops`…), `type:task` / `type:epic` / `type:bug` / `type:spike`, `accessibility` |
| Project             | Colunas: Backlog → Pronto para começar → Em andamento → Em revisão (PR) → Na develop → Lançado                                                 |
| Branch e PR         | Uma branch por tarefa, PR para a `develop` (ADR-0012)                                                                                          |

---

## 2. Visão geral e ordem

```mermaid
flowchart LR
  F0["F0 · Fundação"] --> E1["E1 · Plataforma da API"]
  F0 --> E2["E2 · Plataforma do front"]
  E1 --> E3["E3 · Autenticação e conta"]
  E2 --> E3
  F0 --> E4["E4 · Controller"]
  E3 --> E5["E5 · Estado e energia"]
  E4 --> E5
  E4 --> E6["E6 · Jogadores e métricas"]
  E5 --> E7["E7 · Pendências e arquivos"]
  E7 --> E8["E8 · Mods"]
  E5 --> E9["E9 · Alertas e backup"]
  E1 --> E10["E10 · Atividade"]
  E8 --> E11["E11 · Implantação e validação"]
  E6 --> E11
  E9 --> E11
  E10 --> E11
```

**Caminho crítico:** F0 → E1/E2 → E3 → E4/E5 → E7 → E8 → E11.
E6, E9 e E10 podem andar em paralelo assim que as dependências deles estiverem prontas.

---

## 3. Fase 0 · Fundação

Configura o repositório e o projeto antes de qualquer funcionalidade. Ao fim da F0, um PR vazio
já passa por lint, typecheck, testes, build e gitleaks, e nada entra na `main` ou na
`develop` sem PR.

| ID    | Tarefa                                                                                                                                                                                                                                                                             | Camada | Depende de               | Pronto quando                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------ | ---------------------------------------------------------------------------------- |
| F0-01 | Criar a `develop` e torná-la a branch padrão                                                                                                                                                                                                                                       | infra  | —                        | PRs novos apontam para a `develop` por padrão                                      |
| F0-02 | Base do monorepo: Yarn 4 versionado (`yarnPath`), workspaces, `.nvmrc` + `engines`, `.editorconfig`, `.gitignore`, `tsconfig.base.json` estrito                                                                                                                                    | infra  | F0-01                    | `yarn install` limpo; `yarn typecheck` roda                                        |
| F0-03 | Esqueleto das quatro workspaces: `web` (Vite + React + TS, página provisória), `api` (Fastify com `GET /api/health`), `controller` (`node:http` com `/health`), `shared` (um esquema usado pelo `web` e pela `api`)                                                                | todas  | F0-02                    | `yarn build` gera as três apps; `web` e `api` importam o `shared`                  |
| F0-04 | ESLint + Prettier: regras de TS e React, e as fronteiras dos ADRs (`core` sem I/O, `features` isoladas, `shared` sem `features`)                                                                                                                                                   | infra  | F0-03                    | `yarn lint` passa; um import proibido de propósito falha                           |
| F0-05 | Vitest em cada workspace, com cobertura                                                                                                                                                                                                                                            | infra  | F0-03                    | `yarn test` roda um teste em cada workspace                                        |
| F0-06 | Hooks locais (lefthook): lint, typecheck e testes antes do commit; commitlint na mensagem                                                                                                                                                                                          | infra  | F0-04, F0-05             | Commit fora do Conventional Commits é recusado                                     |
| F0-07 | CI no GitHub Actions: `install --immutable`, lint, typecheck, testes, build, gitleaks, cache do Yarn e o job de resumo (ADR-0012)                                                                                                                                                  | infra  | F0-06                    | O PR mostra os checks; PR só de `docs/` passa rápido                               |
| F0-09 | Rulesets da `main` e da `develop` (ADR-0012): PR obrigatório, check obrigatório, sem force push, métodos de merge, **sem exceções**                                                                                                                                                | infra  | F0-07                    | Push direto é recusado; PR sem CI verde não pode ser mergeado                      |
| F0-10 | Dependabot (npm, GitHub Actions, Docker), apontando para a `develop`, com atualizações agrupadas                                                                                                                                                                                   | infra  | F0-07                    | O primeiro PR do Dependabot aponta para a `develop`                                |
| F0-11 | Organização: modelos de issue (tarefa, épico, spike, bug, seguindo o guia das issues), labels, milestones e o Project. Os modelos de PR já existem em `.github/`                                                                                                                   | infra  | F0-01                    | Issue nova usa o modelo; o Project existe com as colunas                           |
| F0-12 | Completar o `README` (português: como rodar, scripts), `CONTRIBUTING` (português, fluxo do ADR-0012), `LICENSE` (MIT), `SECURITY.md`                                                                                                                                               | docs   | F0-01                    | Arquivos na `develop`                                                              |
| F0-13 | Docker: Dockerfiles em estágios (`web` → imagem do Caddy, `api`, `controller`), base `node:<lts>-slim`, usuário sem privilégio (UID 1000 na `api`); `deploy/compose.yaml` com as redes `edge` e `control` e limites; Caddyfile provisório; `.env.example`; build das imagens no CI | infra  | F0-03                    | `docker compose build` funciona local e no CI                                      |
| F0-14 | **Spike** Drizzle + `node:sqlite` ou better-sqlite3 (ADR-0008): tabela, migração na inicialização, build na imagem slim                                                                                                                                                            | api    | F0-13                    | Funciona dentro da imagem; resultado registrado no ADR-0008                        |
| F0-15 | Base visual: Tailwind v4 + shadcn + `theme.css` com os tokens `--dz-*` do Specs + Geist servida pelo build                                                                                                                                                                         | web    | F0-03                    | Página provisória usa os tokens; axe sem erros                                     |
| F0-16 | **[VPS]** Coletar amostras reais, sem dados sensíveis: logs de inicialização normal, com atualização, com download de mod, com falha e de desligamento; trecho do `*_user.txt`; `district.ini` reduzido                                                                            | ops    | — (sessão local com SSH) | Arquivos de exemplo no repositório, revisados sem IP, nomes de jogadores ou senhas |
| F0-17 | **[VPS]** Testar a restauração completa do backup numa pasta temporária                                                                                                                                                                                                            | ops    | —                        | Mundo, `Server` e `db` restaurados e conferidos; registrado no runbook             |

---

## 4. Fase 1 · MVP

### E1 · Plataforma da API

A base que todos os módulos usam.

| ID    | Tarefa                                                                                                             | Camada      | Depende de   | Pronto quando                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------ | ----------- | ------------ | ----------------------------------------------------------------- |
| E1-01 | Configuração tipada: Zod sobre as variáveis de ambiente; não sobe se faltar alguma; recusa o simulador em produção | api         | F0-03        | Teste cobre variável faltando e simulador em produção             |
| E1-02 | Logger (pino) ocultando cookies, senhas e conteúdo do `.ini`                                                       | api         | E1-01        | Teste confirma a ocultação                                        |
| E1-03 | Fastify: validação com Zod, formato único de erro (`shared/errors`), raiz de composição                            | api, shared | E1-01        | Erro de validação devolve o formato padrão                        |
| E1-04 | Banco: schema inicial, migrações automáticas na inicialização, modo WAL                                            | api         | F0-14, E1-03 | Banco novo é criado e migrado ao subir                            |
| E1-05 | Barramento de eventos + `GET /api/events` (SSE) com sinal de vida a cada 15 s; união de eventos no `shared`        | api, shared | E1-03        | Cliente de teste recebe eventos e o sinal de vida                 |
| E1-06 | Módulo de atividade (base): registra ação, autor (ou "Sistema"), data e IP                                         | api         | E1-04        | Outros módulos conseguem registrar; teste cobre o autor "Sistema" |
| E1-07 | Autoverificação das pastas montadas; bloqueia gravações e informa o motivo se falhar (ADR-0010)                    | api         | E1-03        | Teste com pasta sem permissão bloqueia gravações                  |
| E1-08 | Estrutura da CLI administrativa (os comandos entram no E3)                                                         | api         | E1-04        | `cli --help` roda dentro do contêiner                             |

### E2 · Plataforma do front

A casca que todas as telas usam.

| ID    | Tarefa                                                                                                                                    | Camada      | Depende de   | Pronto quando                                                          |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------ | ---------------------------------------------------------------------- |
| E2-01 | Roteador com as rotas do Specs + layout (SideNav, área de alertas, barra de ações)                                                        | web         | F0-15        | Navegação entre telas provisórias funciona                             |
| E2-02 | Cliente da API: fetch tipado, cabeçalho de CSRF, erros traduzidos para pt-BR                                                              | web, shared | E1-03        | Teste cobre sucesso, erro de validação e 401                           |
| E2-03 | Cliente SSE: eventos atualizam o cache do TanStack Query; refaz as consultas ao reconectar; estado "offline"                              | web         | E1-05, E2-02 | Teste com MSW cobre evento, queda e volta                              |
| E2-04 | Proteções de rota: exige login; `useIsMobile` + `DesktopOnlyNotice`                                                                       | web         | E2-01        | No celular, rota só de computador mostra o aviso                       |
| E2-05 | Primitivos do shadcn usados pelo design (Button, Dialog, Drawer, Select, Switch, Tabs, Tooltip, Toast, Skeleton, InputOTP), com os tokens | web         | F0-15        | Cada um com teste de acessibilidade básico                             |
| E2-06 | Componentes compartilhados: StatusBadge, Banner, ConfirmDialog/BottomSheet, EmptyState, NumberField pt-BR                                 | web         | E2-05        | Comportamento do Specs (ícone + texto, foco na ação segura, Esc fecha) |
| E2-07 | Utilitários: datas em `America/Sao_Paulo`, números pt-BR                                                                                  | web         | —            | Testes de formatação                                                   |
| E2-08 | Handlers MSW da `/api` e do SSE para os testes de componentes                                                                             | web         | E2-02        | Usados pelos testes das telas                                          |

### E3 · Autenticação e conta

PRD: AUT-01 a AUT-09, ATV-02. Critérios de aceite 1, 2 e 3.

| ID    | Tarefa                                                                                                                                                                           | Camada | Depende de   | Pronto quando                                                                             |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------ | ----------------------------------------------------------------------------------------- |
| E3-01 | Contratos de autenticação e conta                                                                                                                                                | shared | E1-03        | Esquemas usados pela API e pelo web                                                       |
| E3-02 | Tabelas `users` e `sessions` + CLI: criar usuário com senha temporária                                                                                                           | api    | E1-04, E1-08 | Usuário criado pela CLI consegue o primeiro acesso                                        |
| E3-03 | Login com senha (argon2), limite de tentativas e bloqueio persistido, limite por IP                                                                                              | api    | E3-02        | Bloqueio sobrevive a um reinício da API                                                   |
| E3-04 | TOTP: verificar código, recusar código reutilizado, segredo cifrado no banco                                                                                                     | api    | E3-02        | Teste com relógio falso cobre reuso e janela de tempo                                     |
| E3-05 | CLI: redefinir senha e 2FA de um administrador (nova senha temporária, apaga o segredo TOTP, encerra as sessões dele). Substitui os códigos de recuperação (PRD AUT-04 e AUT-05) | api    | E3-02, E3-04 | Depois do comando, o login seguinte refaz o primeiro acesso; fica registrado na Atividade |
| E3-06 | Primeiro acesso: senha temporária → nova senha → QR/chave → confirmar código                                                                                                     | api    | E3-03, E3-04 | Fluxo completo testado                                                                    |
| E3-07 | Sessões: cookie `Secure; HttpOnly; SameSite=Strict`, expira após 30 dias sem uso, checagem de `Origin`, sair                                                                     | api    | E3-03        | Testes de expiração e de CSRF                                                             |
| E3-08 | Reconfirmação de senha para ações sensíveis (função reutilizável)                                                                                                                | api    | E3-03        | Usada pelos módulos de mods e pendências                                                  |
| E3-09 | Conta: trocar senha, reconfigurar 2FA, listar sessões, encerrar as outras                                                                                                        | api    | E3-07, E3-08 | Eventos de segurança na Atividade                                                         |
| E3-10 | Telas: login, código do autenticador, bloqueio, sessão expirada                                                                                                                  | web    | E2-06, E3-07 | Fluxos do design, no computador e no celular                                              |
| E3-11 | Tela de primeiro acesso (QR code, chave manual com copiar, código de 6 dígitos)                                                                                                  | web    | E3-06, E3-10 | A chave só aparece durante o primeiro acesso                                              |
| E3-12 | Tela Conta                                                                                                                                                                       | web    | E3-09        | Trocar senha e 2FA pedem a senha de novo                                                  |

### E4 · Controller

| ID    | Tarefa                                                                                                                               | Camada     | Depende de   | Pronto quando                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------------ | ------------------------------------------------------------- |
| E4-01 | Contrato API ↔ controller (`@dz/shared/controller`)                                                                                  | shared     | F0-03        | Fora do bundle do navegador                                   |
| E4-02 | Servidor `node:http` + autenticação por segredo (tempo constante); qualquer outra rota é 404                                         | controller | E4-01        | Teste sem segredo, com segredo errado e com rota desconhecida |
| E4-03 | Cliente da API do Docker com a lista fixa: estado, estatísticas, ligar, desligar (120 s), reiniciar, log (separando stdout e stderr) | controller | E4-02        | Nome do contêiner só vem do ambiente                          |
| E4-04 | Testes contra Docker real no CI (Testcontainers, contêiner descartável) + teste da lista exata de chamadas                           | controller | E4-03        | Passa no CI                                                   |
| E4-05 | Imagem endurecida (somente leitura, sem capacidades, sem privilégio) + serviço no compose (rede `control`, socket, grupo do socket)  | infra      | E4-03, F0-13 | Sobe no compose e responde à API                              |

### E5 · Estado do servidor e energia

PRD: PAI-01, PAI-04 a PAI-06, §6.2.3, §7.4. Critérios de aceite 4 e 5.

| ID    | Tarefa                                                                                                                          | Camada      | Depende de          | Pronto quando                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------- | --------------------------------------------------------------- |
| E5-01 | `core/log-markers`: reconhece SteamCMD, etapas de carregamento, `SERVER STARTED` e mods carregados                              | api         | F0-16               | Testes com as amostras reais                                    |
| E5-02 | `core/server-state`: função de estado pura, com todos os estados e transições do Specs                                          | api, shared | E5-01               | Teste para cada transição da tabela do Specs                    |
| E5-03 | Cliente do controller + simulador com cenários (ADR-0010)                                                                       | api         | E4-01               | Simulador cobre ligar, atualizar, falhar, travar, mod com falha |
| E5-04 | Supervisor: consulta o estado, acompanha o log, reconcilia, detecta "Com problema" e "ligado fora do dashboard", publica no SSE | api         | E5-02, E5-03, E1-05 | Testes com o simulador e relógio falso                          |
| E5-05 | Trava do backup: protocolo `mkdir` compartilhado com o script, leitura e tomada, tempo limite                                   | api         | E1-07               | Teste de trava ocupada e abandonada                             |
| E5-06 | Executor de operações: uma por vez, tabela `operations`, retomada depois de a API reiniciar                                     | api         | E5-04, E5-05        | Teste da API reiniciando no meio de um reinício                 |
| E5-07 | Endpoints ligar, desligar e reiniciar, com pré-condições; devolve os jogadores online para a confirmação                        | api         | E5-06, E6-01        | `409` durante outra operação ou backup                          |
| E5-08 | "Falhou ao ligar": tempos limite (PRD §16 #3) e últimas linhas do log                                                           | api         | E5-04               | Teste com o simulador                                           |
| E5-09 | Versão instalada do jogo (lida em `game/steamapps`) e tempo ligado                                                              | api         | E5-04               | Aparece no estado do servidor                                   |
| E5-10 | Painel no computador: StatusBadge, ServerStepper, PowerControls, confirmação com jogadores, versão e tempo ligado               | web         | E5-07, E2-06        | Os 12 estados do design                                         |
| E5-11 | Tela de falha ao ligar: log, atalho para o log completo e "Desfazer as últimas mudanças e tentar de novo"                       | web         | E5-08, E7-07        | Ação pede a senha                                               |
| E5-12 | Painel no celular: estado, ligar e desligar com BottomSheet, rodapé fixo sem cobrir o conteúdo                                  | web         | E5-10               | Os 6 estados de celular do design                               |

### E6 · Jogadores e métricas

PRD: PAI-02, PAI-03.

| ID    | Tarefa                                                                                                                 | Camada      | Depende de   | Pronto quando                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------- | ----------- | ------------ | -------------------------------------------------- |
| E6-01 | Jogadores online a partir do `*_user.txt` (leitor puro + leitura periódica)                                            | api         | F0-16        | Testes com a amostra real                          |
| E6-02 | Coleta de métricas pelo controller (CPU, memória, rede) e disco pelo volume; amostras, agregados e retenção de 30 dias | api         | E4-03, E1-04 | Dados aparecem no banco e são limpos pela retenção |
| E6-03 | Endpoint de histórico (1 h, 24 h, 7 d) + eventos SSE                                                                   | api, shared | E6-02        | Teste dos três intervalos                          |
| E6-04 | **Spike**: biblioteca de gráficos (ADR-0011)                                                                           | web         | E2-05        | Decisão registrada no ADR-0011                     |
| E6-05 | MetricCard, HistoryChart (com buracos rotulados) e lista de jogadores                                                  | web         | E6-03, E6-04 | Igual ao design; carregamento sob demanda          |

### E7 · Pendências e gravação de arquivos

PRD: §7.1 a §7.7, MOD-06. Critérios de aceite 6, 7, 8, 10 e 11.

| ID    | Tarefa                                                                                                                                                 | Camada      | Depende de       | Pronto quando                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ---------------- | ---------------------------------------------- |
| E7-01 | `core/ini`: lê o `district.ini` e troca só `Mods=`, `WorkshopItems=` e `Map=`, preservando o resto byte a byte                                         | api         | F0-16            | Teste compara o arquivo inteiro antes e depois |
| E7-02 | `core/mod-order`: mod depois das dependências em `Mods=`; mapa antes de `Muldraugh, KY`                                                                | api         | E7-01            | Testes das regras                              |
| E7-03 | `platform/files`: gravação atômica, 20 cópias, acesso só às pastas montadas                                                                            | api         | E1-07            | Teste com pastas temporárias reais             |
| E7-04 | Modelo de pendências: `change_sets`, `changes`, intenções `mod.install` e `mod.remove`                                                                 | api, shared | E1-04            | Esquemas no `shared`                           |
| E7-05 | Aplicar: grava na hora com o servidor desligado; pendente com ele ligado; aplica antes de qualquer Ligar e no desligar/reiniciar; relê o arquivo antes | api         | E7-01..04, E5-06 | Nenhuma gravação com o servidor ligado (teste) |
| E7-06 | Descartar uma ou todas; aviso de pendências do outro usuário; conflito na mesma chave                                                                  | api         | E7-05            | Descartes na Atividade                         |
| E7-07 | "Desfazer as últimas mudanças" (com senha) e tentar ligar de novo                                                                                      | api         | E7-05, E3-08     | Volta as chaves nos arquivos e liga            |
| E7-08 | Alertas "Alterações pendentes" e "Pendências não aplicadas" + PendingChanges com descartar                                                             | web         | E7-06, E2-06     | Mostra o autor de cada mudança                 |
| E7-09 | Testes de integração: edição externa, jogo reescrevendo o arquivo, descarte, desfazer                                                                  | api         | E7-07            | Passa no CI                                    |

### E8 · Mods

PRD: MOD-01 a MOD-07. Critério de aceite 9.

| ID    | Tarefa                                                                                                           | Camada      | Depende de          | Pronto quando                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------- | ----------- | ------------------- | -------------------------------------------------- |
| E8-01 | Cliente da Steam: busca, detalhes, itens obrigatórios, Mod IDs na descrição; respostas reais gravadas para o MSW | api         | E1-03               | Testes sem rede, com itens reais (KI5 + `damnlib`) |
| E8-02 | Lista de instalados: `district.ini` + pasta da Workshop + `mod.info`                                             | api         | E7-01               | Inclui "Será baixado ao ligar"                     |
| E8-03 | Instalar: Mod IDs editáveis, dependências faltando, cria a intenção                                              | api, shared | E7-05, E8-01        | Grava ou vira pendência conforme o estado          |
| E8-04 | Remover com as proteções: aviso, cópia + backup recente, bloqueio por mapa em uso, dependentes, senha            | api         | E7-05, E9-02, E3-08 | Remoção do mod do mapa em uso é bloqueada          |
| E8-05 | Situação depois de ligar: "Carregado" ou "Não carregou", lida no log                                             | api         | E5-01, E5-04        | Aviso quando um mod novo não carrega               |
| E8-06 | Aba Instalados: ModCard, ModStatus, RemoveModDialog                                                              | web         | E8-02, E8-04        | Igual ao design                                    |
| E8-07 | Aba Workshop: busca, ordenação e página na URL, selo "Instalado", InstallModDialog                               | web         | E8-01, E8-03        | Igual ao design                                    |
| E8-09 | Decidir a fase do "Verificar atualizações" (MOD-08: F1 ou F2)                                                    | docs        | —                   | Decisão registrada no PRD                          |

### E9 · Alertas e backup

PRD: §6.2.4, §7.5. Critério de aceite 12.

| ID    | Tarefa                                                                                                                                       | Camada           | Depende de   | Pronto quando                                                           |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------ | ----------------------------------------------------------------------- |
| E9-01 | **[VPS]** Mudança no `backup.sh`: gravar o resultado num arquivo, usar a trava, cópia consistente do banco do dashboard                      | ops              | E5-05        | Combinado e aplicado com o "sim"                                        |
| E9-02 | Leitura do resultado do backup e do "backup recente"                                                                                         | api              | E9-01        | Testes com arquivos de exemplo                                          |
| E9-03 | Cálculo dos alertas (falha do backup, pendências, pendências não aplicadas, backup em andamento) + "Marcar como visto" para os dois usuários | api, shared      | E9-02, E7-05 | Regras de aparecer e sumir da §6.2.4 testadas                           |
| E9-04 | **Spike**: detectar nova versão do jogo (PRD §16 #4); se inviável, o alerta sai do MVP                                                       | api              | E5-09        | Decidido: ADR-0014                                                      |
| E9-05 | Banners no topo do Painel, com ícone e texto por severidade                                                                                  | web              | E9-03, E2-06 | Igual ao design                                                         |
| E9-06 | Alerta "Nova versão do jogo" (`game.update_available`): consulta do `buildid` do branch (ADR-0014), alerta na lista e banner                 | api, shared, web | E9-03, E9-05 | Aparece e some conforme o `appmanifest`; falha da fonte não mostra erro |

### E10 · Atividade

PRD: ATV-01 a ATV-03. Critério de aceite 13.

| ID     | Tarefa                                              | Camada      | Depende de | Pronto quando      |
| ------ | --------------------------------------------------- | ----------- | ---------- | ------------------ |
| E10-01 | Endpoint da linha do tempo, com paginação           | api, shared | E1-06      | Sem IP na resposta |
| E10-02 | Retenção do IP (90 dias)                            | api         | E1-06      | Teste da limpeza   |
| E10-03 | Tela Atividade (autor "Sistema" com avatar próprio) | web         | E10-01     | Igual ao design    |

### E11 · Implantação e validação do MVP

Critérios de aceite 14, 15 e 16.

| ID     | Tarefa                                                                                                                             | Camada | Depende de     | Pronto quando                                    |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------- | ------------------------------------------------ |
| E11-01 | Caddyfile final: HTTPS, HSTS, CSP, cabeçalhos, SSE sem buffer, `/api` → API                                                        | infra  | F0-13          | Teste de integração do SSE pelo Caddy (ADR-0013) |
| E11-02 | `compose.yaml` final: volumes da §11.5 (com `game/steamapps`), redes, limites, UID 1000                                            | infra  | E4-05, E11-01  | Sobe localmente com o simulador                  |
| E11-03 | Runbook: publicação, volta atrás e checklist da janela de validação                                                                | docs   | E11-02         | Revisado                                         |
| E11-04 | **[VPS]** Portas 80 e 443 no firewall da Hostinger, pasta `run/`, `.env` com os segredos e a chave da Steam, domínio (PRD §16 #11) | ops    | E11-03         | Combinado e aplicado com o "sim"                 |
| E11-05 | **[VPS]** Primeira publicação de um candidato (`v1.0.0-rc.1`), contas criadas pela CLI, autoverificação OK                         | ops    | E11-04         | Os dois conseguem o primeiro acesso              |
| E11-06 | **[VPS]** Janela de validação: ligar e desligar, instalar mod com o servidor desligado, pendência com ele ligado, falha e desfazer | ops    | E11-05         | Checklist do ADR-0010 cumprido                   |
| E11-07 | Metas da §9: Painel em até 2 s no 4G (Lighthouse), acessibilidade no CI (vitest-axe), navegadores                                  | web    | E5-12          | Medido e registrado                              |
| E11-08 | Release `v1.0.0`: PR `develop` → `main`, tag e notas                                                                               | infra  | E11-06, E11-07 | VPS rodando a tag `v1.0.0`                       |

---

## 5. Fase 2 · Mundo

O épico E12 está detalhado abaixo, tarefa por tarefa. Os demais seguem como épicos, a detalhar antes da fase.

### E12 · Mundo

Critérios de aceite do épico #120. As tarefas E12-23 e E12-25 dependem do que só a mantenedora tem: os dados dos seis mods (Workshop IDs, tabelas e opções) e a janela de validação na VPS.

| ID     | Tarefa                                                                                                | Camada      | Depende de                             | Pronto quando                                        |
| ------ | ----------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------- | ---------------------------------------------------- |
| E12-01 | Spike: confirmar o `SandboxVars.lua` no jogo real local e criar o arquivo de exemplo                  | api, docs   | F0-16                                  | Formato real conferido; arquivo de exemplo sintético |
| E12-02 | `core/lua`: ler a estrutura do `SandboxVars.lua`                                                      | api         | E12-01                                 | Caminho, tipo, valor e posição de cada opção         |
| E12-03 | `core/lua`: extrair os comentários de cada opção                                                      | api         | E12-02                                 | Descrição, lista, padrão, limites e avisos           |
| E12-04 | `core/lua`: gravador que troca só o valor das chaves pedidas                                          | api         | E12-02                                 | O resto do texto fica byte a byte igual              |
| E12-05 | `platform/files`: o `SandboxVars.lua` como segundo arquivo                                            | api         | E12-01, E7-03                          | Mesmas garantias do `district.ini`                   |
| E12-06 | Contratos no `@dz/shared`: opção, `sandbox.set`, rotas e erros do Mundo                               | shared, web | E12-01, E7-04                          | API e web usam o mesmo contrato                      |
| E12-07 | Catálogo pt-BR: estrutura, categorias, tipos, listas comuns e teste de integridade                    | api         | E12-03, E12-06                         | Teste recusa entrada malformada                      |
| E12-08 | Catálogo pt-BR, grupo A: população, comportamento dos zumbis, tempo e calendário, eletricidade e água | api         | E12-07                                 | Passa no teste de integridade                        |
| E12-09 | Catálogo pt-BR, grupo B: clima e natureza, loot                                                       | api         | E12-07                                 | Passa no teste de integridade                        |
| E12-10 | Catálogo pt-BR, grupo C: XP e progressão, personagem e sobrevivência, combate                         | api         | E12-07                                 | Passa no teste de integridade                        |
| E12-11 | Catálogo pt-BR, grupo D: veículos, construção, metaeventos, mundo e mapa, sistema                     | api         | E12-07                                 | Catálogo completo passa no teste                     |
| E12-12 | Módulo `world`: ler o arquivo e montar esquema e valores por opção                                    | api         | E12-03, E12-05, E12-06, E12-07, E12-13 | `getWorld()` devolve a tela como dados               |
| E12-13 | Módulo `world`: validação no servidor, `Zombies` → `PopulationMultiplier` e `VERSION` somente leitura | api         | E12-01, E12-03, E12-06                 | Pedido inválido recusado com o problema por opção    |
| E12-14 | `changes`: aplicar `sandbox.set` (dois arquivos, gravação parcial e retomada)                         | api         | E12-04, E12-05, E12-06, E12-13, E7-05  | Retoma certo se a API cair no meio                   |
| E12-15 | `changes`: pedido em lote, conflito por chave e descarte das mudanças do Mundo                        | api         | E12-14, E7-06                          | Todas ou nenhuma; `409` com todos os conflitos       |
| E12-16 | `changes`: desfazer as últimas mudanças nos dois arquivos                                             | api, shared | E12-14, E7-07                          | Prévio com nomes legíveis                            |
| E12-17 | Endpoints do Mundo: `GET /api/world` e `POST /api/world/changes`                                      | api         | E12-12, E12-13, E12-15                 | Valida, grava na hora ou deixa pendente              |
| E12-18 | Teste de integração do fluxo completo e da meta de 2 s                                                | api         | E12-16, E12-17                         | Meta medida no CI                                    |
| E12-19 | Tela Mundo: ligar a leitura à API e tirar os dados de exemplo                                         | web         | E12-17, E2-04                          | Estados de carregando, erro e vazio do design        |
| E12-20 | Tela Mundo: "Revisar e salvar" de verdade, "Restaurar padrão" e erros de validação                    | web         | E12-19                                 | Cada erro na opção certa                             |
| E12-21 | Tela Mundo: conflito entre duas pessoas                                                               | web         | E12-15, E12-20                         | Só salva depois de resolver cada conflito            |
| E12-22 | Pendências, Atividade e "Desfazer" legíveis para as opções do Mundo                                   | web         | E12-14, E12-16, E12-19, E7-08          | Antes e depois, como nos mods                        |
| E12-23 | Categoria "Mods": catálogo dos seis mods, grupos, link da Workshop e aviso de seção ausente           | api, web    | E12-07, E12-12, E8-02                  | Um grupo por mod, com link                           |
| E12-24 | Documentação e checklist da conferência manual da tela Mundo                                          | docs        | E12-21, E12-22, E12-23                 | Checklist em `docs/quality.md`                       |
| E12-25 | **[VPS]** Primeira gravação real do `SandboxVars.lua` na janela de validação                          | ops         | E12-18, E12-24, E11-06                 | Só a opção pedida muda; o mundo segue intacto        |

### Outros épicos da fase

| Épico                                 | Conteúdo                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MOD-08 · Aviso de atualização de mods | Aba Instalados mostra "Atualização disponível, será baixada ao ligar", calculado sozinho (`time_updated` da Steam contra o `timeupdated` da versão instalada em `appworkshop_108600.acf`, formato conferido no spike #281; [runbook](runbook/mod-update-notice.md)); sem botão. Reaproveita o cliente da Steam do E8-01; sem épico ainda, a detalhar com a F2 |
| E13 · Desligamento automático         | DES-01 a DES-05: contagem sem jogadores, só com certeza, fora da janela do backup, autor "Sistema"; AutoShutdownCard                                                                                                                                                                                                                                          |

## 6. Fase 3 · Extras (épicos, detalhar depois)

| Épico                               | Conteúdo                                                                                                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E14 · Backups e log                 | BKP-01 (lista de backups), BKP-02 (log ao vivo, pausar e copiar)                                                                                                                                                                              |
| E15 · Itens em aberto               | BKP-03 ("Criar backup agora": [ADR-0016](adr/0016-manual-backup-request.md), instalação e validação na VPS com a mantenedora), BKP-04 (histórico de jogadores: [ADR-0017](adr/0017-player-history.md), entra com nome e horários por 90 dias) |
| E17 · Aviso de atualização dos mods | MOD-08: [runbook](runbook/mod-update-notice.md); leitor do `appworkshop_108600.acf`, regra `updateAvailable` e aviso na aba Instalados (épico #271)                                                                                           |
| E18 · Perfis de permissão           | AUT-10 e AUT-11: [ADR-0018](adr/0018-permission-profiles.md); perfil no banco e na sessão, CLI, verificação na API com `403`, front por perfil e conferência (épico #394, tarefas #397 a #402)                                                |

### E16 · Testes ponta a ponta (Playwright)

Adiados do MVP pelo [ADR-0013](adr/0013-defer-e2e-tests.md). As tarefas já existem como issues e
entram quando valer a pena (por exemplo, com uma segunda pessoa desenvolvendo).

| ID    | Tarefa                                                                                        | Camada | Depende de   | Pronto quando          |
| ----- | --------------------------------------------------------------------------------------------- | ------ | ------------ | ---------------------- |
| F0-08 | Playwright + E2E de fumaça (a página abre, `/api/health` responde) no CI                      | e2e    | F0-07        | E2E roda e passa no CI |
| E3-13 | E2E: primeiro acesso, login, bloqueio, primeiro acesso de novo depois da redefinição pela CLI | e2e    | E3-11, E3-12 | Passa no CI            |
| E5-13 | E2E: ligar, desligar com jogadores, falha ao ligar (simulador)                                | e2e    | E5-10, E5-11 | Passa no CI            |
| E8-08 | E2E: instalar com o servidor desligado e com ele ligado; remoção bloqueada por mapa           | e2e    | E8-06, E8-07 | Passa no CI            |

---

## 7. Decisões que aparecem durante as tarefas

| Decisão                                                      | Onde                                                  |
| ------------------------------------------------------------ | ----------------------------------------------------- |
| Tempos limite de "Falhou ao ligar" (PRD §16 #3)              | E5-08                                                 |
| Biblioteca de gráficos                                       | E6-04                                                 |
| Fase do "Verificar atualizações" (MOD-08)                    | Decidido: F2, aviso automático (PRD §16 #6)           |
| Detecção de nova versão do jogo (PRD §16 #4)                 | Decidido: `api.steamcmd.net`, ADR-0014 (tarefa E9-06) |
| Domínio (PRD §16 #11)                                        | E11-04                                                |
| Prazos de retenção (PRD §16 #9): 90 dias, 20 cópias, 30 dias | confirmar antes do E6-02 e do E10-02                  |
| Aprovações obrigatórias nos PRs                              | quando houver uma segunda pessoa revisando (ADR-0012) |

## 8. Próximos passos

1. ~~Revisar este rascunho.~~ Aprovado em 2026-12-06.
2. Criar labels, milestones e o Project; depois as issues, um épico por vez, seguindo o
   [guia das issues](issue-guide.md) e com o "ok" da mantenedora antes de criar cada épico.
3. Começar pela F0.
