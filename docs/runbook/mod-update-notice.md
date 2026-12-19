# Aviso de atualização dos mods

Na aba **Instalados**, o cartão de um mod (e o diálogo de detalhes dele) pode mostrar
"Atualização disponível, será baixada ao ligar". É o MOD-08 do PRD, calculado sozinho: não há botão
para atualizar nem para verificar. Este texto explica de onde vem o aviso, quando ele some e onde ele
erra. O estudo que o embasa é o spike #281, com o resultado no
[comentário do épico E17 (#271)](https://github.com/moraesrayanne/district-zero/issues/271#issuecomment-7824971728).

> [!NOTE]
> O Painel **não atualiza** o mod. Quem baixa a versão nova é o SteamCMD, quando o jogo liga. O aviso só
> diz que, ao ligar, vai haver download.

## De onde vem

O aviso compara duas datas, por mod:

| Data                    | De onde vem                                                                            | O que quer dizer                                            |
| ----------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `time_updated` da Steam | A Steam Web API, a mesma consulta que dá o título e a imagem (cache de 10 minutos)     | Quando o **autor** publicou a última versão                 |
| `timeupdated` do `.acf` | `appworkshop_108600.acf`, em `<steamapps>/workshop/` (no contêiner da API, só leitura) | Quando o **autor** publicou a versão que está **instalada** |

Steam **maior** que o arquivo: há versão nova. Igual ou menor: em dia. Os dois valores são segundos
desde 1970, em UTC. O `timeupdated` do arquivo **não** é a hora do download; a `timetouched` também
não, e o leitor não a usa.

O leitor lê só o `timeupdated` de cada item de `WorkshopItemsInstalled`. Nada mais do arquivo (nem
campos de pessoa, se uma versão futura os trouxer) sai da API.

## Quando o aviso aparece, some ou não aparece

- **Aparece** quando o autor publica uma versão depois da instalada. O arquivo não muda sozinho: ele
  só é reescrito quando o jogo liga. Por isso o aviso pode surgir a qualquer hora, entre duas partidas.
- **Some** depois de um "Ligar" que baixou a versão nova: o SteamCMD grava o `timeupdated` novo, e o
  Painel relê o arquivo a cada listagem. Nenhum botão faz isso antes.
- **Não aparece** (o campo vem `null`, "não sei") quando falta um dos lados: a Steam fora do ar ou sem
  chave configurada, o arquivo ausente, ilegível ou cortado (o SteamCMD o escreve ao ligar), o mod sem
  entrada no arquivo (listado e ainda não baixado) e a instalação que espera o próximo "Ligar". A lista
  de mods funciona como sempre nesses casos.

## O limite conhecido

Se o autor só edita o **texto da página** (descrição, imagem), a Steam pode mudar o `time_updated`
sem haver nada novo para baixar, e o aviso aparece. Ele pode não sumir no "Ligar" seguinte: **isto não
foi confirmado**, porque o spike não observou o caso. A pista a investigar é comparar o identificador
do conteúdo da Steam (`hcontent_file`) com o `manifest` do arquivo, que muda só quando há conteúdo
novo; as amostras do repositório não têm esse campo, então hoje o aviso se baseia só nas datas.

Outros casos que o spike não observou: um mod que o autor removeu da Steam, e o arquivo com
`latest_timeupdated` maior que `timeupdated` (o SteamCMD viu a versão nova e ainda não a baixou).

## Como conferir

- No simulador (`yarn dev`): copie `apps/api/test/fixtures/steamapps/workshop/appworkshop_108600.acf`
  para `apps/api/.dev-data/steamapps/workshop/` (o `yarn dev:prepare` já faz isso na primeira vez) e
  instale os mods de exemplo `1000000001` a `1000000003`. O `1000000002` aparece com o aviso; os outros
  dois, sem. Com a Steam fora do ar (derrube a rede do simulador gravado) nenhum aviso aparece.
- Na VPS: a conferência do primeiro uso real acontece na janela de validação seguinte; o resultado vai
  no comentário do épico E17 (#271). Os passos estão em [`docs/quality.md`](../quality.md), seção 9.
