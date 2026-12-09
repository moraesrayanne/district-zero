# Trava do backup

Protocolo da trava compartilhada entre o dashboard (a API) e o script do backup diário
(`backup.sh`, na VPS). Enquanto o backup roda, o dashboard não liga, não desliga, não reinicia nem
grava arquivos (PAI-06). Enquanto o dashboard está no meio de uma operação, o backup espera.

Decisão de origem: [ADR-0003](../adr/0003-server-supervisor-and-operations.md), decisão 4, opção D
(por que `mkdir` e não `flock`). O lado da API está em `apps/api/src/modules/backup/`. O lado do
script é a issue #102 (E9-01), feita numa ação combinada na VPS.

> [!NOTE]
> Este documento é a referência dos dois lados. Se o protocolo mudar, mude aqui primeiro e depois
> no código e no script. O [runbook de publicação](release.md) (#114, E11-03) o referencia.

## Onde fica

`${DZ_RUN_DIR}/backup.lock/`, um **diretório** dentro da pasta compartilhada `run/`. Quem cria o
diretório com sucesso é o dono da trava.

## Tomar a trava

1. Rode `mkdir "$RUN_DIR/backup.lock"` (sem `-p`). O `mkdir` é atômico: se o diretório já existe,
   ele falha, e a trava é de outro. Nesse caso, **não escreva nada** e espere (veja "O que o script
   faz").
2. Se funcionou, escreva o arquivo `owner` dentro do diretório (formato abaixo).

O dashboard escreve num arquivo temporário (`owner.tmp-<aleatório>`) e renomeia para `owner`, para
o script nunca ler um arquivo pela metade. O script pode fazer o mesmo.

## O arquivo `owner`

Texto simples, uma chave por linha no formato `chave=valor`, sem espaços ao redor do `=`.

Escrito pelo script:

```
owner=backup
acquired_at=1767268800
```

Escrito pela API:

```
owner=dashboard
token=<16 bytes aleatórios em hexadecimal, 32 caracteres>
purpose=start
acquired_at=1767268800
heartbeat_at=1767268860
```

| Chave          | Quem escreve | Significado                                                                            |
| -------------- | ------------ | -------------------------------------------------------------------------------------- |
| `owner`        | os dois      | `backup` ou `dashboard`                                                                |
| `acquired_at`  | os dois      | quando a trava foi tomada, em segundos desde 1970, UTC (`date +%s` no bash)            |
| `token`        | só a API     | identifica a trava para soltá-la; o script não precisa                                 |
| `purpose`      | só a API     | `start`, `stop`, `restart`, `recover` ou `write`; o script não precisa                 |
| `heartbeat_at` | só a API     | último sinal de vida, em segundos desde 1970, UTC; a API o atualiza a cada 60 segundos |

O arquivo não tem hostname, usuário nem caminhos. Horários são sempre em UTC, em segundos desde
1970, para não depender do fuso da VPS. O relógio da VPS e o do contêiner são o mesmo (mesmo kernel),
então comparar horários dos dois lados é seguro.

## Soltar a trava

- **Script:** apague `owner` e depois o diretório (`rm -f "$RUN_DIR/backup.lock/owner"` e
  `rmdir "$RUN_DIR/backup.lock"`), sempre no fim, mesmo quando o backup falha (use `trap ... EXIT`).
  Só apague a trava se o `owner` dela for `backup`.
- **API:** só apaga se o `token` do arquivo for o mesmo que ela recebeu ao tomar a trava. Nunca
  apaga a trava do script.

## Trava abandonada

Se quem tomou a trava caiu, ela fica para trás. Ninguém espera para sempre: passado um tempo limite,
a trava é considerada abandonada.

| Dono        | Considerada abandonada quando            |
| ----------- | ---------------------------------------- |
| `dashboard` | `heartbeat_at` tem mais de **5 minutos** |
| `backup`    | `acquired_at` tem mais de **4 horas**    |

O script **não** atualiza `heartbeat_at`: exigiria um processo em segundo plano no `backup.sh`. O
tempo limite mais longo cobre a duração do backup. O número de 4 horas ficou: a #102 (E9-01)
mediu o `backup.log` real e o backup leva de 2 a 6 minutos. Deve ser longo o bastante para nunca roubar a trava
de um backup lento e curto o bastante para não deixar o dashboard travado o dia todo.

Um diretório sem `owner` legível (o script caiu entre o `mkdir` e a escrita) conta como **do
backup**, com o horário de modificação do diretório no lugar de `acquired_at`.

### Como a API recupera uma trava abandonada

1. Renomeia `backup.lock/` para `backup.lock.stale-<horário>-<aleatório>/` (`rename`, atômico: se dois
   tentarem, só um consegue).
2. Faz um novo `mkdir` e segue o fluxo normal de tomar a trava.
3. Apaga a sobra `backup.lock.stale-*` e registra o fato no log e na Atividade
   (`backup.lock_recovered`, autor "Sistema").

A API nunca apaga nada em `run/` além de `backup.lock/` (com o token certo) e das sobras
`backup.lock.stale-*` criadas por ela.

### Permissão

O script roda como o usuário de manutenção da VPS, que é o **UID 1000**, o mesmo usuário do contêiner
da API e dono da pasta `run/`. Por isso a trava que ele cria já tem o dono certo, e a API consegue
renomeá-la na recuperação de uma trava abandonada.

Se um dia o script passar a rodar como outro usuário, a trava precisa ser criada com o dono da pasta
`run/` (UID 1000) ou com permissão de grupo. Do contrário, se a recuperação falhar por permissão, a
API **mantém o bloqueio** e registra o motivo no log, sem insistir: o dashboard fica recusando
operações com `BACKUP_RUNNING`.

## O que o script faz

1. Tenta tomar a trava (`mkdir`).
2. Se falhar, a trava é do dashboard (uma operação em andamento) ou de outra execução do backup:
   espere uns segundos e tente de novo, por até alguns minutos. Se não conseguir, desista e registre
   no `backup.log`; a próxima noite tenta de novo.
3. Se conseguir, escreva o `owner` (`owner=backup` e `acquired_at`) e faça o backup.
4. Ao terminar, com sucesso ou não, solte a trava.

## O que a API faz

- `status()` lê a trava a cada consulta do supervisor e preenche `ServerState.backup`:
  `{ held: false }` ou `{ held: true, owner, since, stale }`.
- `acquire(purpose)` recusa se a autoverificação bloqueou as gravações (`WRITES_BLOCKED`): sem `run/`
  gravável não há como coordenar com o backup. Com o backup rodando, responde `BACKUP_RUNNING` (409)
  com `since` em `details`, e nada é gravado. Com a trava de outra operação do dashboard ainda
  viva, responde `CONFLICT` (409).
- Enquanto segura a trava, atualiza `heartbeat_at` a cada 60 segundos (ligar pode durar até 30
  minutos, com download).
- `release(token)` solta a trava.

## O que fazer à mão

> [!WARNING]
> Só apague a trava à mão se tiver certeza de que o backup **não** está rodando
> (`ps aux | grep backup.sh`, e o fim do `backup.log`). Apagar uma trava viva deixa o dashboard
> gravar arquivos no meio de um backup.

- **O Painel diz que o backup está rodando há horas e não está:** confira o `backup.log` e o
  processo. Sem backup em andamento, apague a trava: `rm -rf <pasta run>/backup.lock`. Se ela passou
  do tempo limite, a API a recupera sozinha na próxima operação.
- **Sobras `backup.lock.stale-*` em `run/`:** são restos de uma recuperação que não conseguiu
  apagar a pasta (em geral por permissão). Podem ser apagadas.
- **A API caiu no meio de uma operação:** a trava fica, e depois de 5 minutos sem `heartbeat_at` é
  considerada abandonada. Ao reiniciar, quem decide é o executor (#67, E5-06): ele compara o `token`
  com o da operação salva e, sem operação correspondente, solta a trava.
