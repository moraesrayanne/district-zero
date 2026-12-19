# District Zero Dashboard

Painel web para administrar o servidor dedicado de **Project Zomboid (Build 42)** do District Zero,
que roda em Docker numa VPS.

Com ele, quem administra o jogo consegue ligar, desligar e acompanhar o servidor, gerenciar mods e
configurar o mundo **sem precisar de acesso SSH à VPS**. Toda ação fica registrada: quem fez, o quê
e quando.

> [!NOTE]
> **Situação:** fase F0 (fundação do repositório). Hoje o front-end mostra uma página provisória
> com o estado da API, e a API responde só a `GET /api/health`. As funcionalidades do painel
> chegam nas fases seguintes, na ordem do [backlog](docs/backlog.md).

## O que o painel faz

- **Painel:** estado do servidor, CPU, memória, jogadores conectados e histórico.
- **Energia:** ligar, desligar e reiniciar, com o progresso da inicialização (atualização do jogo e
  dos mods).
- **Mods:** listar, buscar na Steam Workshop, instalar e remover, com proteções para o mundo salvo.
- **Mundo:** as opções do `SandboxVars.lua` num formulário legível (fase F2).
- **Atividade:** registro de tudo o que foi feito no painel.
- **Segurança:** login com senha e 2FA por aplicativo autenticador (TOTP).

## Tecnologias

| Parte                          | Tecnologias                                                   |
| ------------------------------ | ------------------------------------------------------------- |
| Monorepo                       | Yarn 4 workspaces, TypeScript                                 |
| Front-end (`apps/web`)         | Vite, React, TanStack Query e Router, shadcn/ui, Tailwind CSS |
| API (`apps/api`)               | Node.js, Fastify, SQLite (Drizzle), Zod, SSE                  |
| Controller (`apps/controller`) | Node.js (`node:http`): única peça que fala com o Docker       |
| Contratos (`packages/shared`)  | esquemas Zod usados pelo front e pela API                     |
| Infra                          | Docker Compose, Caddy (HTTPS)                                 |

As tecnologias de front-end e de dados acima são as decididas na arquitetura. Algumas ainda
entram no código ao longo da F0 e da F1.

## Como rodar

### Requisitos

- **Node.js** na versão do arquivo [`.nvmrc`](.nvmrc) (hoje 26). Com `nvm` ou `fnm`, rode
  `nvm use` ou `fnm use` na pasta do projeto.
- **Git**.

Não é preciso instalar o Yarn: a versão 4 vem dentro do repositório (`.yarn/releases`) e é usada
pelo comando `yarn`. Se o seu `yarn` global for da versão 1, ele repassa para a versão do projeto.
Se o comando `yarn` não existir, instale-o uma vez com `npm install --global yarn`.

### Passo a passo

```powershell
git clone https://github.com/moraesrayanne/district-zero.git
cd district-zero
yarn install
yarn dev
```

O `yarn install` também instala os [hooks locais](CONTRIBUTING.md#hooks-locais) do Git.

O `yarn dev` sobe, juntos:

- a **API** em `http://127.0.0.1:3000`;
- o **front-end** em `http://localhost:5173`, que repassa `/api` para a API.

Abra `http://localhost:5173`: você vê a página provisória, com a linha **API: disponível** quando
a API responde. Para parar, use `Ctrl+C`.

A API valida a configuração ao iniciar. Sem nenhum arquivo `.env`, o `yarn dev` usa os padrões de
desenvolvimento: o simulador e pastas de exemplo em `apps/api/.dev-data/`, que o `yarn dev` prepara
sozinho (sem sobrescrever nada que já exista) para a autoverificação das pastas passar. Para mudar algo, crie
`apps/api/.env` (o Git ignora). Se faltar ou sobrar algo, a API lista todos os problemas e não sobe.

> [!NOTE]
> O cookie de sessão é `Secure` (e `__Host-`), e o Chrome e o Firefox o aceitam em
> `http://localhost`; o Safari não. Para entrar no painel em desenvolvimento, use um deles. A API
> compara o cabeçalho `Origin` das requisições que mudam algo com `DZ_PUBLIC_ORIGIN`, que em
> desenvolvimento vale `http://localhost:5173`; se você abrir o painel por outro endereço (o
> `yarn preview` usa a porta 4173, por exemplo), defina a variável em `apps/api/.env`.

> [!NOTE]
> O controller (`apps/controller`) não sobe no `yarn dev`: ele só fala com o Docker e ainda não
> tem funcionalidade. O desenvolvimento local usa um jogo simulado
> ([ADR-0010](docs/adr/0010-environments-and-simulation.md)), então nada aqui toca a VPS.

### Rodar com Docker (opcional)

Para ver as três imagens (Caddy com o front-end, API e controller) funcionando juntas, como na
publicação, é preciso o **Docker** (no Windows, o Docker Desktop). O Caddy responde só em HTTPS, no
nome de `DZ_DOMAIN`. O controller é o único contêiner com o socket do Docker; sem o contêiner do
jogo, ele sobe normalmente e responde `404 CONTAINER_NOT_FOUND`.

O compose de produção (`deploy/compose.yaml`) monta as pastas do jogo da VPS, então só sobe onde
elas existem. No seu computador, use a sobreposição com o simulador (`deploy/compose.sim.yaml`),
que troca essas pastas pelas de exemplo de `apps/api/.dev-data` (as mesmas do `yarn dev`) e põe a
API no modo simulado, sem o jogo.

```powershell
Copy-Item deploy/.env.example deploy/.env
```

Edite `deploy/.env` e troque `DZ_CONTROLLER_SECRET` por um segredo novo de pelo menos 32
caracteres e `DZ_TOTP_KEY` por uma chave nova de 32 bytes em Base64; o `.env.example` mostra como
gerar os dois. O endereço que o navegador usa é montado a partir de `DZ_DOMAIN`, e o valor de
exemplo já serve para abrir o painel no seu computador. Enquanto os valores de exemplo continuarem
lá, a API (e o controller, no caso do segredo) recusam subir e o log diz o motivo. Confira também
`DZ_DOCKER_GID`, o número do grupo dono do socket do Docker: o `.env.example` traz o comando para
descobri-lo, e sem o valor certo o controller não alcança o Docker. As variáveis `DZ_HOST_*`
(pastas da VPS) não são usadas com o simulador. Depois, prepare as pastas de exemplo e suba tudo:

```powershell
yarn workspace @dz/api dev:prepare
docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml up --build
```

Com o `DZ_DOMAIN` do `.env.example`, abra `https://dz.localhost` e confira
`https://dz.localhost/api/health`, que responde `{"status":"ok"}`. O certificado vem da autoridade
interna do Caddy, que o navegador não conhece: aceite o aviso. Só o Caddy publica portas no seu
computador, a 80 (redireciona para HTTPS) e a 443, que precisam estar livres; se não estiverem,
o cabeçalho de `deploy/compose.sim.yaml` explica como usar outras portas. Para parar, use `Ctrl+C`
e depois `docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml down`. O banco e o
certificado do Caddy continuam depois de parar; `down --volumes` apaga o certificado.

Para conferir o que o Caddy faz (cabeçalhos de segurança, eventos sem atraso, redirecionamento), há
um teste de integração que usa o simulador no lugar do controller e do jogo. Ele não roda no
`yarn test`, porque precisa do compose no ar:

```powershell
docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml up --build --wait caddy
yarn test:caddy
docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml down --volumes
```

O `deploy/.env` precisa ter `DZ_DOMAIN=dz.localhost` (como no `.env.example`). O teste leva cerca de 40 segundos, porque espera dois sinais de vida
(`heartbeat`) de 15 s do fluxo de eventos.

## Scripts

Todos rodam na raiz do repositório e passam por todos os workspaces (`apps/*` e `packages/*`),
quando faz sentido.

| Script               | O que faz                                                           |
| -------------------- | ------------------------------------------------------------------- |
| `yarn dev`           | Sobe a API e o front-end com recarga automática.                    |
| `yarn lint`          | ESLint (inclui as fronteiras de arquitetura) e `prettier --check`.  |
| `yarn typecheck`     | Confere os tipos (TypeScript estrito) em todos os workspaces.       |
| `yarn test`          | Roda os testes (Vitest) em todos os workspaces.                     |
| `yarn test:coverage` | Roda os testes com relatório de cobertura.                          |
| `yarn build`         | Gera a versão de produção de cada workspace (`dist/`).              |
| `yarn format`        | Formata os arquivos com o Prettier. `yarn format:check` só confere. |

O CI roda `lint`, `typecheck`, `test` e `build` em todo pull request. Rodar os quatro antes de
abrir o PR evita surpresa.

## CLI administrativa

A CLI é um segundo ponto de entrada da API (`apps/api/src/cli.ts`, empacotado em `dist/cli.js`): usa
a mesma configuração, o mesmo logger e o mesmo banco, mas não abre porta nem inicia o supervisor.
Os comandos que mexem em contas (criar usuário, redefinir senha e 2FA) chegam na E3; por enquanto
existe só o `version`, que mostra a versão da API e a última migração aplicada.

Na VPS, com a API no ar (a CLI roda em outro processo, sobre o mesmo banco):

```sh
docker compose -f deploy/compose.yaml exec api node dist/cli.js --help
docker compose -f deploy/compose.yaml exec api node dist/cli.js version
```

No desenvolvimento (usa o `apps/api/.env` e os dados de `apps/api/.dev-data/`):

```sh
yarn workspace @dz/api cli --help
yarn workspace @dz/api cli version
```

- `cli --help` lista os comandos, e `cli <comando> --help` mostra as opções de um comando.
- Códigos de saída: `0` sucesso, `1` erro na execução, `2` uso errado (comando ou opção
  desconhecidos).
- O texto para a pessoa sai na saída padrão e os erros na saída de erro. O log técnico (JSON) também
  vai para a saída de erro e fica em `warn`; use `--log-level debug` para ver mais.
- Um erro inesperado mostra uma mensagem curta e um id para procurar no log, nunca o stack.
- Para acrescentar um comando, crie um arquivo em `apps/api/src/cli/commands/` (um objeto com `name`,
  `summary`, `options` e `run(ctx, args)`) e registre-o em `apps/api/src/cli/commands/index.ts`.
  Senhas nunca entram como argumento da linha de comando (ficam no histórico do shell).

## Documentação

- [PRD](docs/prd-dashboard.md): o que o produto faz e por quê.
- [Arquitetura](docs/architecture.md) e [decisões (ADRs)](docs/adr/).
- [Estrutura de pastas](docs/folder-structure.md).
- [Backlog](docs/backlog.md): quebra de tarefas por fase, e o [guia das issues](docs/issue-guide.md).

## Como contribuir

Todo trabalho entra por **pull request para a branch `develop`**, revisado no GitHub. A `main` só
recebe releases. Commits em inglês, no padrão Conventional Commits. O passo a passo completo está no
[CONTRIBUTING.md](CONTRIBUTING.md).

## Segurança

Encontrou uma vulnerabilidade? **Não abra uma issue pública.** Veja a
[política de segurança](SECURITY.md).

## Licença

[MIT](LICENSE).
