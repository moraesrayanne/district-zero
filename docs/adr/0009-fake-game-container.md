# ADR-0009: Contêiner de jogo falso para desenvolvimento e E2E

**Status:** Substituído pelo [ADR-0010](0010-environments-and-simulation.md)
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

Boa parte do comportamento do dashboard depende do contêiner do jogo: seus estados, suas linhas de
log (SteamCMD, etapas de carregamento, `SERVER STARTED`, mods carregados), os arquivos que ele lê
ao iniciar e reescreve ao encerrar, e a reação ao SIGTERM. Um servidor real de Project Zomboid
precisa de gigabytes de RAM e de um download da Steam, leva minutos para ligar e não roda no CI. O
PRD pede um fluxo E2E com Playwright contra um contêiner de teste, e que toda funcionalidade que
grava arquivos seja validada num contêiner de teste antes da produção (§12).

## Decisão

Criar uma imagem pequena de **jogo falso** em `dev/fake-game/`, que:

- imprime linhas de log no formato das reais (tiradas de logs reais sem dados sensíveis), com
  atrasos configuráveis;
- simula "atualização" (linhas no estilo do SteamCMD), etapas de "carregamento" e `SERVER STARTED`;
- lê o `district.ini` ao iniciar e informa mods "carregados" ou "com falha" de acordo com ele;
- ao receber SIGTERM, espera N segundos, **reescreve o `district.ini`** como o jogo real e encerra;
- grava linhas de conexão no `*_user.txt` para simular jogadores entrando e saindo;
- tem cenários ligados por variáveis de ambiente: `FAIL_START`, `SLOW_UPDATE`, `CRASH_AFTER`,
  `IGNORE_SIGTERM`, `FAIL_MOD=<id>`.

Ela é usada pelo `compose.dev.yaml` no desenvolvimento local e pela suíte E2E no CI. Uma validação
manual final num contêiner real de teste continua acontecendo antes de usar uma funcionalidade de
gravação em produção (§12).

## Opções consideradas

### Opção A: imagem de jogo falso (escolhida)

| Dimensão     | Avaliação                                            |
| ------------ | ---------------------------------------------------- |
| Complexidade | Baixa a média (um script shell ou Node + Dockerfile) |
| Velocidade   | Segundos por cenário                                 |
| Fidelidade   | Tão boa quanto os exemplos de log que ela reproduz   |

### Opção B: servidor real do jogo no CI

**Prós:** fidelidade total.
**Contras:** pesado, lento, depende de downloads da Steam; instável no CI; impossível provocar
falhas sob demanda.

### Opção C: só mocks (controller falso nos testes de unidade)

**Prós:** o mais rápido.
**Contras:** nunca exercita o controller real, o Docker, as montagens, a gravação atômica nem o SSE
passando pelo Caddy.

## Análise dos trade-offs

O contêiner falso exercita tudo o que é nosso (controller, API do Docker, montagens, gravação de
arquivos, supervisor, SSE, interface) e consegue produzir qualquer falha sob demanda. A fidelidade
depende de amostras de logs reais, que precisamos de qualquer forma para os leitores (ADR-0003).

## Consequências

- Fica mais fácil: desenvolver sem o jogo; E2E determinístico para todos os estados do servidor.
- Fica mais difícil: o jogo falso precisa ser atualizado quando o formato real do log mudar
  (atualizações da B42).
- Rever: se o jogo falso se afastar da realidade, acrescentar uma conferência manual periódica
  contra um servidor real.

## Itens de ação

1. [ ] Reunir logs reais sem dados sensíveis e um `district.ini` reduzido (sem segredos) como
       exemplos.
2. [ ] Implementar a imagem falsa com os cenários.
3. [ ] Ligá-la ao `compose.dev.yaml` e ao job de E2E.
