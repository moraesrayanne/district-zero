# Amostras para os testes

Arquivos usados pelos testes da API. Os das pastas `logs/`, `players/` e `ini/` são **amostras
reais** do servidor de produção (Build 42.22.2), coletadas em 2026-12-08 na issue #19 (F0-16),
limpas de dados sensíveis e revisadas pela mantenedora. O `.gitattributes` marca esta pasta com
`-text`: o Git guarda os bytes como estão, sem trocar o fim de linha.

> [!NOTE]
> O `district.ini` da raiz desta pasta **não** é real: é o exemplo sintético que o
> `yarn dev:prepare` copia para `apps/api/.dev-data`. A amostra real e reduzida fica em
> `ini/district.ini`.

## Arquivos

| Arquivo                                     | Origem                                                                                                                  | Situação                                       |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `logs/startup.stdout.txt`                   | `docker logs --since 2026-12-05T20:25:00Z --until 2026-12-05T20:27:00Z district-zero`, só o stdout (sem `--timestamps`) | (a) inicialização normal                       |
| `logs/startup.stderr.txt`                   | o mesmo comando, só o stderr                                                                                            | (a) inicialização normal                       |
| `logs/2026-12-05_18-43_DebugLog-server.txt` | `zomboid/Logs/logs_2026-12-05_20-15/2026-12-05_18-43_DebugLog-server.txt`, o arquivo inteiro                            | (c) download de mod e (e) desligamento         |
| `players/2026-12-05_18-43_user.txt`         | `zomboid/Logs/logs_2026-12-05_20-15/2026-12-05_18-43_user.txt`, o arquivo inteiro                                       | entradas e saídas de jogadores                 |
| `players/2026-12-05_20-26_user.txt`         | `zomboid/Logs/2026-12-05_20-26_user.txt`, o arquivo inteiro na hora da coleta                                           | entradas e saídas de jogadores                 |
| `ini/district.ini`                          | `zomboid/Server/district.ini`, reduzido (ver abaixo)                                                                    | estrutura, `Mods=`, `WorkshopItems=` e `Map=`  |
| `lua/sandbox-vars.lua`                      | escrito à mão no formato do `SandboxVars.lua` do jogo, só com valores padrão (ver abaixo)                               | uma opção de cada formato e duas seções de mod |
| `steamapps/workshop/appworkshop_108600.acf` | escrito à mão no formato do arquivo do SteamCMD, a partir da leitura da issue #281 (ver o fim deste arquivo)            | os 3 itens de exemplo, um deles desatualizado  |

Todos os arquivos estão em ASCII ou UTF-8 sem BOM, com fim de linha LF, como no servidor.

### `logs/startup.stdout.txt` e `logs/startup.stderr.txt`

Inicialização do contêiner recriado em 2026-12-05 às 20:25:47 (UTC), separada em stdout e stderr
como a E4-03 faz. O recorte termina às 20:27:00, oito segundos depois do `SERVER STARTED`.

- Linhas 1 a 89 do stdout: o SteamCMD baixa a si mesmo (`Downloading update`) e confere o jogo,
  que já estava atualizado (linha 89: `Success! App '380870' already up to date.`). Isso **não**
  é uma atualização do jogo.
- Linha 113: `version=42.22.2 3d39148846`.
- Linha 203 em diante: os 12 itens da Workshop já instalados (`GetItemState()=Installed`,
  `CheckItemState -> Ready`).
- Linha 2520: `*** SERVER STARTED ****`.
- O stdout tem sequências de escape ANSI (cores do SteamCMD), mantidas como vieram.
- O stderr tem as linhas do `steamcmd.sh`, os avisos `WARNING:` do Java e quase todos os erros:
  107 das 113 linhas com `ERROR`, e todas as pilhas de exceção (linhas que começam com tab). No
  arquivo do jogo, as duas saídas aparecem misturadas.

### `logs/2026-12-05_18-43_DebugLog-server.txt`

O arquivo de log do próprio jogo na execução anterior (de 2026-12-05 18:43 a 20:25). Ele tem o
mesmo conteúdo do stdout do contêiner, com duas diferenças de formato que os leitores precisam
tratar:

- cada linha começa com a data e a hora: `[05-12-26 20:25:38.328] LOG  : General ...`;
- o jogo acrescenta um ponto no fim da mensagem: `*** SERVER STARTED ****.` no arquivo, contra
  `*** SERVER STARTED ****` no stdout.

Trechos:

| Linhas      | Conteúdo                                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| 1 a 92      | início do jogo, `version=42.22.2`                                                                              |
| 93 a 851    | **download dos 12 mods**: `GetItemState()=None`, `DownloadPending`, `Downloading`, `onItemDownloaded`, `Ready` |
| 852 a 4076  | carga dos mods, avisos e erros não fatais, `SERVER STARTED` (4073)                                             |
| 4077 a 4463 | servidor no ar: pilhas de exceção de mods, entradas de jogador, salvamentos automáticos a cada 15 min          |
| 4464 a 4481 | **desligamento**: `Shutdown handling started.` até `Shutdown handling finished.`                               |

### `players/*_user.txt`

Os dois arquivos completos: três sessões do `Jogador1` em 05/12 e uma do `Jogador1` e uma do
`Jogador2` no arquivo atual. Cada sessão tem `Connection add`, `attempting to join`,
`allowed to join`, `loading time`, `fully connected (x,y,z)`, `Connection disconnect`,
`Connection remove` e `disconnected player (x,y,z)`.

Formato das linhas: `[dd-mm-aa HH:MM:SS.mmm]`. O horário está em UTC: o contêiner foi recriado às
20:25:47 (UTC) e a primeira entrada do arquivo atual é de 20:30:50 no mesmo dia. O leitor
(`core/user-log`) usa as linhas `fully connected` como entrada e `disconnected player` como saída.
Qual `*_user.txt` é o atual (a modificação mais recente na raiz de `DZ_LOGS_DIR`) ainda precisa
ser conferido com uma listagem da pasta na próxima sessão local com SSH.

### `ini/district.ini`

Reduzido a 16 blocos inteiros do arquivo real (as linhas de comentário, a linha da chave e a
linha vazia que separa os blocos), na ordem original: `PVP`, `PauseEmpty`, `Open`, `DefaultPort`,
`UDPPort`, `Mods`, `Map`, `MaxPlayers`, `SaveWorldEveryMinutes`, `RCONPort`, `RCONPassword`,
`Password`, `WorkshopItems`, `BackupsCount`, `BackupsOnStart` e `ChatMessageSlowModeTime` (o
último bloco do arquivo). Como no original, o arquivo **não** termina com quebra de linha.

### `lua/sandbox-vars.lua`

Arquivo **reduzido e sintético** (#244, E12-01) no formato do `SandboxVars.lua` que o jogo escreve
(Build 42, `VERSION = 6`): 4 espaços de indentação, uma opção por linha, vírgula no fim de todas as
linhas (inclusive a última de cada tabela), fim de linha LF, sem BOM e com quebra de linha no fim do
arquivo. Os comentários de cada opção são **o texto do próprio jogo**, copiado sem alteração (inclusive
os espaços duplos). Os **valores** são os padrões que o jogo documenta nos comentários (`Default`);
onde o comentário não traz padrão (sim ou não, texto), o valor é o padrão conhecido do jogo.
Ele **não** saiu de um mundo novo: a #244 seguiu a opção B (ler o arquivo do servidor, só leitura) e
o escreveu a partir da estrutura e dos comentários dele. **Nenhum valor do servidor real entrou**; o
arquivo real nunca vai para o Git.

| Caso                                             | Opção                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| lista `N = Texto` com `Default = Texto`          | `Zombies`, `ZombieLore.Speed`, `Basement.SpawnFrequency`                  |
| lista sem descrição, só `Default = Normal`       | `AnimalMilkIncModifier`                                                   |
| inteiro com `Min`, `Max` e `Default`             | `ZombieConfig.PopulationPeakDay`, `DoorOpeningPercentage` (sem descrição) |
| inteiro negativo e limite `2147483647`           | `DaysForRottenFoodRemoval`, `WaterShutModifier`                           |
| decimal (`0.8`, `1.0`, `216.0`)                  | `FoodLootNew`, `RollsMultiplier`, `HoursForCorpseRemoval` (`Min: -1.00`)  |
| sim ou não, com e sem comentário                 | `ZombieMigrate`, `TrafficJam` (espaço duplo), `ExampleMod.EnableExtras`   |
| texto                                            | `LootItemRemovalList`                                                     |
| sem comentário nenhum                            | `VERSION`, `StartYear`                                                    |
| aviso no rótulo (`(not recommended)`)            | `GeneratorSpawning`                                                       |
| aviso no texto (`<BHC> [!] ... [!] <RGB:1,1,1>`) | `RollsMultiplier`, `PlaceDirtAboveground`                                 |
| recomendação forte de manter o padrão            | `ZombieConfig.ZombiesCountBeforeDelete`                                   |
| tabela `Zombies` → `PopulationMultiplier`        | comentário de `ZombieConfig.PopulationMultiplier`                         |
| tabelas aninhadas do jogo                        | `Basement`, `ZombieLore`, `ZombieConfig`                                  |
| seção de mod **com** comentários                 | `ExampleMod` (escrita à mão)                                              |
| seção de mod **sem** comentários                 | `ExampleLib` (escrita à mão)                                              |

As duas seções de mod são inventadas, no formato das reais (o comentário só traz `Min`, `Max` e
`Default`, e só nas opções numéricas). As variantes de casos de borda ficam em `lua/synthetic.*.lua` (abaixo).

### `lua/synthetic.*.lua`

Fixtures **sintéticas** dos casos de borda do `core/lua` (#245, E12-02), com as mesmas quatro opções
(`VERSION`, `Zombies`, `FoodLootNew` e `ZombieConfig.PopulationMultiplier`) e variando só no formato:
`lf`, `crlf`, `mixed-eol` (CRLF, LF e CR sozinho na mesma linha do tempo), `bom` (BOM no começo) e
`no-final-break` (sem quebra na última linha). O `tricky` reúne o que o jogo não escreve, mas o leitor
aceita: `--` dentro de texto entre aspas, aspas escapadas, aspas simples, vírgula a mais, última
opção sem vírgula e comentários antes e depois do bloco. Os arquivos que o leitor recusa (truncado,
chave repetida, chamada de função e outros) ficam como texto dentro do próprio teste.

### `ini/synthetic.*.ini`

Fixtures **sintéticas** (nenhum valor é de servidor real) dos casos de borda do `core/ini` (#82).
Todas têm as mesmas chaves (`ResetID`, `Mods=`, `Password=senha-senha-senha`, `WorkshopItems=`,
`Map=`, `ServerPlayerID`) e variam só no formato: `lf`, `crlf`, `mixed-eol` (CRLF e LF na mesma
linha do tempo), `bom` (BOM no começo), `no-final-break` (sem quebra na última linha), `prefixed`
(`Mods=\idA;\idB`), `missing-key` (sem `WorkshopItems=`) e `duplicated-key` (duas linhas `Mods=`).
O `Password=senha-senha-senha` existe para os testes conferirem que nenhum resultado nem erro
devolve o valor de uma chave que não é das três.

## O que foi substituído

| Dado                   | No bruto                       | Na amostra                                                                                                                        |
| ---------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Nomes de jogadores     | dois nomes reais               | `Jogador1` e `Jogador2`, na ordem da primeira aparição, sempre o mesmo nome para a mesma pessoa                                   |
| SteamIDs dos jogadores | dois SteamIDs reais            | `76561190000000001` e `76561190000000002`, consistentes com os nomes. Ficam abaixo da base `76561197960265728`, então não existem |
| `Password=`            | a senha de entrada do servidor | valor removido                                                                                                                    |

Só mudaram as linhas que tinham esses dados: 3 no `DebugLog-server.txt` (`Steam client ... is
initiating a connection`), 24 e 16 nos dois `user.txt`. O `startup.stdout.txt` e o
`startup.stderr.txt` são idênticos aos brutos.

## O que ficou como está, e por quê

- **Workshop IDs e Mod IDs:** são públicos e os testes precisam deles.
- **`76561197960265728`** (linha 19 do `startup.stderr.txt`): é a base dos SteamIDs, uma constante
  pública da Steam, e não uma pessoa.
- **`guid=` das conexões:** números aleatórios que o RakNet cria a cada conexão; não identificam
  ninguém.
- **Caminhos `/home/pz/...` e `/data/...`:** são caminhos de dentro do contêiner (`pz` é o usuário
  do jogo na imagem), não da VPS.
- **Coordenadas `(x,y,z)`:** posições dentro do mapa do jogo.
- Os logs não têm IPv4 nem IPv6, por isso nada foi trocado por `203.0.113.x` ou `2001:db8::x`.

## O que foi cortado

- **`ini/district.ini`:** os demais blocos do arquivo real. Entre eles, os que tinham dados que
  não podem ir para o repositório: `ServerWelcomeMessage`, `PublicName`, `PublicDescription`,
  `ResetID`, `ServerPlayerID`, `Seed`, `server_browser_announced_ip` e todas as chaves do
  Discord (`DiscordToken`, canais) e do `WebhookAddress`. O `RCONPassword` já estava vazio no
  servidor.
- **Logs:** nenhum corte dentro dos arquivos. O recorte do `docker logs` é só pelo intervalo de
  tempo (`--since` e `--until`).
- Os arquivos `*_connections.txt` não entraram: trazem o IP dos jogadores e nenhuma tarefa do
  backlog os lê (a E6-01 usa o `*_user.txt`).

## O que ainda falta

Não existia no histórico do servidor na hora da coleta, e não foi provocado na produção:

| Situação                                       | Por que falta                                                                                                                                                             | Quando coletar                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| (b) inicialização com atualização do jogo      | o jogo estava atualizado em todas as inicializações guardadas                                                                                                             | na próxima atualização natural do jogo, numa issue de continuação                      |
| (c) download de mod **no stdout do contêiner** | só existe no `DebugLog-server.txt`: o contêiner que fez o download foi recriado e o `docker logs` dele se perdeu                                                          | na próxima atualização natural de um mod, na mesma issue de continuação                |
| (d) uma falha                                  | não houve queda nem falha de inicialização. Há só erros não fatais (`ERROR:`, `NoSuchFileException`, `PZXmlParserException` de mods), que já estão nas amostras (a) e (c) | no ambiente local com jogo real (ADR-0010), quando a E5-08 precisar; nunca na produção |
| (e) desligamento **no stdout do contêiner**    | o mesmo motivo do item (c): só existe no `DebugLog-server.txt`                                                                                                            | na próxima parada da produção, na mesma issue de continuação                           |

## `steam/`: a Workshop da Steam

Respostas no formato da Steam Web API (`IPublishedFileService`), usadas pelos testes da API (MSW) e
pelo modo gravado (`DZ_STEAM_MODE=recorded`). Cada arquivo é o JSON de uma chamada.

> [!WARNING]
> Estes arquivos são **sintéticos**, escritos à mão no formato da Steam, com IDs `10000000xx` e
> textos de exemplo. **Nenhuma resposta real da Steam entrou no repositório** (nem item, nem
> autor, nem imagem). A validação com itens reais (KI5 e `damnlib`, risco 8 da arquitetura) é um
> passo manual da mantenedora: `yarn workspace @dz/api record:steam` grava respostas reais
> reduzidas com a chave dela, que ela revisa antes de trocar estes arquivos.

| Arquivo                   | Chamada      | Para quê                                                                                    |
| ------------------------- | ------------ | ------------------------------------------------------------------------------------------- |
| `search.json`             | `QueryFiles` | busca com três itens                                                                        |
| `search-empty.json`       | `QueryFiles` | busca sem resultado (texto `empty` no modo gravado)                                         |
| `details-1000000001.json` | `GetDetails` | item com BBCode, dois Mod IDs, um item obrigatório que existe e outro que sumiu da Workshop |
| `details-1000000002.json` | `GetDetails` | a biblioteca exigida pelo item anterior                                                     |
| `details-1000000003.json` | `GetDetails` | item com mapa: `Mod ID :`, `ModID:`, duas pastas de mapa                                    |
| `details-1000000004.json` | `GetDetails` | uma coleção (recusada: `collection`)                                                        |
| `details-1000000005.json` | `GetDetails` | item de outro jogo (recusado: `other_app`)                                                  |
| `details-1000000006.json` | `GetDetails` | descrição sem `Mod ID:`                                                                     |

Um ID sem arquivo responde como a Steam responde a um item que não existe (`result: 9`).

### Hosts das imagens

As prévias só valem em `https` e nestes hosts (a constante `PREVIEW_HOSTS` do adaptador e a fonte do
`img-src` da CSP do Caddy, #112); qualquer outro vira `null`:

`images.steamusercontent.com`, `steamuserimages-a.akamaihd.net`, `cdn.akamai.steamstatic.com`,
`shared.akamai.steamstatic.com`, `cdn.cloudflare.steamstatic.com`.

A lista veio da documentação e do que a Steam costuma usar; **confira com as gravações reais**.

## `workshop/`: a pasta da Workshop

A estrutura de `DZ_WORKSHOP_DIR` (`<workshopId>/mods/<pasta do mod>/...`), com arquivos **sintéticos**
(IDs `10000000xx`, nomes `Example...`). Os IDs `1000000001` a `1000000003` coincidem com as
fixtures da Steam, para a lista de instalados juntar os dois lados. O leitor é `platform/workshop-files`.

> [!WARNING]
> A estrutura da B42 **não foi conferida com itens reais** (KI5 e `damnlib` baixados pelo SteamCMD,
> como a issue #93 recomenda): é a regra abaixo, escrita a partir da documentação. Conferir e
> ajustar é um passo manual da mantenedora.

Regra de onde ficam os arquivos de cada mod (a mesma para o `mod.info` e para os mapas):

1. as subpastas de versão (`42`, `42.13`...), da mais nova para a mais antiga;
2. a própria pasta do mod;
3. a pasta `common`.

O `mod.info` vale o do primeiro lugar que tiver um; as pastas de mapa (`media/maps/<pasta>`) são a
união de todos os lugares.

| Item         | O que cobre                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------- |
| `1000000001` | dois mods; um deles com `mod.info` na raiz, em `42` e em `41` (vale o `42`); `require=` com `\` |
| `1000000002` | a biblioteca exigida pelo item anterior                                                         |
| `1000000003` | mapa: `media/maps` na raiz do mod e dentro de `42`                                              |
| `1000000006` | oferece o mesmo Mod ID que o `1000000002` (conflito)                                            |
| `1000000007` | `id=` do `mod.info` diferente do Mod ID escolhido ao instalar                                   |
| `1000000008` | `mod.info` acima de 64 KB (recusado)                                                            |
| `1000000009` | pasta do item sem `mods/` (download em andamento)                                               |
| `1000000010` | `mod.info` só em `common`                                                                       |

## `steamapps/workshop/appworkshop_108600.acf`: o registro da Workshop do SteamCMD

**Sintético**, escrito à mão (spike #281, E17-01): nenhum valor, caminho ou dado do servidor real
entrou. O formato (KeyValues da Valve, com tabs; todos os valores são texto) foi conferido contra o
arquivo real da VPS, lido só para leitura. Fica em `<steamapps>/workshop/`, ao lado de `content/`: no
contêiner da API, `/srv/game/steamapps/workshop/appworkshop_108600.acf` (a pasta `steamapps` é montada
inteira, só leitura).

Os três itens usam os Workshop IDs `1000000001` a `1000000003` e o `time_updated` de
`steam/details-*.json` (`1765000000`), para um teste juntar os dois lados:

| Item         | `timeupdated` | Contra a Steam (`1765000000`)                                    |
| ------------ | ------------- | ---------------------------------------------------------------- |
| `1000000001` | `1765000000`  | em dia                                                           |
| `1000000002` | `1764000000`  | **desatualizado**: o autor publicou depois do que está instalado |
| `1000000003` | `1765000000`  | em dia                                                           |

- **Raiz:** `appid`, `SizeOnDisk` (a soma dos `size` dos itens), `NeedsUpdate`, `NeedsDownload`,
  `TimeLastUpdated`, `TimeLastFullCheck`, `TimeLastAppRan` e `LastBuildID`. No servidor real, todos
  menos `appid` e `SizeOnDisk` ficam em `0`: não servem de sinal.
- **`WorkshopItemsInstalled`:** um bloco por item, com a chave igual ao Workshop ID: `size` (bytes),
  `timeupdated` (segundos desde 1970, UTC) e `manifest`.
- **`WorkshopItemDetails`:** os mesmos itens com `manifest`, `timeupdated`, `timetouched`,
  `latest_timeupdated` e `latest_manifest`.
- `timeupdated` é a data em que o **autor** publicou a versão instalada, não a do download.
  `latest_*` é o que o SteamCMD viu na última verificação; `timetouched` é igual para todos os itens e
  não é a data de download de nenhum.
- Os manifestos (`9000000000000000001`...) e `timetouched` (`1765100000`) são inventados.
- O arquivo real não trouxe o `subscribedby` nem outro dado de pessoa; o leitor deve ler só as chaves
  acima e ignorar o resto.
