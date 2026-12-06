# ADR-0010: Ambientes e estratégia de simulação

**Status:** Proposto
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
| Ambiente | Onde roda | Jogo | Para quê |
|---|---|---|---|
| **Local** | máquina de quem desenvolve | **simulador dentro da API** | telas e lógica no dia a dia |
| **Local com jogo real** | máquina de quem desenvolve, sob demanda | a mesma imagem do jogo de produção, mundo novo, `district.ini` de exemplo | validar, antes de liberar, toda funcionalidade que grava arquivos ou mexe na energia |
| **CI** | GitHub, a cada PR | simulador (E2E) e contêiner descartável (controller) | lint, tipos, testes, build, E2E das telas |
| **Produção** | VPS | servidor real | uso |

Não existe ambiente na VPS além da produção.

### Simulação por fronteira
| Fronteira | Ferramenta |
|---|---|
| API ↔ controller (o "jogo") | **Simulador**: uma classe que implementa a `ControllerPort`, com estado, linhas de log de exemplo e relógio injetável. Cenários de falha por configuração (falhar ao ligar, travar, mod que não carrega, atualização longa). Usado no ambiente local, nos testes de serviço e no E2E do CI. |
| API ↔ Steam | **MSW** com respostas reais da Steam gravadas como exemplo. |
| Front ↔ API, testes de componentes | **MSW** simulando `/api/*` e o SSE, para forçar estados difíceis de alcançar. No dia a dia, o front fala com a API real rodando localmente. |
| Controller ↔ Docker | **Docker real no CI**, com um contêiner descartável (`busybox` que imprime linhas e trata o SIGTERM) criado pelo próprio teste (Testcontainers). |
| Gravação de arquivos | **Pastas temporárias reais** nos testes. |
| Jogo real, Caddy, volumes | **Ambiente local com jogo real**, mais a autoverificação em produção (abaixo). |

### Autoverificação em produção
Ao iniciar, a API confere as pastas montadas **sem tocar em nenhum arquivo real**: cria um arquivo
temporário em `zomboid/Server`, renomeia, confere se o dono é o mesmo do `district.ini` e apaga;
confere a leitura das pastas somente leitura e o acesso a `run/`. Se algo falhar, a API recusa
toda gravação e o Painel mostra o motivo. Isso cobre os riscos que dependem da VPS (dono dos
arquivos, rename no bind mount) e que uma máquina local, principalmente Mac ou Windows, não
reproduz.

### Primeira gravação real
Segue o PRD (§12): servidor desligado, backup recente e a instalação de um mod como primeiro teste.

### Proteções
- O simulador só pode ser ativado fora de produção: a configuração recusa
  `CONTROLLER_MODE=simulated` quando `NODE_ENV=production`, e o Painel mostra uma faixa
  "Simulação" sempre que ele estiver ativo.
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

### Opção C: só mocks, validando direto em produção
**Prós:** o mais simples.
**Contras:** os testes de falha (mod quebrado, falha ao ligar) aconteceriam no servidor dos
jogadores; contraria a §12 do PRD.

### Opção D: simulação por fronteira + jogo real local + autoverificação (escolhida)
| Dimensão | Avaliação |
|-----------|------------|
| Complexidade | Média (um simulador, handlers MSW, um teste com Testcontainers) |
| Custo na VPS | Nenhum |
| Fidelidade | Alta para a lógica e o Docker; o jogo real é visto no ambiente local; o que depende da VPS é conferido pela autoverificação |

### Opção E: jogo real num workflow manual do GitHub Actions
**Prós:** sem custo na VPS nem na máquina local.
**Contras:** baixar o jogo e os mods a cada execução é lento, e o tamanho cabe com folga apertada
no disco do runner. Fica como possibilidade futura.

## Análise dos trade-offs
Cada ferramenta fica onde é forte. O simulador, como classe com relógio injetável, dá testes
determinísticos do supervisor sem esperar minutos. O MSW cobre as fronteiras HTTP que não são
nossas. O Docker do CI testa o componente mais privilegiado de verdade. O que só o jogo real
mostra (log, SIGTERM, reescrita do `district.ini`) é visto no ambiente local com jogo real, e o
que só a VPS mostra (dono, rename) é conferido pela autoverificação, de forma segura e repetida a
cada inicialização.

O que fica descoberto: o Caddy e os volumes exatamente como estão na VPS só são exercitados na
própria produção. A autoverificação e a primeira gravação cuidadosa reduzem esse risco.

## Consequências
- Fica mais fácil: desenvolver sem o jogo; testar falhas sob demanda; nenhum custo na VPS.
- Fica mais difícil: validar com o jogo real depende de uma máquina local com Docker e espaço
  para a instalação do jogo.
- Rever: se as validações locais ficarem pesadas, avaliar a opção E.

## Itens de ação
1. [ ] Reunir logs reais, sem dados sensíveis, para o simulador e os leitores de log.
2. [ ] Implementar o simulador da `ControllerPort` com os cenários.
3. [ ] Handlers MSW da Steam com respostas gravadas; handlers do front para os testes.
4. [ ] Teste do controller com Testcontainers no CI.
5. [ ] Compose do ambiente local com jogo real (`deploy/compose.local-game.yaml`) e arquivos de
       exemplo.
6. [ ] Autoverificação das pastas montadas na inicialização da API.
