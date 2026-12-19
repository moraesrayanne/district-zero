# ADR-0010: Ambientes e estratégia de simulação

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto
**Substitui:** [ADR-0009](0009-fake-game-container.md)

## Contexto

O dashboard depende do contêiner do jogo: estados, linhas de log, arquivos que o jogo lê ao
iniciar e reescreve ao encerrar, reação ao SIGTERM. Para desenvolver e testar no dia a dia, é
preciso algo no lugar do jogo, porque o servidor real está em uso pelos jogadores, leva minutos
para ligar, não roda no CI e não falha sob demanda.

Restrições definidas pelos mantenedores:

- **nenhum espaço extra na VPS**: não haverá homologação lá, nem permanente nem temporária;
- nada de um projeto à parte para imitar o jogo (a proposta do ADR-0009 foi recusada).

O PRD (§12) exige que toda funcionalidade que grava arquivos seja testada num contêiner de teste
antes de operar no servidor real, e que a primeira gravação real seja a instalação ou a remoção de
um mod, com um backup recente.

## Decisão

### Ambientes

| Ambiente                           | Onde roda                                                                | Jogo                                                                       | Para quê                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Local**                          | máquina de quem desenvolve                                               | **simulador dentro da API**                                                | telas e lógica no dia a dia                                                             |
| **Local com jogo real** (opcional) | máquina de quem desenvolve (Windows, Docker Desktop + WSL2), sob demanda | a mesma imagem do jogo de produção, mundo novo, `district.ini` de exemplo  | investigar o comportamento do jogo várias vezes seguidas, por exemplo provocando falhas |
| **CI**                             | GitHub, a cada PR                                                        | simulador (testes da API e das telas) e contêiner descartável (controller) | lint, tipos, testes, build (E2E adiado: ADR-0013)                                       |
| **Produção**                       | VPS                                                                      | servidor real                                                              | uso e **janela de validação** (abaixo)                                                  |

Não existe ambiente na VPS além da produção.

### Simulação por fronteira

| Fronteira                          | Ferramenta                                                                                                                                                                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API ↔ controller (o "jogo")        | **Simulador**: uma classe que implementa a `ControllerPort`, com estado, linhas de log de exemplo e relógio injetável. Cenários de falha por configuração (falhar ao ligar, travar, mod que não carrega, atualização longa). Usado no ambiente local, nos testes de serviço e no E2E do CI. |
| API ↔ Steam                        | **MSW** nos testes da API, com as respostas gravadas (`apps/api/test/fixtures/steam`). No ambiente local sem chave e no E2E do CI, o **modo gravado** (`DZ_STEAM_MODE=recorded`): o mesmo adaptador lendo essas respostas, sem rede e sem chave.                                            |
| Front ↔ API, testes de componentes | **MSW** simulando `/api/*` e o SSE, para forçar estados difíceis de alcançar. No dia a dia, o front fala com a API real rodando localmente.                                                                                                                                                 |
| Controller ↔ Docker                | **Docker real no CI**, com um contêiner descartável (`busybox` que imprime linhas e trata o SIGTERM) criado pelo próprio teste (Testcontainers).                                                                                                                                            |
| Gravação de arquivos               | **Pastas temporárias reais** nos testes.                                                                                                                                                                                                                                                    |
| Jogo real, Caddy, volumes          | **Janela de validação em produção** e autoverificação (abaixo); ambiente local com jogo real, se for preciso repetir muitas vezes.                                                                                                                                                          |

### Autoverificação em produção

Ao iniciar, a API confere as pastas montadas **sem tocar em nenhum arquivo real**: cria um arquivo
temporário em `zomboid/Server`, renomeia, confere se o dono é o mesmo do `district.ini` e apaga;
confere a leitura das pastas somente leitura e o acesso a `run/`. Se algo falhar, a API recusa
toda gravação e o Painel mostra o motivo. Isso cobre os riscos que dependem da VPS (dono dos
arquivos, rename no bind mount) e que uma máquina local, principalmente Mac ou Windows, não
reproduz.

### Janela de validação em produção

Toda funcionalidade que grava arquivos ou mexe na energia é validada no servidor real, numa janela
combinada, antes de ser usada no dia a dia. Checklist:

1. Sem jogadores, e o grupo avisado.
2. Alguém com SSH participa (restaurar é tarefa de SSH).
3. Fora da janela do backup diário (03:00).
4. Backup feito **na hora**, com o `backup.sh`, e conferido no `backup.log` e com
   `restic snapshots`. O backup cobre `Saves/Multiplayer/district`, `Server` e `db`; os mods são
   baixados de novo ao ligar.
5. A restauração completa já foi testada pelo menos uma vez (numa pasta temporária ou no PC).
6. Ao terminar: conferir o mundo e os arquivos; se algo deu errado, restaurar o backup.

Uma segunda camada vem do próprio dashboard: ele copia o arquivo antes de cada gravação e guarda
as 20 cópias mais recentes (§7.6), então um erro só de configuração se desfaz copiando o arquivo
de volta, sem restaurar o backup.

A primeira gravação real segue o PRD (§12): servidor desligado, backup recente e a instalação de
um mod como primeiro teste.

### Proteções

- O simulador só pode ser ativado fora de produção: a configuração recusa
  `DZ_CONTROLLER_MODE=simulated` quando `NODE_ENV=production`, e o Painel mostra uma faixa
  "Simulação" sempre que ele estiver ativo.
- O modo gravado da Steam (`DZ_STEAM_MODE=recorded`) também é recusado em produção pela
  configuração.
- O MSW é só dependência de desenvolvimento e é carregado por import condicional; nunca entra no
  build de produção.
- O ambiente local com jogo real usa só arquivos de exemplo, nunca configurações ou saves reais.

## Opções consideradas

### Opção A: contêiner de jogo falso (ADR-0009)

**Prós:** exercita Docker, volumes e controller no CI.
**Contras:** um projeto à parte para manter; a fidelidade depende das nossas suposições. Recusada.

### Opção B: homologação na VPS

**Prós:** o ambiente mais próximo da produção.
**Contras:** ocupa disco com uma segunda instalação do jogo, mods e save. Recusada pela restrição
de espaço.

### Opção C: só mocks, validando direto em produção sem preparo

**Prós:** o mais simples.
**Contras:** os testes aconteceriam no servidor dos jogadores sem rede de segurança.

### Opção D: jogo real local como validação obrigatória

**Prós:** testa o jogo real sem tocar na produção.
**Contras:** exige preparar e manter o jogo (~7 GB) no Windows; não reproduz a VPS (dono dos
arquivos, volumes, Caddy). Fica como opcional.

### Opção E: simulação por fronteira + janela de validação em produção com backup + autoverificação (escolhida)

| Dimensão     | Avaliação                                                                          |
| ------------ | ---------------------------------------------------------------------------------- |
| Complexidade | Média (um simulador, handlers MSW, um teste com Testcontainers, um checklist)      |
| Custo na VPS | Nenhum além do backup incremental                                                  |
| Fidelidade   | Total na validação (é o ambiente real); alta no dia a dia para a lógica e o Docker |

### Opção F: jogo real num workflow manual do GitHub Actions

**Prós:** sem custo na VPS nem na máquina local.
**Contras:** baixar o jogo e os mods a cada execução é lento, e o tamanho cabe com folga apertada
no disco do runner. Fica como possibilidade futura.

## Análise dos trade-offs

Cada ferramenta fica onde é forte. O simulador, como classe com relógio injetável, dá testes
determinísticos do supervisor sem esperar minutos. O MSW cobre as fronteiras HTTP que não são
nossas. O Docker do CI testa o componente mais privilegiado de verdade. A validação final
acontece no ambiente real (jogo, volumes, Caddy, permissões), protegida por um backup feito na
hora e pelas cópias que o próprio dashboard faz. A autoverificação confere a cada inicialização,
de forma segura, o que depende da VPS.

O custo é que cada validação ocupa uma janela sem jogadores e a presença de alguém com SSH. Como
são poucas as funcionalidades que gravam arquivos, isso acontece uma ou duas vezes por fase.

## Consequências

- Fica mais fácil: desenvolver sem o jogo; testar falhas sob demanda; nenhum custo na VPS.
- Fica mais difícil: cada validação depende de uma janela combinada e de alguém com SSH.
- Rever: se as validações ficarem frequentes, avaliar o jogo local (opção D) ou a opção F.

## Itens de ação

1. [x] Reunir logs reais, sem dados sensíveis, para o simulador e os leitores de log
       (`apps/api/test/fixtures/`, issue #19). Faltam a inicialização com atualização do jogo e uma
       falha, que não existiam no histórico; o README das fixtures diz quando coletar.
2. [ ] Implementar o simulador da `ControllerPort` com os cenários.
3. [ ] Handlers MSW da Steam com respostas gravadas; handlers do front para os testes.
4. [ ] Teste do controller com Testcontainers no CI.
5. [x] Autoverificação das pastas montadas na inicialização da API.
6. [ ] Testar uma restauração completa do backup antes da primeira janela de validação.
7. [x] Escrever o checklist da janela de validação no runbook ([release.md](../runbook/release.md)).
8. [ ] (Opcional) Compose do ambiente local com jogo real (`deploy/compose.local-game.yaml`).
