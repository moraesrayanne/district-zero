# ADR-0003: Supervisor dentro da API e operações em fila, persistidas

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

O servidor tem sete estados (PRD §6.2.3). Alguns vêm das ações do próprio dashboard (Desligando),
outros do log (Atualizando, Ligando, Ligado), outros de tempos limite (Falhou ao ligar) e outros de
coisas que acontecem sem o dashboard (Com problema, um "ligar" feito na VPS, o `unless-stopped` do
Docker). As operações são longas (uma inicialização com atualização leva minutos; desligar, até 2
minutos) e têm várias etapas (o ciclo de reinício da §7.4). Dois usuários podem clicar ao mesmo
tempo; o backup das 03:00 precisa bloquear tudo (§7.5); nenhum arquivo pode ser gravado com o jogo
ligado (§7.1).

Se cada handler HTTP chamasse o controller diretamente, dois cliques poderiam se misturar, um
reinício da API no meio de uma operação perderia o acompanhamento dela, e a tela mostraria o que a
última requisição supôs.

## Decisão

1. **Supervisor**: um componente de vida longa na API que observa e é dono do estado do servidor.
   - Consulta o estado do contêiner no controller (~2 s) e acompanha o log durante a inicialização.
   - Passa as observações por uma **função pura** `proximo(estado, evento) → estado` em
     `core/server-state`.
   - Publica as mudanças de estado no barramento de eventos (→ SSE, Atividade).
   - Detecta mudanças externas: `StartedAt`/`RestartCount` mudou sem operação nossa → "Com
     problema" ou "ligado fora do dashboard" (+ alerta de pendências).
2. **Executor de operações**: toda alteração passa por um único executor com **uma vaga só**. Antes
   de rodar, ele confere a trava do backup, o estado atual e as pré-condições. Uma segunda
   requisição enquanto outra roda recebe `409`, com a operação em andamento.
3. **Operações persistidas**: cada operação é uma linha com o tipo, quem pediu e a etapa atual. Ao
   iniciar, a API reconcilia: um `restart` parado em "ligando" volta a ser acompanhado; um parado
   antes de "terminou de desligar" é marcado como falha, com o motivo, e nunca é repetido em
   silêncio.
4. **Trava do backup**: um diretório de trava criado com `mkdir` (atômico) na pasta compartilhada
   `run/`, usado do mesmo jeito pelo script de backup e pela API, com dono, horário e tempo limite
   para considerar a trava abandonada. A API pega a trava enquanto roda uma operação que grava
   arquivos ou mexe na energia, de modo que um backup que comece nesse meio-tempo espere.

## Opções consideradas

### Opção A: handlers sem estado chamando o controller

| Dimensão     | Avaliação                                                       |
| ------------ | --------------------------------------------------------------- |
| Complexidade | Baixa no começo, alta depois                                    |
| Correção     | Fraca: condições de corrida, acompanhamento perdido no reinício |

**Prós:** o mínimo de código para começar.
**Contras:** nenhuma fonte única de verdade para o estado; corridas entre usuários; nada para
retomar.

### Opção B: supervisor + trava interna + operações persistidas (escolhida)

| Dimensão      | Avaliação                                                                             |
| ------------- | ------------------------------------------------------------------------------------- |
| Complexidade  | Média                                                                                 |
| Custo         | Nenhum                                                                                |
| Correção      | Forte para uma instância                                                              |
| Testabilidade | Alta: a função de estado é pura; o executor é testado com controller e relógio falsos |

### Opção C: fila de tarefas externa (BullMQ + Redis ou similar)

**Prós:** novas tentativas, visibilidade, várias instâncias.
**Contras:** mais um contêiner e mais memória numa VPS compartilhada; o problema é uma tarefa por
vez numa máquina, que uma trava interna já resolve.

### Opção D: `flock` para a trava do backup

**Prós:** o kernel libera a trava quando o dono morre.
**Contras:** o Node não tem `flock` nativo; exigiria um módulo nativo. O `mkdir` é atômico,
funciona no bind mount dos dois lados e é trivial em bash. A trava abandonada é tratada por tempo
limite.

## Análise dos trade-offs

A opção B exige algum desenho de início (a função de estado, a tabela de operações), mas todos os
critérios de aceite mais críticos (§15, itens 4, 6, 7, 10 e 11) dependem de saber o estado real e
de nunca rodar duas alterações ao mesmo tempo. Deduzir o estado do que é observado, e não do que foi
pedido, é o que faz funcionar os casos "ligado fora do dashboard" e "Com problema".

## Consequências

- Fica mais fácil: um único lugar para garantir "nada de gravar com o jogo ligado" e "nada durante
  o backup"; estado consistente entre abas e usuários via SSE.
- Fica mais difícil: a função de estado e os leitores de log precisam de bons exemplos de logs reais.
- Rever: consulta a cada 2 s versus fluxo de eventos do Docker, se a consulta se mostrar lenta ou
  cara.

## Itens de ação

1. [ ] Reunir logs reais, sem dados sensíveis, de: inicialização normal, com atualização do jogo,
       com download de mod, falha ao ligar e desligamento.
2. [ ] Implementar `core/server-state` e `core/log-markers` com esses exemplos.
3. [ ] Definir o protocolo da trava (caminho, conteúdo, tempo limite) e combinar com quem mantém o
       script de backup.
4. [ ] Implementar o executor e a tabela de operações; testar o caso da API reiniciando no meio de
       uma operação.
