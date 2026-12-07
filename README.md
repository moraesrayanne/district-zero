# District Zero Dashboard

Painel web para administrar o servidor dedicado de **Project Zomboid (Build 42)** do District Zero,
que roda em Docker numa VPS.

Com ele, quem administra o jogo consegue ligar, desligar e acompanhar o servidor, gerenciar mods e
configurar o mundo **sem precisar de acesso SSH à VPS**. Toda ação fica registrada: quem fez, o quê
e quando.

> **Situação:** em planejamento. A documentação e o design estão prontos; o código começa na fase
> F0 (configuração do repositório).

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

## Documentação

- [PRD](docs/prd-dashboard.md): o que o produto faz e por quê.
- [Arquitetura](docs/architecture.md) e [decisões (ADRs)](docs/adr/).
- [Estrutura de pastas](docs/folder-structure.md).
- [Backlog](docs/backlog.md): quebra de tarefas por fase, e o [guia das issues](docs/issue-guide.md).

## Como contribuir

Todo trabalho entra por **pull request para a branch `develop`**, revisado no GitHub. A `main` só
recebe releases. Commits em inglês, no padrão Conventional Commits. Detalhes no
[ADR-0012](docs/adr/0012-branches-and-releases.md).

## Licença

MIT.
