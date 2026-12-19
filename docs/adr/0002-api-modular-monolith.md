# ADR-0002: API como monólito modular de instância única, com Clean Architecture enxuta

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

A API concentra quase toda a lógica do produto (PRD §11.3): autenticação, ciclo de vida do
servidor, mods, configurações do mundo, pendências, atividade, métricas e alertas. As partes mais
arriscadas não são os handlers HTTP, e sim lógica pura: trocar três linhas do `district.ini` sem
mexer em mais nada, ler os comentários do `SandboxVars.lua`, ordenar mods por dependência e deduzir
o estado do servidor a partir de um log. Essas partes precisam ser testadas exaustivamente com
arquivos de exemplo, sem Docker e sem o jogo.

São dois usuários e uma VPS, e o banco é SQLite. O processo vai rodar como uma única instância.

## Decisão

Adotar a **regra de dependência da Clean Architecture**, sem a cerimônia completa:

```
routes (Fastify) ──► serviços dos módulos ──► core (regras puras)
                          │
                          ▼
                       portas (interfaces)
                          ▲
platform (SQLite, controller, Steam, disco) ─┘ implementa
```

| Camada da Clean Architecture  | Onde fica aqui                                                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Entidades / regras de domínio | `src/core/`: funções puras (ini, lua, ordem dos mods, máquina de estados, leitores de log)                             |
| Casos de uso                  | os serviços de cada módulo (`modules/mods/service.ts`: `installMod`, `removeMod`…)                                     |
| Portas                        | interfaces pequenas declaradas pelo módulo que as usa (`ControllerPort`, `SteamPort`, `ConfigFilesPort`, repositórios) |
| Adaptadores de interface      | as rotas Fastify de cada módulo (`modules/mods/routes.ts`)                                                             |
| Frameworks e drivers          | `src/platform/` (SQLite, cliente do controller, cliente da Steam, disco, relógio)                                      |

Na prática:

- **Monólito modular**: um único deployável, código organizado por funcionalidade (`modules/auth`,
  `server`, `mods`, `world`, `changes`, `activity`, `metrics`, `alerts`, `backup`).
- **Núcleo funcional**: a lógica arriscada fica em `src/core/` como funções puras sobre texto e
  dados, sem nenhum import de I/O.
- **Portas e adaptadores**: os módulos dependem de interfaces; `src/platform/` as implementa; os
  testes usam versões falsas.
- **Raiz de composição manual**: uma função liga tudo. Sem contêiner de DI e sem decorators.
- **Sem cerimônia desnecessária**: nada de uma classe por caso de uso, DTOs e mappers entre cada
  camada, ou interface para o que tem uma única implementação e não precisa ser trocado em teste.
  Os tipos que atravessam as camadas são os inferidos dos esquemas Zod do `@dz/shared`.
- **Instância única por decisão**: a trava interna, o barramento de eventos e os temporizadores
  supõem exatamente um processo da API. O compose define uma réplica, e isso fica documentado como
  restrição.
- A CLI administrativa (`cli.ts`) é um segundo ponto de entrada sobre os mesmos módulos e o mesmo
  banco.

## Opções consideradas

### Opção A: monólito modular + Clean Architecture enxuta (escolhida)

| Dimensão       | Avaliação                                                |
| -------------- | -------------------------------------------------------- |
| Complexidade   | Média                                                    |
| Custo          | Nenhum                                                   |
| Escalabilidade | Uma instância, muito acima do que dois usuários precisam |
| Familiaridade  | Alta                                                     |

**Prós:** a lógica arriscada é testável isoladamente; cada funcionalidade é fácil de encontrar; um
único processo para rodar.
**Contras:** exige disciplina nas fronteiras dos módulos (as regras de lint ajudam).

### Opção B: camadas por tipo técnico (`routes/`, `services/`, `repositories/` globais)

**Prós:** familiar e simples no começo.
**Contras:** cada funcionalidade fica espalhada por várias pastas; os serviços viram um emaranhado
compartilhado; nada separa a lógica pura do I/O.

### Opção C: Clean Architecture completa / DDD (entidades, uma classe por caso de uso, mappers em cada camada)

**Prós:** fronteiras bem explícitas.
**Contras:** muita cerimônia para uma ferramenta de dois usuários. A maior parte das "entidades"
aqui são arquivos em disco, não agregados ricos, e cada funcionalidade nova exigiria mexer em
quatro ou cinco arquivos de boilerplate.

### Opção D: vários serviços (auth, servidor, mods…)

**Prós:** publicação independente.
**Contras:** chamadas de rede e estado distribuído num produto sem necessidade de escala; mais RAM
numa VPS compartilhada; contraria a restrição de custo.

## Análise dos trade-offs

O que a Clean Architecture traz de mais valioso aqui é a regra de dependência: o domínio não sabe
que existem Fastify, SQLite ou Docker. É isso que permite testar o patch do `.ini` e a máquina de
estados só com arquivos de exemplo, e trocar a infraestrutura nos testes. A opção A fica com esse
benefício e deixa de fora o que, num projeto deste tamanho, só aumenta o número de arquivos sem
reduzir risco. Aceitar uma única instância elimina toda uma classe de problemas (travas
distribuídas, broker de mensagens) sem custo, já que alta disponibilidade não é requisito além de
"ser independente do jogo" (§9).

## Consequências

- Fica mais fácil: testar os leitores e a máquina de estados; trocar um adaptador (por exemplo, a
  biblioteca do SQLite); raciocinar sobre concorrência.
- Fica mais difícil: escalar horizontalmente (não é necessário; exigiria trava e barramento
  externos).
- Rever: se o dashboard um dia gerenciar mais de um servidor de jogo.

## Itens de ação

1. [ ] Criar o esqueleto de pastas (`app/`, `modules/`, `core/`, `platform/`).
2. [ ] Regra de ESLint de fronteira: `core/` não pode importar `node:*`, `platform/` nem Fastify.
3. [ ] Escrever a raiz de composição e o carregador de configuração tipado (Zod sobre `process.env`).
