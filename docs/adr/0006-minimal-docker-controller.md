# ADR-0006: Controller mínimo sobre a API do Docker, sem SDK

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

Acesso ao socket do Docker equivale a root na máquina. Os proxies comuns do socket filtram por
tipo de operação, não por contêiner (PRD §11.4), então uma API comprometida poderia agir sobre
todos os contêineres de uma VPS compartilhada. O PRD isola o acesso ao Docker num serviço próprio,
o controller, escrito em Node + TypeScript, com uma lista fixa de operações no contêiner
`district-zero`. Este ADR decide como construí-lo.

## Decisão

- Servidor `node:http`, Zod para as poucas entradas, **sem SDK do Docker**: um cliente escrito à
  mão envia exatamente estas requisições para a API do Docker, pelo socket Unix:
  `GET /containers/{name}/json`, `GET /containers/{name}/stats?stream=false`,
  `POST /containers/{name}/start`, `POST /containers/{name}/stop?t=120`,
  `POST /containers/{name}/restart?t=120`, `GET /containers/{name}/logs` (com `follow`, `since`,
  `tail`).
- `{name}` vem do ambiente na inicialização e é validado contra um padrão estrito. Nenhum campo de
  requisição chega a uma URL do Docker.
- A interface HTTP do controller espelha essas operações, mais `GET /health`; qualquer outra coisa
  responde 404. O `/health` não exige o segredo: não toca no Docker e não revela nada, e assim o
  `healthcheck` do compose não leva o segredo na linha de comando. O contrato fica em
  `@dz/shared/controller` (o log sai em NDJSON).
- Segredo Bearer, comparado em tempo constante, em todas as rotas menos o `/health`; alcançável só
  pela rede `control`.
- Ordem de cada requisição: `/health`, depois o segredo, depois a rota, depois a validação da
  entrada. O segredo vem antes da rota: uma rota desconhecida sem segredo dá 401, então quem não
  tem o segredo não descobre quais rotas existem; com o segredo, o que está fora da lista dá 404.
- Endurecimento do contêiner: sistema de arquivos raiz somente leitura, `cap_drop: [ALL]`,
  `no-new-privileges`, usuário sem privilégios com o grupo dono do socket, limite de memória baixo.
- Um teste confere o conjunto completo de requisições ao Docker que o código consegue fazer.

## Opções consideradas

### Opção A: cliente escrito à mão sobre `node:http` (escolhida)

| Dimensão             | Avaliação                                        |
| -------------------- | ------------------------------------------------ |
| Complexidade         | Baixa (algumas centenas de linhas)               |
| Superfície de ataque | Mínima: nenhuma dependência com acesso ao Docker |
| Familiaridade        | Alta (mesma stack da API)                        |

### Opção B: `dockerode`

**Prós:** prático, já separa os fluxos do log.
**Contras:** uma árvore grande de dependências no componente mais privilegiado; expõe toda a API
do Docker dentro do processo, então a lista de operações só é tão boa quanto o nosso wrapper.

### Opção C: proxy de socket pronto (por exemplo, docker-socket-proxy)

**Prós:** nenhum código.
**Contras:** filtra por tipo de endpoint, não por contêiner; é o motivo pelo qual o PRD o recusou.

### Opção D: controller em Go

**Prós:** binário estático pequeno, imagem pequena.
**Contras:** uma segunda linguagem no repositório e no CI; o PRD fixa Node + TypeScript.

## Análise dos trade-offs

Cada linha e cada dependência deste serviço roda com poder equivalente a root. Escrever as seis
requisições à mão (mais a separação dos fluxos do log, algumas dezenas de linhas) sai mais barato
que auditar uma biblioteca, e deixa a lista de operações visível num único arquivo.

## Consequências

- Fica mais fácil: auditar; saber o que uma API comprometida consegue fazer (ligar, desligar e ler
  o log de um único contêiner).
- Fica mais difícil: a separação dos fluxos do log e a fixação da versão da API do Docker ficam
  por nossa conta.
- Rever: se o desligamento controlado exigir enviar `quit` para a entrada do jogo (risco 1 do
  documento de arquitetura), acrescentar exatamente essa operação, atualizando este ADR.

## Itens de ação

1. [x] Confirmar como a imagem do jogo trata o SIGTERM (salva dentro de 120 s?). Sim: no log real
       da parada de 2026-12-05, o mundo foi salvo 48 ms depois de `Shutdown handling started.` e o
       jogo encerrou em 8,3 s (amostra em
       `apps/api/test/fixtures/logs/2026-12-05_18-43_DebugLog-server.txt`, linhas 4464 a 4481; ver o
       risco 1 da arquitetura). Não é preciso acrescentar a operação `quit`.
2. [ ] Implementar o cliente, o servidor e o teste da lista de operações.
3. [ ] Fixar a versão da API do Docker no caminho das requisições.
