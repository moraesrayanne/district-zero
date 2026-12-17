# Integração com o backup

Contrato entre o script do backup diário (`backup.sh`, na VPS) e a API do dashboard: o arquivo de
resultado, a trava, a cópia do banco e o que entra no restic. A leitura do arquivo pela API é a
issue #103 (E9-02); este documento é tudo o que ela precisa saber do lado do script.

Decisões de origem: [ADR-0003](../adr/0003-server-supervisor-and-operations.md) (decisão 4, a trava)
e [ADR-0008](../adr/0008-sqlite-access-library.md) (a cópia do banco). O protocolo da trava tem o
próprio documento: [backup-lock.md](backup-lock.md), que não se repete aqui.

> [!NOTE]
> O script em si não está no repositório (tem caminhos e o repositório do restic da VPS). Este texto
> descreve o que ele faz; os valores reais ficam só na VPS. Os marcadores `<pasta-run>` e
> `<pasta-de-dados>` são os mesmos do [runbook de publicação](release.md).

## O que o script faz, em ordem

1. Grava o resultado `running`, com o horário de início.
2. Toma a trava `<pasta-run>/backup.lock/` (protocolo de [backup-lock.md](backup-lock.md)). Se o
   dashboard está com ela, tenta de novo a cada 10 segundos, por até **30 minutos**. Sem a trava no
   limite, não faz o backup e grava `failure` com o motivo `lock_timeout`.
3. Faz uma cópia consistente do banco do dashboard (seção "Cópia do banco").
4. Envia ao restic o mundo, o `Server`, o `db` do jogo, a cópia do banco e a pasta `file-copies/`.
5. Aplica a retenção (`forget --prune`) e, aos domingos, confere uma amostra de 5% dos dados.
6. Grava o resultado final (`success` ou `failure`) e solta a trava. A liberação fica num
   `trap ... EXIT`: acontece mesmo se o script parar no meio.

O script roda como o usuário de manutenção da VPS, que é o **UID 1000**, o mesmo da API. Por isso a
trava, o resultado e a cópia do banco já nascem com o dono certo.

## O arquivo de resultado

`<pasta-run>/backup-result.json`, uma linha de JSON, gravada de forma atômica (arquivo temporário na
mesma pasta e `mv`), com permissão `644`. O horário é sempre **UTC**, no formato ISO 8601
(`date -u +%Y-%m-%dT%H:%M:%SZ`), mesmo que o cron seja no horário de Brasília.

| Campo           | Quando aparece | Conteúdo                                                                                      |
| --------------- | -------------- | --------------------------------------------------------------------------------------------- |
| `version`       | sempre         | `1`. Campos novos podem ser acrescentados sem mudar o número                                  |
| `status`        | sempre         | `running`, `success` ou `failure`                                                             |
| `startedAt`     | sempre         | Início da execução                                                                            |
| `finishedAt`    | não em running | Fim da execução                                                                               |
| `reason`        | só em failure  | `lock_timeout`, `db_copy_failed`, `restic_failed`, `restic_incomplete` ou `unknown`           |
| `exitCode`      | só em failure  | Código de saída do passo que falhou (número)                                                  |
| `snapshotId`    | só em success  | Opcional: id curto do snapshot do restic (hexadecimal), para a lista de backups do épico E14  |
| `lastSuccessAt` | sempre         | Fim do último `success`, carregado das execuções anteriores. `null` se nunca houve um sucesso |

O JSON é montado a partir de valores fixos (datas, códigos da lista acima e números). **Nenhuma
saída do restic entra no arquivo**: ele nunca traz caminhos, nomes nem o endereço do repositório.

### Exemplos

Sucesso:

```json
{
  "version": 1,
  "status": "success",
  "startedAt": "2026-01-02T06:00:01Z",
  "finishedAt": "2026-01-02T06:03:40Z",
  "snapshotId": "ab12cd34",
  "lastSuccessAt": "2026-01-02T06:03:40Z"
}
```

Falha (a trava ficou com o dashboard até o fim da espera):

```json
{
  "version": 1,
  "status": "failure",
  "startedAt": "2026-01-03T06:00:01Z",
  "finishedAt": "2026-01-03T06:30:02Z",
  "reason": "lock_timeout",
  "exitCode": 1,
  "lastSuccessAt": "2026-01-02T06:03:40Z"
}
```

Rodando:

```json
{
  "version": 1,
  "status": "running",
  "startedAt": "2026-01-04T06:00:01Z",
  "lastSuccessAt": "2026-01-02T06:03:40Z"
}
```

### Motivos de falha

| `reason`            | O que aconteceu                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `lock_timeout`      | O dashboard segurou a trava durante todos os 30 minutos de espera. Nada foi enviado                     |
| `db_copy_failed`    | A cópia do banco ou o `integrity_check` dela falhou. Nada foi enviado                                   |
| `restic_failed`     | O `restic backup` terminou com erro (por exemplo, o repositório não abriu)                              |
| `restic_incomplete` | O `restic backup` terminou com o código 3: o snapshot existe, mas alguns arquivos não puderam ser lidos |
| `unknown`           | O script parou por outro motivo (o `trap` grava este resultado antes de sair)                           |

Um backup de mundo com arquivos faltando não é confiável para restaurar, por isso o código 3 conta
como falha.

### Execução interrompida

Se a VPS reiniciar ou o processo for morto no meio, o arquivo fica em `running` para sempre, porque
ninguém grava o resultado final (o `trap` não roda num `kill -9` nem numa queda de energia). A
leitura do arquivo (#103) deve tratar um `running` antigo, sem a trava do backup em `<pasta-run>`,
como execução interrompida. O tempo limite da trava do backup (4 horas, em
[backup-lock.md](backup-lock.md)) é uma referência razoável.

### O que não muda o resultado

- Uma falha de **escrita do próprio arquivo** de resultado não impede o backup: o script registra um
  aviso no `backup.log` e segue.
- Uma falha do `forget --prune` (por exemplo, uma trava velha no repositório do restic) vira um aviso
  no `backup.log`. O snapshot foi salvo, então o resultado continua `success`.
- O `restic check` dominical é só informativo e não altera o resultado.

## Histórico das execuções

O `backup-result.json` guarda só a **última** execução. A lista de backups do dashboard (épico E14)
precisa de várias; por isso o script também mantém `<pasta-run>/backup-history.jsonl`. A API só lê
este arquivo (e o de resultado), nunca o repositório do restic: ler o restic exigiria a senha dele e o
repositório montados no contêiner da API.

- **Quem usa o quê:** o `backup-result.json` continua sendo a fonte do estado "em andamento" e do
  alerta de falha. O histórico só serve à lista. Para uma mesma execução terminada, os campos em
  comum (`status`, `startedAt`, `finishedAt`, `reason`, `exitCode`, `snapshotId`) são **iguais** nos
  dois, para a lista e o alerta nunca discordarem.
- **Formato:** JSONL, uma linha JSON por execução **terminada** (`success` ou `failure`; o `running`
  não entra), em UTC como no arquivo de resultado.
- **Permissão:** `644`, dono UID 1000, na mesma pasta do resultado.

| Campo        | Quando aparece | Conteúdo                                                                            |
| ------------ | -------------- | ----------------------------------------------------------------------------------- |
| `version`    | sempre         | `1`. Campos novos podem ser acrescentados sem mudar o número                        |
| `status`     | sempre         | `success` ou `failure`                                                              |
| `startedAt`  | sempre         | Início da execução                                                                  |
| `finishedAt` | sempre         | Fim da execução                                                                     |
| `reason`     | só em failure  | Os mesmos códigos do arquivo de resultado                                           |
| `exitCode`   | só em failure  | Código de saída do passo que falhou (número)                                        |
| `snapshotId` | só em success  | Opcional: id curto do snapshot do restic (hexadecimal)                              |
| `sizeBytes`  | só em success  | Opcional: inteiro, o `total_bytes_processed` do resumo do `restic backup`           |
| `origin`     | opcional       | `scheduled` (padrão, se ausente) ou `manual` (usado pelo "Criar backup agora", E15) |
| `removed`    | opcional       | `true` quando a retenção (`forget --prune`) já apagou o snapshot                    |

O `sizeBytes` é o tamanho do que o backup **cobriu** (o mundo, o `Server`, o banco e as cópias), que
é o número que a pessoa entende. O espaço novo ocupado no repositório, depois da deduplicação, é
pequeno e não é registrado.

### Como o script escreve

- **Acrescentar:** uma linha por execução terminada, com um único `>>` e abaixo de 1 KB, para a linha
  ser gravada inteira. Como o resultado, o JSON é montado só com valores fixos (datas, códigos,
  números e ids hexadecimais): **nenhuma saída do restic entra**.
- **Marcar `removed`:** depois do `forget --prune`, o script compara os ids que o repositório ainda
  tem com os do histórico e reescreve o arquivo marcando `removed: true` nas linhas cujo snapshot
  sumiu.
- **Cortar:** na mesma reescrita, descarta as linhas com mais de **90 dias**. A tela mostra os
  últimos 30 dias; o recorte é da API.
- **Reescrever** é sempre de forma atômica: arquivo temporário na mesma pasta e `mv`.
- Uma falha ao gravar o histórico não muda o resultado do backup: vira um aviso no `backup.log`, como
  a falha de escrita do arquivo de resultado.

### As funções prontas e como aplicá-las na VPS

O que o script precisa para escrever o histórico está pronto e testado em
[`deploy/backup/history.sh`](../../deploy/backup/history.sh) (funções de `bash`, sem `jq`). Todo valor
que entra numa linha é conferido ali (datas, código do motivo, número, id hexadecimal), então nada
que o restic imprime chega ao arquivo. O teste (`node --test deploy/backup/history.test.mjs`, no CI)
reconstrói byte a byte as amostras de `apps/api/test/fixtures/backup/history/`.

| Função                                                                        | Para quê                                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `dz_history_append ARQ success INÍCIO FIM SNAPSHOT TAMANHO [origem]`          | Acrescenta a linha de sucesso (`-` no que não se sabe)            |
| `dz_history_append ARQ failure INÍCIO FIM MOTIVO CÓDIGO [origem]`             | Acrescenta a linha de falha (motivo fora da lista vira `unknown`) |
| `dz_history_size_from_summary` e `dz_history_snapshot_from_summary` (entrada) | Tiram o tamanho e o id curto do resumo do `restic backup --json`  |
| `dz_history_mark_removed ARQ` (ids na entrada)                                | Marca `removed` nos snapshots que não estão mais na lista         |
| `dz_history_trim ARQ CORTE` e `dz_history_cutoff DIAS`                        | Descarta o que começou antes do corte (90 dias)                   |

Uso no `backup.sh`, em linhas gerais (os valores reais ficam só na VPS):

```bash
source "<pasta-do-script>/history.sh"
HISTORY="<pasta-run>/backup-history.jsonl"

# No fim de uma execução bem-sucedida (SUMMARY é a saída de `restic backup --json`, guardada em arquivo):
dz_history_append "$HISTORY" success "$STARTED" "$FINISHED" \
  "$(dz_history_snapshot_from_summary < "$SUMMARY")" "$(dz_history_size_from_summary < "$SUMMARY")" \
  || echo "aviso: não gravou o histórico" >>"$LOG"

# No fim de uma falha (e no `trap`): o mesmo motivo e código que vão para o arquivo de resultado.
dz_history_append "$HISTORY" failure "$STARTED" "$FINISHED" "$REASON" "$EXIT_CODE" \
  || echo "aviso: não gravou o histórico" >>"$LOG"

# Depois do `forget --prune`, só se a listagem funcionou:
restic snapshots --json | grep -o '"short_id":"[0-9a-f]*"' | cut -d'"' -f4 \
  | dz_history_mark_removed "$HISTORY" || echo "aviso: não marcou os removidos" >>"$LOG"
dz_history_trim "$HISTORY" "$(dz_history_cutoff 90)" || echo "aviso: não cortou o histórico" >>"$LOG"
```

Uma lista vazia de ids (a listagem do restic falhou) **não** marca nada como removido: a função
recusa. Uma falha de qualquer chamada vira só um aviso no `backup.log`; o resultado do backup não
muda.

**Aplicar na VPS** é a parte `[VPS]` da tarefa #316 e só acontece com o "sim" explícito da
mantenedora, numa sessão local:

1. Copiar o `backup.sh` atual para `backup.sh.bak-<data>` (para voltar atrás) e o `history.sh` para a
   pasta do script.
2. Acrescentar ao script as chamadas acima; conferir a sintaxe com `bash -n backup.sh`.
3. Rodar uma vez, com o servidor desligado ou o grupo avisado (cria um snapshot de verdade).
4. Conferir: a linha nova no `backup-history.jsonl`, o `backup-result.json` igual ao de antes da
   mudança e o alerta do Painel sem alteração. O backup das 03:00 seguinte deve rodar normalmente.
5. Para desfazer: restaurar o `backup.sh.bak-<data>` e apagar o `history.sh` e o histórico (a API
   tolera a falta do arquivo).

### Situação na VPS

A API já lê o histórico (épico E14) e funciona sem ele. Aplicar o `history.sh` ao `backup.sh` da VPS
é da mantenedora (tarefa #316). Quando ela aplicar, registre aqui a data:

| Etapa                                                 | Data        |
| ----------------------------------------------------- | ----------- |
| `backup.sh` passou a gravar o histórico               | a preencher |
| Primeira linha do histórico conferida na tela Backups | a preencher |

Enquanto a data estiver em branco, a tela Backups mostra só o último resultado e o aviso "O histórico
completo começa depois da próxima execução do backup".

### Como a API lê

- Arquivo ausente: o script ainda não grava o histórico. A API mostra pelo menos o último resultado.
- Última linha cortada (o script parou no meio de uma escrita): é descartada.
- Linha que não é JSON, com campo faltando ou com `version` diferente de `1`: é ignorada com um
  aviso (só a contagem, nunca o conteúdo), e as outras continuam sendo lidas.
- Campo que a versão 1 não conhece é aceito; um `reason` desconhecido vira `unknown`.
- Duas linhas com o mesmo `startedAt` (uma reescrita): vale a última.
- Arquivo acima do limite de tamanho: ilegível, com aviso.

Exemplos sintéticos, um por regra acima, em `apps/api/test/fixtures/backup/history/`.

## O pedido de backup manual ("Criar backup agora")

A API não executa nada: o botão da tela Backups só grava um arquivo, e quem roda o backup é a VPS
([ADR-0016](../adr/0016-manual-backup-request.md)). Esta seção é o que a VPS precisa fazer; instalar
muda o servidor e só acontece com o "sim" da mantenedora (tarefa E15-02).

**O arquivo**

- `<pasta-run>/backup-request`, ao lado de `backup.lock/` e do `backup-result.json`.
- Conteúdo fixo (`request=1`), criado só se ainda não existe; **ninguém lê o conteúdo**: o arquivo
  existir é o pedido. Quem pediu e quando ficam na Atividade da API, nunca no arquivo.
- Dono UID 1000 (o mesmo da API e do usuário de manutenção), modo `640`. Só o envoltório o apaga.

**O envoltório** (`deploy/backup/request-wrapper.sh`, teste: `node --test deploy/backup/request-wrapper.test.mjs`)

Uma unidade `.path` do systemd (`PathExists=<pasta-run>/backup-request`) inicia um serviço `oneshot`
que roda o envoltório. As duas variáveis vêm da unidade, nunca do pedido: `DZ_RUN_DIR` (a pasta
`run/`) e `DZ_BACKUP_CMD` (o `backup.sh`, que roda sempre com `--manual`; o argumento só troca a
`origin` do histórico para `manual`).

| Situação do pedido                  | O que o envoltório faz                                                    |
| ----------------------------------- | ------------------------------------------------------------------------- |
| Não há arquivo                      | Sai sem fazer nada.                                                       |
| Arquivo comum e recente             | Apaga o pedido **antes** e roda `backup.sh --manual`.                     |
| Mais velho que 10 minutos           | Apaga sem rodar (a VPS estava fora quando foi pedido).                    |
| Outro pedido há menos de 5 minutos  | Apaga sem rodar (segunda defesa; a API já exige 1 hora entre pedidos).    |
| Pasta, link ou qualquer outra coisa | Move para `backup-request.rejected` sem seguir e não toca fora de `run/`. |

A trava do backup e o `backup-result.json` continuam sendo a coordenação: o backup manual usa a mesma
trava do das 03:00, e a API recusa o pedido com o servidor ligado.

**Como a tela mostra**

- Pedido feito e ainda sem a trava: "Aguardando o início do backup". Passados 10 minutos sem o
  backup começar, a Atividade registra "pediu um backup que o servidor não chegou a iniciar".
- Sem as unidades instaladas, o botão continua gravando o pedido e ninguém o consome: é o que
  aparece como "aguardando".

**Como desfazer:** `systemctl disable --now` da unidade `.path`, e apagar as duas unidades e o
envoltório. O `backup.sh`, a trava e o cron das 03:00 não mudam.

### Situação na VPS

| Etapa                                                      | Data        |
| ---------------------------------------------------------- | ----------- |
| `backup.sh` aceita `--manual` (E15-02)                     | a preencher |
| Unidades e envoltório instalados (E15-02)                  | a preencher |
| Primeiro "Criar backup agora" conferido na janela (E15-07) | a preencher |

## Cópia do banco do dashboard

Copiar o arquivo do SQLite com a API gravando pode gerar uma cópia corrompida. Por isso o script usa
o mesmo método da cópia antes de cada publicação ([release.md](release.md), seção 4):

```bash
sqlite3 <pasta-de-dados>/dashboard.db ".backup '<pasta-de-dados>/backup-copy/dashboard.db.tmp'"
sqlite3 <pasta-de-dados>/backup-copy/dashboard.db.tmp 'PRAGMA integrity_check;'   # deve imprimir ok
```

- Roda como UID 1000: um processo com outro dono criaria os arquivos `-wal` e `-shm` com ele como
  dono, e a API deixaria de abrir o banco.
- A cópia tem **nome fixo** (`dashboard.db`, dentro de `<pasta-de-dados>/backup-copy/`) e permissão
  `600`: ela traz os hashes de senha e os segredos de 2FA cifrados. Só ela e a pasta `file-copies/`
  vão ao restic; o `dashboard.db` vivo e os `-wal` e `-shm` ficam de fora.
- Se o `dashboard.db` ainda não existe (dashboard não publicado), o passo é pulado e anotado no
  `backup.log`: não é falha.
- A chave do 2FA (`DZ_TOTP_KEY`) e o `.env` **não** entram no backup. O banco vai, e a chave que
  protege os segredos dele fica só na VPS e na cópia da mantenedora.

## Para onde o backup vai

O script grava num repositório do restic, e o destino vem da variável `DZ_BACKUP_REPO`. Sem a
variável, o destino é o Google Drive, pelo rclone. Com ela apontando para uma pasta da VPS, o
destino é local. O resto do script (trava, resultado, histórico, retenção) não muda com o destino,
e a API do dashboard não sabe qual está em uso: ela só lê o resultado.

| Destino                         | Quando usar                                                                                          | O que ele protege                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Google Drive (padrão)           | Uso normal: a cópia fica fora da VPS.                                                                | Perda do disco, da VPS ou erro grave no servidor. Sujeito a limites de cota e de espaço da conta.    |
| Pasta local da VPS (provisório) | Quando o Drive não pode ser usado (sem espaço, conta indisponível) e o backup não deve ficar parado. | Erro de operação, mod ruim, arquivo apagado ou corrompido. **Não** protege da perda do disco da VPS. |

> [!WARNING]
> A pasta local fica no mesmo disco do jogo. Enquanto ela for o destino, não há cópia fora da VPS:
> trate-o como provisório e volte ao Drive assim que possível.

Para trocar de destino, a variável é definida no cron do backup (valores reais só na VPS, fora do
Git). Ao voltar ao Drive: tire a variável do cron e copie o que já existe no repositório local para
o do Drive com `restic copy`, para não perder o histórico. O repositório local pode ser apagado
depois de conferir que a cópia chegou. Cada destino tem a própria senha de repositório: guarde a
do local junto da do Drive, na cópia da mantenedora.

A retenção, a conferência semanal por amostra e o resultado funcionam igual nos dois. Uma falha de
envio ao Drive por falta de espaço aparece como `restic_failed`: não é defeito do dashboard.

## Restaurar o backup

Testada em 2026-12-17 com o destino local, e vale igual para o Drive trocando o repositório. A
restauração é sempre feita numa **pasta temporária**, nunca por cima dos arquivos do jogo, e a
pasta é apagada no fim. Faça fora da janela do backup (03:00) e só com o "sim" da mantenedora.

1. Confira o espaço livre (`df -h`) e o tamanho da restauração
   (`restic stats latest --mode restore-size`).
2. Veja os snapshots (`restic snapshots`) e escolha o último.
3. Crie `<pasta-temporária>` com permissão `700` e restaure:
   `restic restore latest --target <pasta-temporária> --verify`.
4. Confira: o mundo, o `Server` e o `db` existem; a quantidade e o tamanho dos arquivos batem com
   o snapshot (`restic ls`); a cópia do banco do dashboard abre e passa no
   `PRAGMA integrity_check`.
5. Apague `<pasta-temporária>`. Se o restic avisar de trava (backup rodando), pare e tente em
   outro horário.

O repositório é indicado por `<repositório-restic>` (com `-r` ou `RESTIC_REPOSITORY`) e a senha vem
do arquivo ou da variável que o script já usa; nenhum valor real vai para o Git.

### O que foi validado

Com o repositório local, em 2026-12-17:

- o backup terminou com `success` e o resultado e o histórico foram escritos como de costume;
- `restic check --read-data` leu todos os dados do repositório, sem erro;
- a restauração do último snapshot numa pasta temporária foi comparada com os arquivos reais do
  jogo (mundo, `Server` e `db`), sem nenhuma diferença;
- a pasta temporária foi apagada.

Ainda não foi testada a restauração a partir do Drive: repetir este roteiro quando o destino
voltar a ser o Drive.

## O que a VPS mostra, para calibrar o alerta

Medido no `backup.log` real (primeiros dias de operação):

- O backup leva de **2 a 6 minutos**. O tempo limite de 4 horas da trava é folgado.
- O Google Drive responde algumas vezes com `403 Quota exceeded ... requests per minute`. O rclone
  tenta de novo e o restic termina bem: um backup **com avisos no log** é comum e **não** é falha.
  O alerta deve se basear no resultado (`failure`), não na presença de avisos.
- Uma noite falhou antes de começar (`Fatal: unable to open repository ... context deadline
exceeded`): é o caso de `restic_failed`.
- Quando o `forget --prune` falhou por uma trava velha do restic, o script antigo parava sem
  registrar o fim. O novo registra o aviso e termina com sucesso.

## Teste da espera pela trava

A espera padrão de 30 minutos pode ser encurtada só para teste, com a variável de ambiente
`DZ_BACKUP_LOCK_WAIT` (em segundos). Para testar `lock_timeout`, crie a trava como se fosse do
dashboard (`owner=dashboard`), rode o script com `DZ_BACKUP_LOCK_WAIT=15`, confira o resultado e
apague a trava de teste. O script **não** apaga a trava de outro dono.
