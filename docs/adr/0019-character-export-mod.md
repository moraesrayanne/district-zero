# ADR-0019: Aba Personagem: um mod nosso, só de leitura, grava um JSON por jogador

**Status:** Proposto (passa a Aceito quando a mantenedora aprovar o PR)
**Data:** 2026-12-19
**Decisores:** Mantenedores do projeto
**Épico:** E19 (#416) · **Spike:** #417

## Contexto

O épico E19 pede uma aba **Personagem**, só de leitura, com o status, as habilidades e os traços do
personagem **da própria pessoa**. O save do jogo é binário e o dashboard só lê arquivos, então a única
saída é um **mod em Lua** rodando no servidor, que grave os dados num arquivo que a API leia (o
[ADR-0017](0017-player-history.md) já fixou a regra de não pegar nada além do necessário, e o
[ADR-0018](0018-permission-profiles.md) cuida de quem vê o quê).

O que pesa na decisão:

- A mantenedora tem receio de **mod de terceiros**: o autor pode publicar uma atualização sem a gente
  ver, e um mod no servidor roda dentro do processo do jogo.
- Os dados são pessoais (de cada jogador). O mod não deve coletar mais do que a tela mostra: nada de
  inventário, peso, posição, identificador da Steam, IP nem mortes.
- O servidor roda em Docker numa VPS pequena, e a API só monta as pastas `Server` (leitura e escrita)
  e `Logs` (só leitura) da pasta do jogo. A pasta inteira não pode ser montada (PRD 11.5).
- Quem joga já instala os mods do servidor pelo Steam, então o mod novo deve seguir o mesmo caminho.

Esta investigação **não instalou nada e não tocou a VPS**. Tudo o que está abaixo vem de ler código
público e documentação, e cada afirmação diz de onde veio.

### Como ler os níveis de certeza

| Marca              | Significado                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Lido no código** | Está nas definições de tipos do Build 42 ou no Lua do próprio jogo. É fato sobre o código, mas **nunca foi executado por nós**. |
| **Dito por mod**   | Um autor de mod afirma isso em comentário ou README, depois de testar no servidor dele. Vale como indício, não como prova.      |
| **Suposição**      | Não achei fonte nem teste. Está na lista da seção "O que só se confirma na VPS", que vira a tarefa E19-04 (#420).               |

As fontes usadas foram: as definições de tipos do projeto
[PZ-Umbrella/Umbrella](https://github.com/PZ-Umbrella/Umbrella) (geradas a partir do Build 42, última
atualização em 2026-12-14), o espelho comunitário do Lua do jogo
[Project-Zomboid-Community-Modding/ProjectZomboid-Vanilla-Lua](https://github.com/Project-Zomboid-Community-Modding/ProjectZomboid-Vanilla-Lua)
(marcado B42.22), o código de três mods (seção 1) e duas páginas de referência de terceiros sobre as
habilidades. O Javadoc oficial e a wiki `pzwiki.net` bloqueiam leitura automatizada (erro 403) e **não
foram usados**.

## 1. Mods existentes

Não encontrei nenhum mod chamado "Panel Stats Exporter" na Workshop, no GitHub nem nas buscas
(o nome pode ser outro ou o mod pode ser pouco divulgado). Os parecidos que existem:

| Mod                                                                                                                               | O que exporta                                                                                                                                                                                                             | Build 42                              | Rede, arquivos, execução dinâmica (lido no código)                                                                                                                                   | Atualização                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **PZ Discord Stats** ([`nickconine/PZDiscordStats`](https://github.com/nickconine/PZDiscordStats), MIT, Workshop 3795094365)      | Um JSON com **todos** os jogadores: vida e membros, fome, sede, resistência, **peso**, zumbis mortos, tempo vivo, arma favorita, **posição**, todas as habilidades (nível, categoria, progresso). **Não exporta traços.** | Sim, é só para B42 e só para servidor | Sem `loadstring`, sem `io`/`os`, sem endereço de rede. Escreve só com `getFileWriter` em um arquivo na pasta de cache do Lua. Usa `pcall` em quase tudo. Um único arquivo de ~32 KB. | Pelo autor, pela Workshop, sem aviso. O README manda o bot ler o arquivo por SFTP (o bot é outro programa, que não usaríamos). |
| **PZ Pulse** (Workshop 3753700423, autor "qwerto"; leitor em [`robertsj3app/pyzpulse`](https://github.com/robertsj3app/pyzpulse)) | Painel do **próprio** personagem no navegador: saúde, carga, **roupas e equipamento**, temperatura, necessidades, humores, habilidades e nutrição. Grava em `Lua/PZ_Pulse/`.                                              | Sim (B42), mas é de **cliente**       | **Não li o código**: a Workshop só entrega o mod instalado, e instalar está fora da tarefa. Pelo wrapper, ele exporta inventário e roupas, o que o épico exclui.                     | Pelo autor, pela Workshop.                                                                                                     |
| **ExporterLog** ([`janip81/zomboid-exporter`](https://github.com/janip81/zomboid-exporter), Workshop 3779278410, sem licença)     | **Eventos** (abates com causa, distância, comer e beber, leitura, veículos, ferimentos), não o estado do personagem. Nada de traços nem de habilidades.                                                                   | Sim, só servidor, versão 1.5.0        | Sem `loadstring`, `io`, `os`, `require` nem rede. Escreve só com `writeLog` no `Logs/`. Tudo em `pcall`. Mostra boas práticas, mas **não traz o que precisamos**.                    | Pelo autor. O item é "não listado" e a versão só aparece numa linha do log ao ligar.                                           |

O que isso diz:

- **Nenhum atende ao épico sozinho:** PZ Discord Stats exporta posição, peso e todos os jogadores num
  arquivo só (o contrário de "só o próprio personagem" e de "sem peso"); PZ Pulse é de cliente e
  exporta inventário; ExporterLog exporta eventos.
- O que li no GitHub **não é necessariamente o que está na Workshop**: o autor publica uma cópia
  montada e pode trocá-la quando quiser. Esse é exatamente o receio da mantenedora, e é o motivo de
  não instalar mod de terceiros.
- **Servem como referência de campos e de armadilhas** (seção 6). O PZ Discord Stats é MIT: se
  copiarmos um trecho, o crédito vai no cabeçalho do arquivo.

## 2. Campos do Build 42

Tudo abaixo está **lido no código** (definições de tipos e Lua do jogo), salvo quando marcado.
A tela nativa de personagem do jogo (`ISCharacterScreen`, `ISCharacterInfo`) usa as mesmas chamadas,
o que é o melhor sinal de que são as certas.

### Status

O Build 42 trocou os getters antigos (`getHunger()` etc.) por **`stats:get(CharacterStat.X)`**: a
classe `Stats` do Build 42 não tem mais `getHunger`, `getThirst`, `getFatigue`, `getStress` nem
`getEndurance`. Quem copiar código de tutorial do Build 41 não vai funcionar.

| Campo da tela | Chamada de Lua                                             | Observação                                                                                                                              |
| ------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vida          | `player:getBodyDamage():getOverallBodyHealth()`            | Faixa provável de 0 a 100 (**suposição**). `CharacterStat` não tem "vida": ela vem do `BodyDamage`. `player:getHealth()` também existe. |
| Resistência   | `player:getStats():get(CharacterStat.ENDURANCE)`           | Sentido provável: cheio é o valor alto (**suposição**).                                                                                 |
| Fome          | `player:getStats():get(CharacterStat.HUNGER)`              | Sentido provável: 0 é saciado, alto é com fome (**suposição**).                                                                         |
| Sede          | `player:getStats():get(CharacterStat.THIRST)`              | Idem fome.                                                                                                                              |
| Cansaço       | `player:getStats():get(CharacterStat.FATIGUE)`             | Idem fome.                                                                                                                              |
| Estresse      | `player:getStats():get(CharacterStat.STRESS)`              | Idem fome.                                                                                                                              |
| Faixa         | `CharacterStat.X:getMinimumValue()` e `:getMaximumValue()` | Dá para o mod **normalizar** cada valor para 0 a 1 sem depender de faixa fixa. O PZ Discord Stats faz isso.                             |

`CharacterStat` também tem `PAIN`, `PANIC`, `SICKNESS`, `MORALE`, `BOREDOM`, `WETNESS`,
`TEMPERATURE` e outros: ficam **fora**, porque a tela só mostra os seis acima.

### Zumbis mortos, tempo vivo, profissão

| Campo da tela      | Chamada de Lua                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Zumbis mortos      | `player:getZombieKills()` (a tela do próprio jogo usa esta)                                                                                                              |
| Sobrevivendo há X  | `player:getHoursSurvived()` (horas de jogo; a API divide por 24)                                                                                                         |
| Profissão          | `player:getDescriptor():getCharacterProfession()`; o nome na tela do jogo sai de `CharacterProfessionDefinition.getCharacterProfessionDefinition(profissão):getUIName()` |
| Nome do personagem | `player:getDescriptor():getForename()` e `:getSurname()` (opcional; ver "Decisões em aberto")                                                                            |

A profissão é uma das constantes de `CharacterProfession` (apêndice). Os **nomes de tela** vêm do
idioma do **servidor**, não do da pessoa: por isso o mod exporta **identificadores**, e quem traduz é
o dashboard (ver "Decisão").

### Traços

- Lista: `player:getCharacterTraits():getKnownTraits()` (lista de `CharacterTrait`; é a chamada da
  tela do jogo). A tela nativa só mostra os que têm imagem; se os traços "sem imagem" também
  interessam, é um ponto para a E19-04.
- Identificador de cada um: `trait:getName()` ou `tostring(trait)`; o **formato exato** (por exemplo
  maiúsculas ou com prefixo de módulo) é **suposição**.
- Nome e descrição na língua do servidor: `CharacterTraitDefinition.getCharacterTraitDefinition(trait):getLabel()`.
- O apêndice lista as constantes de `CharacterTrait` que existem nos tipos do Build 42.

### Habilidades: nível, XP e categoria

- Nível: `player:getPerkLevel(perk)`.
- XP acumulado: `player:getXp():getXP(perk)`.
- XP total para atingir um nível: `perk:getTotalXpForLevel(nível)` (para o "falta quanto").
- Categoria: `PerkFactory.getPerk(tipo):getParent()`, que devolve o `Perks` da categoria.
- Como listar **todas**: o próprio jogo percorre `PerkFactory.PerkList` e fica só com as que têm
  `perk:getParent() ~= Perks.None` (é o que a tela de habilidades e o `ISPerkLog` fazem). As
  categorias têm pai `None`.
- **Pontos de cuidado:** o tipo da habilidade é `Perks.X` (não o objeto `Perk`); `getName()` devolve o
  nome na língua do servidor; o mod deve exportar o **identificador** (`tostring(perk:getType())`, como
  o `ISPerkLog` do jogo faz).

**Lista completa do Build 42: 35 habilidades.** As 35 constantes `Perks` que são folhas batem com as
35 da página de referência [PinDrop](https://pindrop.gg/project-zomboid/skills) (terceiro, que as leu
do servidor do jogo de 14/12/2026). As categorias abaixo são as dessa página; **o pai de cada uma
no jogo** (o que `getParent()` devolve) é **suposição** e o mod o exporta justamente para a E19-04
confirmar.

| Categoria (como a tela agrupa) | Identificador em `Perks` → nome em português sugerido                                                                                                                                                                                                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Combate corpo a corpo (7)      | `Axe` → Machado · `Blunt` → Contundente longa · `SmallBlunt` → Contundente curta · `LongBlade` → Lâmina longa · `SmallBlade` → Lâmina curta · `Spear` → Lança · `Maintenance` → Manutenção                                                                                                                               |
| Armas de fogo (2)              | `Aiming` → Mira · `Reloading` → Recarga                                                                                                                                                                                                                                                                                  |
| Fabricação (12)                | `Woodwork` → Carpintaria · `Carving` → Entalhe · `Cooking` → Culinária · `Electricity` → Elétrica · `Glassmaking` → Vidraria · `FlintKnapping` → Lascagem de pedra · `Masonry` → Alvenaria · `Blacksmith` → Ferraria · `Mechanics` → Mecânica · `Pottery` → Cerâmica · `Tailoring` → Costura · `MetalWelding` → Soldagem |
| Sobrevivência (5)              | `Doctor` → Primeiros socorros · `Fishing` → Pesca · `PlantScavenging` → Forrageamento · `Tracking` → Rastreamento · `Trapping` → Armadilhas                                                                                                                                                                              |
| Físico (6)                     | `Fitness` → Condicionamento · `Strength` → Força · `Lightfoot` → Passos leves · `Nimble` → Agilidade · `Sprinting` → Corrida · `Sneak` → Furtividade                                                                                                                                                                     |
| Fazenda (3)                    | `Farming` → Agricultura · `Husbandry` → Criação de animais · `Butchering` → Abate                                                                                                                                                                                                                                        |

Os nomes em português são sugestão a partir dos nomes em inglês da página de referência; **a tela
usa a tradução oficial do jogo em português (BR)** se a mantenedora preferir (ver "Decisões em
aberto"). `Perks` também tem constantes que **não são habilidades**: `None`, `MAX`, as categorias
(`Combat`, `Melee`, `Firearm`, `Crafting`, `Survivalist`, `Agility`, `Passiv`, `PhysicalCategory`,
`FarmingCategory`) e `Melting`, que não aparece entre as 35 (provável resto sem uso, **suposição**).
Mods que criam habilidades novas aparecem na mesma lista: o contrato precisa aceitar um identificador
desconhecido e mostrá-lo numa categoria "Outras".

## 3. Identificador do jogador

- O mod enxerga **`player:getUsername()`**: o nome da **conta** (o login do servidor), não o nome do
  personagem (`getForename`/`getSurname`). Esse nome não muda quando o personagem morre e renasce,
  que é o que queremos para o vínculo conta do dashboard ↔ jogador (E19-05). O `IsoPlayer` tem
  também as variantes `getUsername(booleano)`, que podem devolver o primeiro nome: **usar sempre a
  chamada sem argumento**.
- O log do jogo que o `players-history` lê (`*_user.txt`, linhas `<steamid> "<nome>" fully connected`)
  traz o nome da conta entre aspas. O próprio `ISPerkLog` e o `ISLogSystem` do jogo escrevem
  `getUsername()` nos logs do servidor. Isso é forte indício de que **os dois são o mesmo texto**
  (**lido no código**, mas **a igualdade exata, inclusive maiúsculas e caracteres especiais, é
  suposição** a confirmar com a conta de teste na E19-04).
- Portanto: comparar **sem diferenciar maiúsculas de minúsculas** (o PZ Discord Stats faz o mesmo) e
  nunca usar o identificador da Steam, que o ADR-0017 já proibiu de guardar.

## 4. Onde o mod grava e como a API enxerga

### O que o jogo permite

- `getFileWriter(nome, criarSeNaoExiste, acrescentar)` grava na **pasta de cache do Lua**
  (`<pasta do jogo>/Lua/`). Pelos tipos do Build 42: o caminho é relativo a essa pasta, `..` não é
  permitido e só as extensões `ini`, `cfg`, `txt`, `log` e `json` valem (**lido no código**). Com
  `acrescentar = false` o arquivo é **apagado e reescrito**, e não há renomeação atômica: quem lê no
  meio da escrita pode ver um JSON cortado.
- `writeLog(nome, texto)` acrescenta linhas em `Logs/` (o ExporterLog usa esta).
- `getModFileWriter` **não existe** nos tipos do Build 42 (só `getModFileReader`).
- `Server/`, `Logs/` e `Lua/` ficam **lado a lado** na mesma pasta de usuário do jogo (convenção do
  jogo; **a confirmar com `ls` na VPS**, porque a pasta depende de como o contêiner foi montado).

### O que a API monta hoje

O [`deploy/compose.yaml`](../../deploy/compose.yaml) monta, a partir de `DZ_HOST_ZOMBOID_DIR`, só
`Server` (leitura e escrita, em `/srv/zomboid/Server`) e `Logs` (somente leitura, em
`/srv/zomboid/Logs`), e o `deploy/check-compose.mjs` **falha o CI** se algum serviço montar a pasta
`zomboid` inteira ou se `Logs` não for somente leitura. A pasta `Lua/` do **cache do jogo** não é
montada. (A pasta `lua` das amostras de teste da API é o `SandboxVars.lua` do `Server/`, outra coisa.)

### Opções para o JSON chegar na API

| Opção                                                                               | Avaliação                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `getFileWriter` em uma **subpasta** `Lua/dz-character/`, montada só para leitura | **Escolhida.** A API enxerga só essa subpasta, nada dos outros mods. Um arquivo por jogador permite à API abrir **só o arquivo da própria pessoa**. Depende de o jogo aceitar subpasta no caminho (a confirmar).                  |
| B. `getFileWriter` na raiz de `Lua/`, montando `Lua/` inteira para leitura          | Plano B se a subpasta não funcionar. Expõe à API o que **outros mods** gravam na `Lua/`. Exigiria mudar a regra do `check-compose` e uma decisão da mantenedora.                                                                  |
| C. `writeLog` em `Logs/` (já montado, sem mudar o compose)                          | Descartada. O arquivo só cresce, o nome tem data e muda a cada execução, o estado de cada jogador teria de ser achado no fim de um log com todos misturados (a API leria dados dos outros) e o log entra na retenção dos backups. |
| D. Ler o save do jogo ou o banco do mundo                                           | Descartada: formato binário e interno, muda a cada versão, e o servidor tem o mundo aberto.                                                                                                                                       |
| E. RCON                                                                             | Descartada: o ADR-0017 já decidiu não usar RCON, e pelo que se sabe nenhum comando de RCON devolve habilidades ou status (**suposição**).                                                                                         |
| F. Ler o `PerkLog` do jogo (opção `PerkLogs` do servidor)                           | Descartada como fonte principal: só traz **níveis** de habilidade, sem XP, status, traços nem zumbis, e só em eventos (entrada, subida de nível, morte). Fica como conferência cruzada possível.                                  |

Detalhes da opção A:

- **Um arquivo por conta**, de nome `u-<hex>.json`, em que `<hex>` é o nome da conta em minúsculas
  escrito em hexadecimal (os bytes UTF-8). Assim nenhum caractere do nome vira problema de caminho,
  e a API monta o nome do arquivo **sem concatenar texto vindo de fora**.
- O nome da conta dentro do JSON (`username`) tem de bater com o do vínculo: a API confere os dois.
- A pasta `dz-character/` é criada **à mão, uma vez**, na VPS (UID 1000, o mesmo do jogo e da API),
  antes de montar, no padrão do compose (`create_host_path: false`: se faltar, o `up` falha dizendo
  qual pasta).
- A API abre o arquivo só para leitura, com **teto de tamanho** (sugestão: 64 KiB), valida com o
  esquema Zod do `@dz/shared` e trata um JSON cortado como "lendo de novo", nunca como erro para a
  pessoa.

## 5. Os clientes precisam do mod?

- O jogo avisa o cliente, ao conectar, de quais itens da Workshop o servidor usa (evento
  `OnServerWorkshopItems`, **lido no código**), e o cliente baixa os que faltam. Na prática, quem tem
  o item em `WorkshopItems=` e `Mods=` **passa a ter o mod também no cliente**, sem fazer nada. Isso
  é o "mesmo caminho dos outros mods" que o épico pede. Que o download automático funcione para um
  item **não listado** é **suposição**.
- No Build 42, o jogo carrega a pasta `media/lua/server/` **também no cliente** (afirmação do
  PZ Discord Stats, **dito por mod**; o ExporterLog assume o contrário). Por isso o mod precisa
  **parar sozinho no cliente**: `if isClient() then return end` no começo do arquivo. Sem isso, em
  jogo local ou em cliente multijogador ele tentaria gravar arquivos na máquina de quem joga.
- O mod **não tem código de cliente** (`media/lua/client`), logo não muda nada para quem joga.
- Se um jogador entrar sem o mod, nada quebra para ele: o arquivo só não é atualizado e a aba mostra
  "dados indisponíveis" (a API vê o jogador online, mas o arquivo está velho ou não existe).
  Se o servidor **recusa** quem não tem o mod é **suposição** a testar.

### Como distribuir

| Opção                                                                  | Avaliação                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Item **não listado** na Workshop, enviado pela conta da mantenedora | **Escolhida.** Os clientes recebem pelo mecanismo normal; só ela publica atualização, então nada muda sem ela ver; o painel já avisa quando um mod instalado foi atualizado (`timeupdated`). O ExporterLog usa o mesmo formato (`visibility=unlisted`, estrutura `Contents/mods/<id>/42/`). |
| B. Item **só para amigos**                                             | Descartada: quem não é amigo da conta não consegue baixar.                                                                                                                                                                                                                                  |
| C. Fora da Workshop: copiar a pasta para `Zomboid/mods/` no servidor   | Plano B. Não passa pela Workshop, mas o cliente não teria o mod e a lista de mods poderia não bater; a testar na E19-04.                                                                                                                                                                    |
| D. Item público                                                        | Descartada: não há motivo para divulgar o mod, e um item público atrai pedidos e comentários que a mantenedora teria de acompanhar.                                                                                                                                                         |

## 6. Eventos e custo

### O que os tipos e os mods mostram

- `Events.OnTick`: registrado no servidor pelo PZ Discord Stats (**dito por mod**); **para de
  disparar quando o último jogador sai** (servidor "pausado"). `Events.OnTickEvenPaused` continua.
- `Events.EveryOneMinute` e `Events.EveryTenMinutes`: minutos do **jogo**, não do relógio; com o dia
  longo ficam esparsos. Servem de relógio só com uma conferência de tempo real.
- `Events.LevelPerk` (marcado "(Server)" nos tipos): dispara quando alguém sobe ou desce de nível
  (**lido no código**; o `ISPerkLog` do jogo o registra). `Events.AddXP` é de **cliente**.
- `Events.OnGameStart`: **não dispara em servidor dedicado** (**dito por mod**; o ExporterLog o usa
  como reserva e pode estar errado). O mod deve se registrar **na hora que o arquivo é carregado**.
- Não há evento de servidor **documentado** para "jogador entrou" ou "saiu" (`OnConnected` e
  `OnDisconnect` são de cliente nos tipos; o PZ Discord Stats usa `OnCreatePlayer` e `OnDisconnect` e
  diz que funcionam, **dito por mod**).
- `getOnlinePlayers()` devolve os jogadores conectados, mas **mantém por um tempo o personagem de
  quem acabou de sair**, com valores congelados (**dito por mod**). O PZ Discord Stats confere com
  `MultiplayerManager.getInstance():isClient(id)`.

### Quando o mod grava

| Quando                                               | Por quê                                                                                                                                                                  | Custo estimado                                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| **A cada 60 s de relógio**, para cada jogador online | Mantém a aba viva. Um contador comparado com `getTimestampMs()` a cada `OnTick`: custo desprezível entre gravações.                                                      | Umas 100 chamadas de Lua e uma escrita de poucos KB por jogador por minuto. **Estimativa**, medir na E19-04. |
| **Na primeira vez que o jogador aparece**            | A aba não fica "indisponível" por um minuto depois de entrar.                                                                                                            | Uma escrita extra por entrada.                                                                               |
| **Ao subir de nível** (`LevelPerk`)                  | A barra de habilidade reflete na hora.                                                                                                                                   | Uma escrita extra por nível, raro.                                                                           |
| **Ao sair**                                          | **Não grava.** O último retrato já está no disco com a hora (`generatedAt`), no máximo 60 s antigo. Sem evento de saída confiável, tentar gravar na saída só traz risco. | Nenhum.                                                                                                      |

Nenhuma gravação cresce com o tempo: cada jogador tem **um** arquivo, sempre reescrito. O disco usado
é de alguns KB por conta, e a rede e o banco não entram.

## Decisão

Um **mod próprio**, pequeno, só de leitura, chamado `DZCharacter`, no servidor, que grava **um JSON
por conta** na subpasta `Lua/dz-character/`. A API só lê o arquivo da pessoa que fez a requisição.
Mod de terceiros entra **só como material de leitura** (esta ADR); nenhum é instalado.

### O mod

- **Lugar:** `media/lua/server/` apenas. Primeira linha útil: `if isClient() then return end`.
- **Só lê o jogo e só grava na subpasta.** Chamadas permitidas: `getOnlinePlayers`, os getters da
  seção 2, `getTimestampMs`/`getTimestamp`, `getFileWriter("dz-character/u-<hex>.json", true, false)`
  e `Events.OnTick` / `Events.LevelPerk`. **Proibidos**, e conferidos por uma busca no CI da E19-03
  (mudança fora desta tarefa): `loadstring`, `load`, `dofile`, `loadfile`, `require` de caminho que
  vem de dado, `getFileReader`, `getModFileReader`, `sendServerCommand`, `sendClientCommand`,
  `setAccessLevel`, `reloadLuaFile`, `openUrl`, `activateSteamOverlayToWebPage` e qualquer função que **mude** o personagem (`set*`, `add*`, `remove*`) ou o
  servidor.
- **`pcall` em tudo:** cada leitura de campo, cada jogador e o gravador. Um campo que falha some do
  JSON (o resto continua) e a falha vai ao log **uma vez**, sem o nome do jogador. Cuidado do
  ExporterLog: antes de chamar um método, conferir `obj[metodo] ~= nil`, porque o modo de depuração
  do jogo pode parar **antes** do `pcall` quando a chamada erra.
- **Sem rede:** nos tipos do Build 42 não há função de Lua que faça requisição de rede. As mais próximas são `openUrl` e `activateSteamOverlayToWebPage`, que só abrem uma página no jogo de quem joga (cliente). O mod não chama nenhuma, e as duas entram na lista de proibidos. Que não exista outro caminho de rede por classe Java exposta é **suposição**: a busca de proibidos no CI e a leitura da mantenedora cobrem isso.
- **Sem dado além do necessário:** nada de posição, peso, inventário, roupas, identificador da Steam,
  IP, morte nem chat.
- **Código curto, em um arquivo** (a meta é caber em uma página de leitura, umas 150 a 250 linhas),
  para a mantenedora conseguir ler antes de publicar cada versão. Um arquivo só também evita um
  problema que o ExporterLog relata: `require` entre arquivos do próprio mod **não resolveu** no
  Build 42 (**dito por mod**).
- **Seguro de recarregar:** registrar os eventos uma vez só (se o arquivo for carregado de novo, não
  empilha uma segunda cópia do tratador), como o ExporterLog e o PZ Discord Stats fazem.
- **Versão visível:** uma constante `VERSION` impressa no log ao ligar e gravada no JSON.

### O JSON (esboço; o contrato final sai na E19-02, #418)

Nomes fictícios.

```json
{
  "schemaVersion": 1,
  "modVersion": "0.1.0",
  "generatedAt": 1766170000,
  "intervalSeconds": 60,
  "username": "Jogador1",
  "character": { "name": "Fulana Exemplo", "profession": "CARPENTER", "female": true },
  "survivedHours": 52.4,
  "zombieKills": 187,
  "status": {
    "health": 0.93,
    "endurance": 0.8,
    "hunger": 0.1,
    "thirst": 0.3,
    "fatigue": 0.25,
    "stress": 0
  },
  "traits": ["FAST_LEARNER", "HANDY"],
  "skills": [
    {
      "id": "Woodwork",
      "parent": "Crafting",
      "level": 3,
      "xp": 612.5,
      "xpStart": 525,
      "xpNext": 1275
    },
    {
      "id": "Fitness",
      "parent": "PhysicalCategory",
      "level": 5,
      "xp": 20150,
      "xpStart": 18000,
      "xpNext": 37500
    }
  ]
}
```

- `generatedAt`: segundos desde 1970, do relógio da máquina do jogo (a mesma da API). A tela
  calcula a idade; a API considera **desatualizado** um retrato com mais de 3 intervalos
  (`intervalSeconds`, 180 s com o valor padrão) de um jogador que o log mostra online. O intervalo
  vai dentro do arquivo para a API não ter o número fixo no código (ideia do PZ Pulse).
- `modVersion`: a versão do mod que gravou o arquivo, para a tela de diagnóstico e a conferência
  "o que está rodando é o que está no repositório" (ideia do ExporterLog).
- `xpStart` e `xpNext`: o XP total no começo do nível atual e no do próximo (`null` no nível 10).
  Dá a barra de progresso **dentro** do nível (ideia do PZ Discord Stats).
- `status`: valores normalizados de 0 a 1 pela faixa de cada `CharacterStat`; a direção (fome 0 é
  bom, resistência 1 é bom) fica no contrato, não no mod.
- `skills`: **identificador** e `parent`, nunca o nome de tela. Habilidade nova de mod aparece como
  "Outras".
- `traits`, `profession` e `skills[].id` são **identificadores**; a tradução para português é uma
  tabela no `@dz/shared` (E19-02), com identificador desconhecido mostrado como veio.

### Do lado do dashboard

- A API ganha um **leitor somente leitura** da subpasta (E19-06), com nome de arquivo montado a
  partir do vínculo (E19-05, pela CLI), teto de tamanho, validação com Zod, e **só o JSON da própria
  pessoa** na resposta, também para o Administrador (decisão do épico).
- O compose ganha **uma** montagem: `${DZ_HOST_ZOMBOID_DIR}/Lua/dz-character` em
  `/srv/zomboid/Lua/dz-character`, `read_only: true`, `create_host_path: false`. O
  `deploy/check-compose.mjs` passa a aceitá-la como **a única** parte de `Lua/` montada, sem afrouxar
  a regra contra montar `zomboid` inteira. Isso é trabalho da E19-06, não desta tarefa.
- O erro de qualquer tipo (arquivo ausente, cortado, velho, inválido, fora do esquema) vira
  **"dados indisponíveis"** só nessa aba; nada mais do painel é afetado.

### Segurança, privacidade e saída de emergência

- **Superfície do mod:** só quem publica no item da Workshop troca o código. Esse é o ganho sobre
  mod de terceiros. O mesmo vale para as atualizações: o aviso de atualização dos mods do painel
  mostra quando o item muda.
- **Retenção:** o arquivo guarda **só o último retrato** e é sobrescrito. Não há histórico. Se a
  pessoa for removida do vínculo ou a conta apagada, o arquivo antigo pode ser apagado pelo operador
  na VPS; o dashboard não apaga nada nessa pasta.
- **O que sai da VPS no backup:** se a pasta `Lua/` entrar no backup do mundo, os retratos vão junto.
  É dado de nome de conta mais status de jogo; confirmar se `Lua/` está no escopo do backup na E19-04.
- **Saída de emergência:** tirar `DZCharacter` de `Mods=`, reiniciar o servidor; a aba passa a
  mostrar "dados indisponíveis". O mod não escreve no save, então remover não corrompe nada.

## O que só se confirma na VPS (E19-04, #420)

A E19-04 acontece **só com o "sim" da mantenedora** e usa uma conta de teste. Itens, em ordem de risco:

1. **Os status de um jogador remoto são reais no servidor?** Comparar hoje, na tela do jogo, vida,
   resistência, fome, sede, cansaço e estresse com o que o mod lê no servidor. O PZ Discord Stats
   afirma que sim; é a maior incógnita. **Se falhar**, o plano B é o **cliente** coletar e mandar
   com `sendClientCommand`, e o servidor gravar (é o desenho que o `ISPerkLog` do próprio jogo usa).
   Isso passaria a exigir código de cliente, e a decisão volta à mantenedora.
2. `getFileWriter` aceita `dz-character/u-<hex>.json` (subpasta e extensão `json`)? Senão: `.txt`,
   ou a opção B (montar `Lua/` inteira).
3. Onde fica a pasta `Lua/` no contêiner e no host, dono e permissão; a API (UID 1000) lê o arquivo?
4. Os dois nomes (`getUsername()` e o do `*_user.txt`) são iguais, inclusive com maiúsculas,
   espaço e acento?
5. `Events.OnTick` roda no servidor e para quando fica vazio; `Events.LevelPerk` dispara para
   jogador remoto; o personagem de quem saiu continua em `getOnlinePlayers()` e por quanto tempo.
6. As 35 habilidades aparecem e o `getParent()` de cada uma bate com a tabela da seção 2
   (inclusive o que é `Melting`).
7. Formato do identificador de traço e de profissão; se `getKnownTraits()` traz todos os traços
   (ou só os "visíveis").
8. O item **não listado** é baixado pelo SteamCMD do servidor e pelos clientes; o que acontece com
   quem entra sem o mod; o mod realmente não faz nada no cliente (`isClient()`).
9. Leitura de um arquivo no meio da escrita (JSON cortado): a frequência real e se o tratamento
   "lendo de novo" basta.
10. Custo: tempo de `OnTick` com 1 e com vários jogadores; tamanho real do arquivo (estimativa:
    poucos KB).
11. O que acontece na **morte**: o novo personagem sobrescreve o arquivo, e o contador de zumbis
    reinicia (é por personagem).
12. Versão exata do jogo na VPS contra as definições de tipos usadas aqui.

## Ideias aproveitadas dos mods existentes

O que cada mod faz de bom, e o que fica fora de propósito. "Adotada" já está no desenho acima.

| Ideia                                                                                               | De onde                     | Destino                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parar sozinho no cliente (`isClient()`), porque o B42 carrega `media/lua/server/` também lá         | PZ Discord Stats            | **Adotada.**                                                                                                                                                                                                  |
| Normalizar cada status pela faixa do `CharacterStat` (0 a 1)                                        | PZ Discord Stats            | **Adotada.**                                                                                                                                                                                                  |
| Progresso **dentro do nível** (`xpStart`, `xpNext`), não só o nível                                 | PZ Discord Stats            | **Adotada** (`xpStart` e `xpNext` no JSON).                                                                                                                                                                   |
| Comparar com a lista real de conectados, porque quem saiu fica um tempo em `getOnlinePlayers()`     | PZ Discord Stats            | **Adotada** como conferência na E19-03; o jeito exato (`MultiplayerManager`) é item da E19-04.                                                                                                                |
| Registrar os eventos **na carga do arquivo**, sem depender de `OnGameStart`                         | PZ Discord Stats            | **Adotada.**                                                                                                                                                                                                  |
| Gravar só quando muda, com gravação forçada na entrada                                              | PZ Discord Stats            | **Adaptada.** Gravar só quando muda deixaria a hora do retrato parar de andar. Gravamos a cada intervalo e deixamos o corte "só se mudou" como otimização se a E19-04 medir custo.                            |
| Falha registrada **uma vez** no log, sem repetir a cada tick                                        | PZ Discord Stats            | **Adotada.**                                                                                                                                                                                                  |
| Checar `obj[método] ~= nil` antes de chamar, por causa do modo de depuração do jogo                 | ExporterLog                 | **Adotada.**                                                                                                                                                                                                  |
| Versão do mod impressa no log e disponível para conferência                                         | ExporterLog                 | **Adotada** (`modVersion`).                                                                                                                                                                                   |
| Item **não listado** da Workshop, com um **script que monta a pasta de envio a partir do código**   | ExporterLog                 | **Adotada** na E19-03: o script monta `Contents/mods/DZCharacter/42/` e `workshop.txt` a partir do repositório e imprime um **hash** dos arquivos. O hash da pasta enviada tem de bater com o do repositório. |
| Registro de tratadores à prova de recarga (não empilhar duas cópias)                                | ExporterLog                 | **Adotada.**                                                                                                                                                                                                  |
| Intervalo de gravação dentro do próprio dado (`interval`)                                           | PZ Pulse                    | **Adotada** (`intervalSeconds`).                                                                                                                                                                              |
| Dados numa **subpasta** de `Lua/` (`Lua/PZ_Pulse/`)                                                 | PZ Pulse                    | **Indício a favor** da opção A de gravação (a descrição do mod indica essa pasta, **dito por terceiros**; é mod de cliente e não prova que o servidor aceita). Confirmar na E19-04.                           |
| Intervalo ajustável pelo operador                                                                   | PZ Pulse                    | **Adiada.** Seria uma opção do servidor lida pelo mod; a E19-04 diz se 60 s serve e a constante no código basta por enquanto.                                                                                 |
| Limpeza de retratos antigos (7 dias, no máximo 500)                                                 | PZ Discord Stats            | **Adiada.** Cada conta tem um arquivo só, então o crescimento é limitado pelo número de contas. A limpeza, se um dia precisar, é do operador na VPS, não do mod (o mod não apaga nada).                       |
| Humores (moodles), pernas e braços com ferimento, arma favorita, temperatura, roupas, posição, mapa | PZ Discord Stats e PZ Pulse | **Fora de escopo.** O épico pediu só status, habilidades, traços, profissão e zumbis mortos. Humores e ferimentos são os candidatos mais naturais para uma **segunda versão** do épico.                       |
| Bot de Discord e leitura por SFTP                                                                   | PZ Discord Stats            | **Fora de escopo.** A API já lê a pasta por volume montado.                                                                                                                                                   |
| Eventos de jogo (abates por causa, distância, comer, ferimentos)                                    | ExporterLog                 | **Fora de escopo.** É histórico de eventos; o épico mostra o **estado atual**.                                                                                                                                |

## Opções para a decisão principal

| Opção                                                                                     | Avaliação                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. **Mod próprio**, curto, só leitura, um JSON por conta, item não listado da mantenedora | **Escolhida.** Código que ela pode ler, única a publicar atualização, exatamente os campos da tela.                                                                                                 |
| B. Instalar o **PZ Discord Stats** (ou outro) como está                                   | Descartada. Exporta posição, peso e **todos** os jogadores num arquivo; o autor atualiza sem a gente ver; e a API leria dados dos outros jogadores só para filtrá-los depois. Não exporta traços.   |
| C. **Copiar a lógica** de um mod de terceiros para o nosso                                | Parcialmente: usamos o PZ Discord Stats e o código do jogo como **referência de campos e de armadilhas**, com o crédito do MIT se um trecho for copiado. O mod continua escrito e revisado por nós. |
| D. Ler só o **PerkLog** do servidor                                                       | Descartada como fonte principal (seção 4, opção F).                                                                                                                                                 |
| E. Mod em dois pedaços (cliente coleta, servidor grava)                                   | **Plano B**, só se a confirmação 1 acima falhar. Mais código, e o cliente passa a ser parte do caminho.                                                                                             |

## Consequências

- Nasce uma pasta de código de **Lua** no repositório (sugestão: `mods/dz-character/`, com a estrutura
  `Contents/mods/DZCharacter/42/` que a Workshop pede). A E19-03 decide o lugar e atualiza
  [`docs/folder-structure.md`](../folder-structure.md); esta ADR não cria pasta.
- O mod passa a ser **mais um item da Workshop sob a conta da mantenedora**. Publicar uma versão é
  um passo manual dela, e a versão publicada deve ser **a mesma do repositório** (comparar na
  hora de publicar, já que a Workshop não mostra o código).
- Uma montagem nova, somente leitura, no compose da API, e uma exceção estreita na regra do
  `check-compose` (E19-06).
- A tela precisa de duas tabelas no `@dz/shared`: identificador de habilidade → nome em português e
  categoria; identificador de traço e de profissão → nome em português.
- A aba só mostra o que o mod grava: **sem inventário, sem peso e sem mortes**, como o épico decidiu.
  Adicionar um campo depois é mudar o mod, o esquema e a tela, nessa ordem.
- Se o item da Workshop for removido ou o jogo mudar uma API, a aba mostra "dados indisponíveis" e o
  resto do painel segue normal. Quem joga não percebe.

## Decisões em aberto

Recomendação em cada uma; a mantenedora decide ao aprovar este PR ou na tarefa citada.

| Decisão                                             | Recomendação                                                                                                                                                              | Onde decide   |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Mostrar o **nome do personagem** (nome e sobrenome) | Incluir como campo opcional: é só dela, aparece só para ela e a tela do jogo já o mostra.                                                                                 | E19-02        |
| **Nomes em português** dos traços e das habilidades | Tabela própria curta no `@dz/shared`, escrita por nós (a lista das 35 habilidades já está nesta ADR). Não copiar arquivos de tradução do jogo para o repositório público. | E19-02/E19-07 |
| Intervalo de gravação                               | 60 s; subir ou descer conforme o custo medido.                                                                                                                            | E19-04        |
| Nome do mod e do item na Workshop                   | `DZCharacter` / "District Zero Character".                                                                                                                                | E19-03        |

## Apêndice: constantes que existem nos tipos do Build 42

Servem para montar as tabelas de tradução. **Nomes lidos nos tipos de comunidade**, ainda não
confirmados contra o jogo da VPS.

**Profissões (`CharacterProfession`):** `BURGER_FLIPPER`, `BURGLAR`, `CARPENTER`, `CHEF`,
`CONSTRUCTION_WORKER`, `DOCTOR`, `ELECTRICIAN`, `ENGINEER`, `FARMER`, `FIRE_OFFICER`, `FISHERMAN`,
`FITNESS_INSTRUCTOR`, `LUMBERJACK`, `MECHANICS`, `METALWORKER`, `NURSE`, `PARK_RANGER`,
`POLICE_OFFICER`, `RANCHER`, `REPAIRMAN`, `SECURITY_GUARD`, `SMITHER`, `TAILOR`, `UNEMPLOYED`,
`VETERAN`.

**Traços (`CharacterTrait`):** `ADRENALINE_JUNKIE`, `AGORAPHOBIC`, `ALL_THUMBS`, `ARTISAN`,
`ASTHMATIC`, `ATHLETIC`, `AXEMAN`, `BASEBALL_PLAYER`, `BLACKSMITH`, `BLACKSMITH2`, `BRAVE`, `BRAWLER`,
`BURGLAR`, `CLAUSTROPHOBIC`, `CLUMSY`, `CONSPICUOUS`, `COOK`, `COOK2`, `COWARDLY`, `CRAFTY`, `DEAF`,
`DESENSITIZED`, `DEXTROUS`, `DISORGANIZED`, `EAGLE_EYED`, `EMACIATED`, `FAST_HEALER`, `FAST_LEARNER`,
`FAST_READER`, `FEEBLE`, `FIRST_AID`, `FISHING`, `FIT`, `GARDENER`, `GRACEFUL`, `GYMNAST`, `HANDY`,
`HARD_OF_HEARING`, `HEARTY_APPETITE`, `HEMOPHOBIC`, `HERBALIST`, `HERBALIST_PROF`, `HIGH_THIRST`,
`HIKER`, `HUNTER`, `ILLITERATE`, `INCONSPICUOUS`, `INSOMNIAC`, `INVENTIVE`, `INVENTIVE_PROF`,
`IRON_GUT`, `JOGGER`, `KEEN_HEARING`, `LIGHT_EATER`, `LOW_THIRST`, `MARKSMAN`, `MASON`, `MECHANICS`,
`MECHANICS2`, `NEEDS_LESS_SLEEP`, `NEEDS_MORE_SLEEP`, `NIGHT_OWL`, `NIGHT_VISION`, `NUTRITIONIST`,
`NUTRITIONIST2`, `OBESE`, `ORGANIZED`, `OUTDOORSMAN`, `OUT_OF_SHAPE`, `OVERWEIGHT`, `PACIFIST`,
`PRONE_TO_ILLNESS`, `RESILIENT`, `SCOUT`, `SHORT_SIGHTED`, `SLOW_HEALER`, `SLOW_LEARNER`,
`SLOW_READER`, `SMOKER`, `SPEED_DEMON`, `STOUT`, `STRONG`, `SUNDAY_DRIVER`, `TAILOR`, `TARGET_SHOOTER`,
`THICK_SKINNED`, `THIN_SKINNED`, `TINKERER`, `UNDERWEIGHT`, `UNFIT`, `VERY_UNDERWEIGHT`, `WEAK`,
`WEAK_STOMACH`, `WEIGHT_GAIN`, `WEIGHT_LOSS`, `WHITTLER`, `WILDERNESS_KNOWLEDGE`.

Alguns traços da lista são **concedidos pela profissão** (por exemplo `BLACKSMITH2`, `COOK2`,
`MECHANICS2`, `HERBALIST_PROF`, `INVENTIVE_PROF`) e podem aparecer ao lado do traço comum. Se a tela
deve escondê-los ou juntá-los é decisão da E19-07.
