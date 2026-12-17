# ADR-0017: Histórico de jogadores: entra no produto, com o mínimo de dado e 90 dias de prazo

**Status:** Aceito
**Data:** 2026-12-17
**Decisores:** Mantenedores do projeto
**Resolve:** PRD BKP-04 e §16 #9 (spike #332)

## Contexto

O PRD deixou o BKP-04 ("quem entrou e quando") em aberto. O que existe hoje: o serviço de jogadores
([`modules/server/players`](../../apps/api/src/modules/server/players/service.ts)) lê o `*_user.txt`
a cada poucos segundos e o `parseUserLog` ([`core/user-log`](../../apps/api/src/core/user-log/parse.ts))
já separa as linhas de entrada (`fully connected`) e de saída (`disconnected player`), com o horário
do próprio log. Hoje só a lista de quem está online sai disso; nada é guardado.

O que pesa na decisão:

- Nome de jogador é **dado pessoal de terceiros**. O banco do dashboard vai para o backup (PRD §11.5,
  `sqlite3 .backup` + restic), então o que for guardado também sai do servidor nessa cópia.
- A linha do log traz o identificador da Steam e a posição do jogador na mesma linha. Nenhum dos dois
  é necessário para "quem entrou e quando".
- O repositório é público e a mantenedora é a administradora de um servidor privado: o histórico serve
  para ela saber quem andou por lá, não para vigiar jogadores.
- O §8.1 do PRD não prevê uma tela para isso, e o menu não deve crescer sem necessidade.

## Opções

| Opção                                                                                                                                           | Avaliação                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A. Entra: só nome no jogo e horários de entrada e saída, 90 dias, numa tela só do computador aberta por um link na lista de jogadores do Painel | **Escolhida.** Responde à pergunta do BKP-04 com o mínimo de dado, e o link fica onde a pessoa já olha os jogadores. |
| B. Entra só como um bloco no Painel ("quem esteve hoje"), sem tela nova                                                                         | Não dá para ver além de um dia, e o Painel é a tela do celular: mais dado pessoal na tela que o celular abre.        |
| C. Não entra                                                                                                                                    | Fica como o plano de saída se a mantenedora mudar de ideia: as tarefas E15-09 a E15-12 não seriam trabalhadas.       |

## Decisão

Opção A. O BKP-04 **entra no produto**, com as regras abaixo.

### Que dados

- **Guardamos:** o nome no jogo, o horário de entrada (`joinedAt`) e o de saída (`leftAt`, nulo
  enquanto o jogador está online).
- **Nunca guardamos:** IP, identificador da Steam, posição, chat ou qualquer outro campo da linha do
  log. O identificador da Steam, que está na mesma linha, não chega nem à porta de gravação (E15-10).
- **Fora do escopo do épico:** estatística por jogador, ranking, tempo total jogado, mapa e chat.

### Por quanto tempo

- **90 dias**, o mesmo prazo do IP da Atividade (ATV-03, `modules/activity/ip-retention.ts`), numa
  constante só. Depois disso a linha é apagada, e não anonimizada: o nome é justamente o dado pessoal.
- O apagamento roda na partida da API e uma vez por dia, em lote pequeno, como o do IP.
- O prazo vale também para o que já estiver no backup do banco: por isso é curto.

### De onde vem

- **Dos eventos do log, não da comparação da lista online.** Comparar a lista a cada leitura perderia
  quem entrou e saiu entre duas leituras e os períodos com a API fora do ar. O serviço de jogadores
  ganha uma porta (`PresenceSink`) chamada com cada evento novo, já com o horário do log.
- **Nunca o passado:** a configuração `ingestFrom` guarda o instante da ativação e nada anterior é
  importado.
- **Sem RCON.** Reaproveita o leitor do `*_user.txt` (PAI-03); nenhuma leitura nova de disco.
- **Sem duplicar:** índice único em (nome, `joinedAt`) e releitura do arquivo desde o começo na
  partida, ignorando o que já existe. Gravar a posição já lida seria outro estado a manter.
- **Queda do jogo sem saída no log:** as sessões abertas são fechadas no início da nova execução.
  Uma saída sem entrada conhecida (log cortado) não cria linha órfã.

### Onde aparece

- **Um link "Ver histórico" na lista de jogadores do Painel**, que abre uma rota nova, **só do
  computador** (no celular vale o aviso "Esta área só está disponível no computador", §8.2).
- **Sem item novo no menu.** A rota não aparece na navegação principal.
- **Conteúdo:** as sessões por dia, da mais recente para a mais antiga (últimos 7 dias por padrão, até
  o prazo), "online agora" para a sessão em andamento, o aviso "guardamos 90 dias" e o estado vazio.
  Horários em `America/Sao_Paulo`. Paginação ou "carregar mais", sem rolagem infinita sem controle.
- **API:** `GET /api/players/history`, protegida pela sessão, com contrato no pacote compartilhado
  (nome e horários, o `serverNow` e o prazo em dias). Nenhum filtro vindo do navegador sem validação.

### Segurança e dados de teste

- Sem IP, identificador da Steam nem posição na resposta da API (testado), no banco e nas amostras.
- Os testes e as amostras usam nomes sintéticos (`Jogador1`, `Jogador2`...), nunca nomes reais.
- O histórico só é visível depois do login com 2FA, como o resto do dashboard.

## O desenho da tela

O `docs/design/` ainda não tem esta tela, e o CLAUDE.md pede o design antes de qualquer trabalho de
tela. A recomendação para o desenho, a ser confirmada pela mantenedora no Claude Design:

- reaproveitar o padrão da lista por dia da Atividade (cabeçalho do dia, uma linha por sessão com o
  nome, a hora de entrada e a de saída ou "online agora");
- o aviso de retenção no topo, em uma linha, e o estado vazio no mesmo estilo dos outros;
- nenhum componente novo além da própria lista.

A E15-12 (tela) só começa depois dessa confirmação; as tarefas de dados e API (E15-09 a E15-11) não
dependem dela.

## Ajuste das tarefas

| Tarefa                                     | Ajuste                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| E15-09 (#333) tabela, repositório, limpeza | Como escrita: `player_sessions`, índice único em (nome, `joinedAt`), `retention.ts`, `ingestFrom`. |
| E15-10 (#334) gravar a partir do log       | Como escrita: porta `PresenceSink`, só eventos depois de `ingestFrom`.                             |
| E15-11 (#335) contrato e endpoint          | Como escrita.                                                                                      |
| E15-12 (#337) tela e link                  | Como escrita, **depois** da confirmação do desenho.                                                |
| E15-13 (#338) documentação e conferência   | Inclui a conferência manual do BKP-04 (nenhum IP, Steam ID ou posição na tela, na API e no banco). |

## Consequências

- Passa a existir uma tabela com dado pessoal de terceiros: o prazo de 90 dias e o apagamento
  automático são parte da funcionalidade, não opcionais.
- A lista de jogadores do Painel ganha um link; o menu, as rotas do celular e o §8.1 só mudam pela
  nota de que a tela é uma sub-rota do Painel.
- Se a mantenedora decidir por "não entra" (opção C), basta fechar o BKP-04 como fora do produto: nada
  foi implementado antes desta decisão.
