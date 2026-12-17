# ADR-0016: Pedir o backup manual por um arquivo em `run/`, que a própria VPS transforma em execução

**Status:** Aceito
**Data:** 2026-12-17
**Decisores:** Mantenedores do projeto
**Resolve:** PRD BKP-03 e §16 #5 (spike #325)

## Contexto

O "Criar backup agora" precisa disparar o `backup.sh`, que roda na VPS, fora dos contêineres do
dashboard, como o usuário de manutenção (UID 1000, o mesmo dono da pasta `run/`). A API já grava em
`run/` (a trava, [ADR-0003](0003-server-supervisor-and-operations.md)) e já lê dele (o resultado do
backup). Restrições:

- a API não ganha nenhum poder de executar comandos, e o conteúdo do pedido **nunca** vira argumento
  ou comando;
- a trava do backup e o `backup-result.json` continuam sendo a coordenação (PAI-06, PRD §7.5);
- fácil de instalar, de desfazer e de testar sem a VPS (simulador, [ADR-0010](0010-environments-and-simulation.md));
- a lista fixa de operações do controller não muda ([ADR-0006](0006-minimal-docker-controller.md)).

## Opções

| Opção                                                                    | Avaliação                                                                                                                                                        |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Arquivo de pedido em `run/` + unidade `.path` do systemd + envoltório | **Escolhida.** A API só escreve um arquivo numa pasta que já usa; quem executa é a VPS, como o cron diário.                                                      |
| B. Operação nova no controller                                           | Quebra a lista fixa do ADR-0006, e o backup nem roda num contêiner.                                                                                              |
| C. SSH ou acesso ao restic para a API                                    | Dá à API um acesso muito além do jogo; o restic ainda exigiria a senha do repositório no contêiner.                                                              |
| D. Cron a cada minuto com o mesmo envoltório, sem unidade `.path`        | Mesmo desenho da A com uma espera de até 1 minuto. Fica como **plano B** se a unidade `.path` não for prática na VPS: o envoltório é o mesmo, muda só o gatilho. |

## Decisão

Opção A.

### O pedido

- **Arquivo:** `<pasta run>/backup-request`, ao lado de `backup.lock/` e do `backup-result.json`.
- **Conteúdo:** fixo (`request=1`, uma linha), escrito pela API com criação exclusiva (se já existe,
  não sobrescreve: o pedido repetido vira "já pedido"). **Ninguém lê o conteúdo**: o arquivo existir
  é o pedido. Quem pediu e quando vão para a Atividade da API, nunca para o arquivo.
- **Dono e permissão:** UID 1000 (o mesmo do contêiner da API e do usuário de manutenção), modo `640`.
- **Quem apaga:** só o envoltório, ao consumir o pedido. A API nunca apaga o pedido, e fora dele
  não toca em nada novo em `run/`.

### O envoltório

Uma unidade `.path` (`PathExists=<pasta run>/backup-request`) inicia um serviço `oneshot` que roda
`request-wrapper.sh`. O comando do backup é fixado na unidade (`DZ_BACKUP_CMD`) e roda sempre como
`backup.sh --manual`; o `--manual` faz o histórico gravar `origin: manual`
([runbook](../runbook/backup-integration.md)). O protótipo testado está em
[`deploy/backup/request-wrapper.sh`](../../deploy/backup/request-wrapper.sh), com
`node --test deploy/backup/request-wrapper.test.mjs`.

| Caso                                               | O que o envoltório faz                                                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Sem arquivo                                        | Sai sem fazer nada.                                                                                                                          |
| Pedido válido                                      | Apaga o arquivo **antes** de rodar (um pedido inicia no máximo um backup, mesmo se o script falhar) e roda `backup.sh --manual`.             |
| Pedido repetido durante o backup                   | A API já o recusa com a trava tomada (E15-04); se um escapar, o envoltório o apaga ao consumir e o `backup.sh` espera ou desiste pela trava. |
| Dois pedidos em menos de 5 minutos                 | O segundo é apagado sem rodar (marca `backup-request.last`). É a segunda linha de defesa; o intervalo mínimo da API (E15-04) é a primeira.   |
| Pedido velho (mais de 10 minutos)                  | Apagado sem rodar: um pedido de quando a VPS estava fora não deve surpreender horas depois.                                                  |
| Pasta, link ou qualquer coisa que não seja arquivo | Movido para `backup-request.rejected` (sem seguir o link) e registrado; a unidade `.path` para de disparar e nada fora de `run/` é tocado.   |
| Conteúdo estranho                                  | Ignorado: nunca é lido.                                                                                                                      |

### Como se desfaz

`systemctl disable --now` na unidade `.path` e apagar as duas unidades e o envoltório. O
`backup.sh`, a trava e o cron das 03:00 não mudam; sem a unidade, o botão da API continua gravando o
pedido, que ninguém consome (por isso a tela mostra o pedido como "aguardando" e não como "feito":
E15-05). A API tolera a falta do arquivo `backup-request.last`.

## Consequências

- A API continua sem executar nada; o pior que um arquivo `backup-request` forjado faz é pedir um
  backup, o mesmo que o botão faz, limitado pelo intervalo mínimo.
- A instalação na VPS (E15-02) é a única parte que muda o servidor: duas unidades do systemd e uma
  cópia do envoltório, com o "sim" explícito da mantenedora e a conferência na janela de validação
  (E15-07). Os valores reais (caminhos, usuário) ficam fora do repositório; o ADR e o protótipo usam
  só `DZ_RUN_DIR` e `DZ_BACKUP_CMD`.
- O envoltório depende do `backup.sh` aceitar `--manual`: o argumento só troca a `origin` do histórico
  e não muda a trava nem o resultado. Essa mudança no script da VPS entra na E15-02.
- Nova unidade de teste no repositório (`node --test`), ainda sem gancho no CI; incluí-lo no job
  `docker`, ao lado do teste do histórico, é uma mudança de workflow, feita à parte.

## Alternativas consideradas

- **B e C:** descartadas pelos motivos da tabela. Voltar a elas exigiria um novo ADR.
- **D (cron a cada minuto):** equivalente em segurança e sem a unidade `.path`; só espera até um
  minuto. Vale se o systemd da VPS não suportar a unidade `.path`.
