# ADR-0014: Detectar a nova versão do jogo pelo serviço steamcmd.net, com falha silenciosa

**Status:** Aceito
**Data:** 2026-12-09
**Decisores:** Mantenedores do projeto
**Resolve:** PRD §16 #4 (spike #105)

## Contexto

O PRD quer um aviso informativo no Painel quando existir uma versão do jogo mais nova que a
instalada ("a atualização acontece no próximo Ligar"), mas só se a detecção for viável. A versão
instalada já é lida do `appmanifest_380870.acf` (`buildid` e `BetaKey`, tarefa #70). Falta saber o
`buildid` mais recente **do branch que o servidor usa**: a Build 42 é distribuída em branches beta, e
o número do branch público não serve.

Restrições:

- sem nova operação no controller (ADR-0006) e sem contêiner ou processo extra;
- nenhum dado do servidor sai da VPS, e nenhum segredo novo;
- poucas consultas por dia;
- a resposta tem de poder ser gravada para os testes com o MSW, como as da Steam (#92).

## O que foi testado

A consulta foi feita em 2026-12-09 por um script descartável (fora do repositório), contra o app
380870 (Project Zomboid Dedicated Server).

| Opção                                                         | Resultado                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. SteamCMD (`app_info_print`)                                | Descartada sem testar: exige rodar o SteamCMD no contêiner do jogo, ou seja, uma operação nova no controller (fora da lista fixa do ADR-0006), ou um contêiner novo.                                                                                                                                                                                                                           |
| B. Steam Web API (`ISteamApps/UpToDateCheck`)                 | **Não serve.** Para o app 380870 responde `success: false` ("Couldn't get app info for the app specified"). Para o jogo (app 108600) responde, mas pela versão do cliente (`required_version`), sem `buildid` e sem branch. Não conhece branches beta.                                                                                                                                         |
| C. Protocolo da Steam, login anônimo                          | Daria o dado exato, mas não foi prototipada. A biblioteca usual (`steam-user`, MIT) tem 17 dependências diretas e cerca de 7,5 MB, pede uma conexão de longa duração, e a última publicação no npm é de dezembro de 2025. Custo e risco altos para um aviso informativo.                                                                                                                       |
| D. `api.steamcmd.net` (espelho dos dados de produto da Steam) | **Funciona.** `GET https://api.steamcmd.net/v1/info/380870` responde 200 em cerca de 0,8 s, sem autenticação, com `data["380870"].depots.branches.<branch>.buildid`. Os branches vistos foram `public`, `42.19`, `42.21`, `legacy41` e `pre-release`. O site diz que o serviço é gratuito, sem restrições específicas, de código aberto, e que as mudanças chegam em segundos depois da Steam. |
| E. Não detectar                                               | Sempre possível; o estado "Atualizando" já mostra quando a atualização acontece ao ligar.                                                                                                                                                                                                                                                                                                      |

Protótipo (descartável): lê `buildid` e `BetaKey` do `appmanifest` sintético do repositório e consulta
o branch pedido. Com o branch `42.19` devolveu o `buildid` do branch e `updateAvailable: true`
contra o `buildid` sintético; com um branch que não existe, `latest: null`. Os números mudam de um
branch para outro, como devem.

O que **não** foi conferido: o `buildid` instalado no servidor real contra o do serviço, e a mudança
do número num dia de atualização de verdade. Isso entra na janela de validação (ADR-0010), sem
mexer na VPS: a API só lê o `appmanifest` que já lê hoje.

## Decisão

- **Fonte: `api.steamcmd.net` (opção D)**, atrás de uma porta estreita da API
  (`latestBuildId(appId, branch)`). A B não responde pelo app, e a C custa mais do que um aviso
  informativo vale. Trocar de D para C depois muda só o adaptador.
- **Consulta**: a API pergunta no máximo a cada 6 horas e guarda a última resposta em memória. Só
  o número do app vai na requisição: nada do servidor, dos jogadores ou da VPS. Não há chave.
- **Regra**: o branch é o `BetaKey` do `appmanifest` (vazio é `public`). Há atualização quando o
  `buildid` instalado é **diferente** do `buildid` do branch na fonte. Diferente, e não "maior": um
  branch pode voltar para uma versão anterior ("temporary fall-back" já apareceu no `42.21`), e o
  SteamCMD também baixa nesse caso.
- **Falha silenciosa**: serviço fora do ar, resposta inválida (validada com Zod), branch ausente na
  resposta (por exemplo, um branch com senha) ou versão instalada ilegível: o alerta não aparece e
  o erro vai para o log, no máximo uma vez por falha. O Painel nunca mostra erro por causa disso.
- **O alerta**: tipo `game.update_available`, severidade informação (tom neutro do `Banner`), com
  `data: { branch, installedBuildId, latestBuildId }`. Some quando o `appmanifest` passa a ter o
  `buildid` da fonte, isto é, depois do próximo "Ligar" que atualizou. Não aceita "Marcar como visto".
- **Sem efeito na segurança**: o tráfego sai da API, não do navegador, então a CSP não muda. O
  controller e a lista de operações do ADR-0006 ficam como estão. É preciso que a API alcance
  `api.steamcmd.net` pela rede de saída (a mesma que já usa para a Steam Web API).

## Consequências

- Um serviço de terceiros passa a ser uma dependência de um aviso, e só dele. Se sumir, o alerta
  some e nada mais quebra; a troca para a C fica pronta de ser feita.
- O dado é um espelho dos dados de produto da Steam, não a Steam em si. Se ele atrasar, o aviso
  atrasa; se errar o branch, o aviso erra. A conferência na janela de validação compara o número
  da fonte com o do `appmanifest` logo depois de uma atualização conhecida.
- Teste: uma resposta real gravada (reduzida aos campos que a API lê, com números sintéticos) serve
  ao MSW, como as da Steam.
- Nova tarefa no backlog: E9-06, o alerta `game.update_available` (API, shared e banner).

## Alternativas consideradas

- **C** (protocolo da Steam): fica como saída se o serviço de terceiros se mostrar instável. Exige
  decidir antes se uma conexão de longa duração e 17 dependências cabem num aviso informativo.
- **Tirar o alerta do MVP (E)**: seria a saída se nenhuma fonte servisse. A D serve e é barata,
  então o alerta fica, com a falha silenciosa como rede de segurança.
