# Mexer no container durante uma operação do Painel

Ligar, desligar e reiniciar pelo Painel são **operações**: o Painel pede ao controller, espera o
container mudar e, só então, termina. Se alguém mexer no container por fora (um `docker stop`,
`docker restart` ou `docker compose up` na VPS) enquanto uma operação roda, as duas coisas se
cruzam.

> [!NOTE]
> Regra prática: **não mexa no container por fora enquanto o Painel mostra "Desligando",
> "Ligando", "Atualizando" ou uma operação em andamento.** Espere o estado voltar a "Ligado" ou
> "Desligado". Para testar algo na VPS, use o Painel ou espere ele terminar.

## O que o Painel faz se acontecer

O Painel lê o container a cada 2 segundos. O container sempre vence: o Painel não confia em um
estado que o container desmente.

| Situação                                                                                                                   | O que o Painel faz                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O container parou e ligou de novo entre duas leituras durante um desligar ou reiniciar                                     | A operação termina como falha na hora (`CHANGED_OUTSIDE`), sem esperar o teto de 180 s. O estado vira "Ligando" e segue o jogo até "Ligado".                        |
| O container foi ligado por fora no meio de um reiniciar, antes de as alterações pendentes serem gravadas                   | A operação termina como falha (`CHANGED_OUTSIDE`) e **não grava** arquivos com o jogo rodando.                                                                      |
| O jogo reinicia por fora enquanto liga ou atualiza                                                                         | A operação termina como "Falhou ao ligar". Se o jogo chegar ao `SERVER STARTED`, o estado vira "Ligado" (a Atividade registra "terminou de ligar depois do prazo"). |
| O Painel mostra "Desligando" ou "Ligado" sem operação e o container diz outra coisa por 3 leituras seguidas (cerca de 6 s) | O estado se corrige sozinho e a Atividade registra "viu o servidor ser alterado fora do painel".                                                                    |
| A operação pediu para ligar e o container não sobe em 10 leituras seguidas (cerca de 20 s)                                 | "Falhou ao ligar", com a operação encerrada.                                                                                                                        |

A operação que termina assim aparece na Atividade como "não conseguiu reiniciar o servidor" (ou
desligar, ou ligar), com o motivo "O servidor foi alterado fora do Painel durante a operação.".
Depois disso basta clicar de novo: as alterações pendentes continuam pendentes.

## Tetos que continuam valendo

- Parar: 180 s. Passando disso, a operação falha e o Painel mostra "Com problema" se o container
  ainda estiver ligado. Sem nenhuma operação em andamento, se o container continua de pé por
  3 leituras seguidas (cerca de 6 s), o Painel sai sozinho de "Com problema": volta para "Ligado"
  (aproximado, se o container já está de pé há mais que o tempo de um início) e a Atividade registra
  que o servidor mudou por fora. Com o container parado, o estado continua "Com problema".
- Ligar: 10 min (30 min se o log mostrar download do jogo ou de mod), contados do início da
  tentativa. Um Painel que reinicia no meio de uma operação refaz essa conta a partir de então.

## Se o Painel parecer preso

1. Recarregue a página e veja o estado e a Atividade.
2. Confira o container na VPS (`docker ps`, `docker inspect`): o Painel deve ter acompanhado em
   poucos segundos. Se não acompanhou, anexe o horário e os logs da API à issue.
