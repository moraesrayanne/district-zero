# Runbook: publicação, volta atrás e janela de validação

Guia para preparar a VPS, publicar uma versão do dashboard, voltar atrás quando algo dá errado e
conduzir a janela de validação. Quem segue este texto não precisa de outra fonte.

Decisões de origem: [ADR-0010](../adr/0010-environments-and-simulation.md) (janela de validação),
[ADR-0012](../adr/0012-branches-and-releases.md) (tags, candidato a release, volta atrás) e
[ADR-0006](../adr/0006-minimal-docker-controller.md) (controller). A trava do backup tem o próprio
documento: [backup-lock.md](backup-lock.md), e o contrato com o `backup.sh` está em
[backup-integration.md](backup-integration.md). A restauração do backup (issue #20, F0-17) fica num
documento à parte.

> [!WARNING]
> Todo comando que muda a VPS só roda com o "sim" explícito da mantenedora, numa sessão local com
> SSH. Uma sessão na nuvem não tem acesso à VPS.

## Sumário

1. [Visão geral](#1-visão-geral)
2. [Preparar a VPS (uma vez)](#2-preparar-a-vps-uma-vez)
3. [Antes de publicar](#3-antes-de-publicar)
4. [Cópia do banco do dashboard](#4-cópia-do-banco-do-dashboard)
5. [Publicar uma versão ou um candidato](#5-publicar-uma-versão-ou-um-candidato)
6. [Janela de validação](#6-janela-de-validação)
7. [Voltar atrás](#7-voltar-atrás)
8. [Contas](#8-contas)
9. [Consultar logs e estado](#9-consultar-logs-e-estado)
10. [Problemas comuns](#10-problemas-comuns)
11. [Limpeza](#11-limpeza)
12. [Ensaio na máquina local](#12-ensaio-na-máquina-local)
13. [Conferência manual no navegador](#13-conferência-manual-no-navegador)

## Convenções deste documento

- Marcadores entre `<` e `>` são trocados por você: `<dominio>`, `<usuario>`, `<tag>`,
  `<tag-anterior>`, `<data>`, `<pasta-do-dashboard>`, `<pasta-de-dados>`, `<pasta-run>`,
  `<pasta-zomboid>`, `<pasta-do-jogo>`. Nenhum valor real aparece no repositório, que é público.
- Os comandos rodam no **usuário de manutenção** da VPS. Os que precisam de `sudo` trazem `sudo`
  escrito.
- Os comandos do Docker rodam a partir de `<pasta-do-dashboard>`, com `-f deploy/compose.yaml`.
- Cada passo diz o que faz e como desfazer.
- Toda publicação é de uma **tag**, nunca de uma branch (ADR-0012).

> [!WARNING]
> Nunca rode `docker compose config` sem `--quiet` na VPS: ele imprime os valores do `.env`,
> inclusive os segredos. Nunca cole o conteúdo do `.env` em chat, issue, PR ou log.

## 1. Visão geral

### O que roda onde

Três contêineres, do projeto `dz-dashboard` (`deploy/compose.yaml`):

| Serviço      | Imagem                          | O que faz                                                                        | Rede                 |
| ------------ | ------------------------------- | -------------------------------------------------------------------------------- | -------------------- |
| `caddy`      | `dz-dashboard/web:<tag>`        | Serve o site, emite o certificado e redireciona HTTP para HTTPS. Portas 80 e 443 | `edge` e `web-proxy` |
| `api`        | `dz-dashboard/api:<tag>`        | A API, o banco SQLite e a CLI de contas. Roda como UID 1000                      | `edge` e `control`   |
| `controller` | `dz-dashboard/controller:<tag>` | Fala com o Docker. Único com o socket do Docker; só age no contêiner do jogo     | `control` (interna)  |

- Só o `caddy` publica portas (80 e 443, TCP). A rede `control` é interna: sem rota para fora.
- O jogo roda no contêiner `district-zero`, num compose próprio, **fora** deste projeto. Nenhum
  comando `docker compose -f deploy/compose.yaml ...` alcança o contêiner do jogo, e o dashboard
  fora do ar não afeta o jogo.
- O Caddy lê o domínio de `DZ_DOMAIN`. Os certificados ficam no volume `caddy-data`, que sobrevive às
  publicações.

### Onde ficam as coisas na VPS

Os caminhos reais são de cada instalação e **não** vão para o repositório. Aqui, só os marcadores:

| Marcador               | O que é                                                                   | Variável do `.env`    |
| ---------------------- | ------------------------------------------------------------------------- | --------------------- |
| `<pasta-do-dashboard>` | O clone deste repositório. O `.env` fica em `deploy/.env`                 | n/a                   |
| `<pasta-zomboid>`      | Pasta do jogo com `Server/` e `Logs/` (a API monta só essas duas)         | `DZ_HOST_ZOMBOID_DIR` |
| `<pasta-do-jogo>`      | Pasta do jogo com `steamapps/` (montada inteira, só leitura)              | `DZ_HOST_GAME_DIR`    |
| `<pasta-run>`          | `run/`: a trava e o resultado do backup, compartilhados com o `backup.sh` | `DZ_HOST_RUN_DIR`     |
| `<pasta-de-dados>`     | Banco do dashboard (`dashboard.db`, `-wal`, `-shm`) e a pasta `backups/`  | `DZ_HOST_DATA_DIR`    |

- A pasta `zomboid/` inteira (saves e contas do jogo) nunca é montada.
- Logs dos contêineres: o Docker guarda no máximo 3 arquivos de 10 MB por contêiner.
- Segredos: só em `<pasta-do-dashboard>/deploy/.env` (permissão `600`) e numa cópia da
  mantenedora fora da VPS.

## 2. Preparar a VPS (uma vez)

Feito antes da primeira publicação (issue #115). Cada passo é combinado antes.

### 2.1 Domínio e portas

1. **DNS**: crie um registro `A` do `<dominio>` para o IP da VPS (na conta de DNS da mantenedora).
   Confira, de qualquer máquina:

   ```bash
   dig +short <dominio>
   ```

   Só siga quando a resposta for o IP da VPS. A propagação leva de minutos a horas.
   _Desfazer_: apague o registro.

2. **Conferir o que usa as portas** (na VPS):

   ```bash
   sudo ss -ltnp | grep -E ':(80|443)\s'
   ```

   Sem saída, as portas estão livres. Se algo usa 80 ou 443, **pare e decida** antes: este
   compose traz o próprio Caddy.

3. **Firewall do provedor**: a mantenedora libera **80/TCP e 443/TCP** pelo painel do provedor
   (a mudança é na conta dela). As regras do jogo ficam como estão. UDP 443 não é preciso: o
   HTTP/3 está desligado no Caddyfile. _Desfazer_: remover as duas regras.

> [!NOTE]
> O Docker ignora o UFW nas portas publicadas (PRD §11.6): a proteção efetiva é o firewall do
> provedor. Liberar as portas antes de o Caddy existir não expõe nada, porque sem processo
> escutando a conexão é recusada.

4. **Conferir de fora da VPS** (do computador da mantenedora): a conexão na porta 80 deve ser
   **recusada** (nada escuta ainda), e não ficar sem resposta até estourar o tempo. Recusada
   quer dizer que o firewall deixou passar.

### 2.2 Código

```bash
git clone https://github.com/moraesrayanne/district-zero.git <pasta-do-dashboard>
cd <pasta-do-dashboard>
git fetch --tags
git checkout <tag>
```

O repositório é público: não há credencial. _Desfazer_: apagar a pasta.

### 2.3 Pastas e donos

A API roda como UID 1000, o mesmo usuário do jogo, para os arquivos que ela grava manterem o dono.

```bash
# Dados do dashboard: dono 1000:1000, só o dono acessa
sudo install -d -o 1000 -g 1000 -m 700 <pasta-de-dados>

# run/: dono 1000, grupo do backup.sh, grupo escreve (se o backup.sh já criou, só confira)
sudo install -d -o 1000 -g <grupo-do-backup> -m 770 <pasta-run>

# Conferir donos e permissões (formato: UID:GID permissão)
stat -c '%u:%g %a %n' <pasta-de-dados> <pasta-run> <pasta-zomboid>/Server <pasta-zomboid>/Server/*.ini

# Número do grupo dono do socket do Docker (vai para DZ_DOCKER_GID)
stat -c '%g' /var/run/docker.sock
```

> [!WARNING]
> Se `Server/` ou o `.ini` do jogo **não** forem do UID 1000, não mude nada: registre e decida com a
> mantenedora. Uma diferença muda o compose (risco 2 da arquitetura). Nenhum arquivo do jogo é
> alterado nesta etapa.

_Desfazer_: `sudo rmdir` nas pastas criadas (só se vazias).

### 2.4 O `.env` e os segredos

```bash
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

Abra o arquivo com o editor e preencha, **sem copiar nada para fora da VPS**:

- `DZ_DOMAIN`: o `<dominio>`, sem `https://` e sem barra. O valor de exemplo (`dz.localhost`)
  não serve em produção.
- `DZ_HOST_ZOMBOID_DIR`, `DZ_HOST_GAME_DIR`, `DZ_HOST_RUN_DIR`, `DZ_HOST_DATA_DIR`: caminhos absolutos
  das quatro pastas da seção 1. Se uma não existir, o `up` falha dizendo qual (o compose não cria
  pastas).
- `DZ_DOCKER_GID`: o número do `stat` acima.
- `DZ_GAME_CONTAINER` e `DZ_SERVER_NAME`: só se forem diferentes de `district-zero` e `district`.
- `DZ_STEAM_API_KEY`: continua comentada até o épico dos mods; quando entrar, a mantenedora cola a
  chave dela direto no arquivo.

Os dois segredos nascem **dentro da VPS** e vão direto para o arquivo, sem aparecer na tela:

```bash
sed -i "s|^DZ_CONTROLLER_SECRET=.*|DZ_CONTROLLER_SECRET=$(openssl rand -base64 32)|" deploy/.env
sed -i "s|^DZ_TOTP_KEY=.*|DZ_TOTP_KEY=$(openssl rand -base64 32)|" deploy/.env
```

> [!WARNING]
> Guarde uma cópia da `DZ_TOTP_KEY` **fora da VPS**, no gerenciador de senhas da mantenedora. Sem
> ela, os segredos do 2FA gravados no banco não podem ser lidos e cada pessoa refaz o 2FA. Trocar a
> chave tem o mesmo efeito. O backup do banco sozinho não revela os segredos.

Conferir sem mostrar valores:

```bash
# Cada variável obrigatória tem valor? (imprime só o nome)
for v in DZ_DOMAIN DZ_CONTROLLER_SECRET DZ_TOTP_KEY DZ_HOST_ZOMBOID_DIR DZ_HOST_GAME_DIR \
         DZ_HOST_RUN_DIR DZ_HOST_DATA_DIR DZ_DOCKER_GID; do
  grep -q "^$v=." deploy/.env && echo "ok     $v" || echo "FALTA  $v"
done

# Sobrou algum valor de exemplo? (não imprime o valor)
grep -q 'troque-este-valor' deploy/.env && echo "AINDA TEM VALOR DE EXEMPLO" || echo "sem valores de exemplo"

# Estrutura do compose, sem imprimir nada
docker compose -f deploy/compose.yaml config --quiet && echo "compose ok"
ls -l deploy/.env
```

O `ls -l` deve mostrar `-rw-------` e o usuário de manutenção como dono.

### 2.5 Outro site na mesma VPS (opcional)

O Caddy do dashboard é o dono das portas 80 e 443. Se a VPS tiver outro site (por exemplo, o painel do
repositório `home-dash`), é este Caddy que recebe o endereço dele, cuida do certificado e repassa tudo
pela rede `web-proxy`, que este compose cria.

1. No DNS, aponte o endereço do outro site para a VPS.
2. No `deploy/.env`, preencha `DZ_SECOND_SITE_DOMAIN` (só o nome, sem `https://`).
3. Suba de novo, com a mesma versão que está no ar:

   ```bash
   export DZ_VERSION=<tag-atual>
   docker compose -f deploy/compose.yaml up -d --wait
   ```

   O Caddy é recriado: o dashboard sai do ar por alguns segundos. O jogo não é afetado.

4. Suba o outro projeto, com o contêiner dele na rede `web-proxy`. Até lá, o endereço responde 502.

_Desfazer_: apague a variável e repita o passo 3.

> [!NOTE]
> Com o outro projeto no ar, `docker compose -f deploy/compose.yaml down` avisa que não conseguiu
> apagar a rede `web-proxy`, porque ela está em uso. É o esperado: o resto é desligado normalmente.

## 3. Antes de publicar

Marque cada item antes da seção 5:

- [ ] A tag existe no GitHub e aponta para um commit com o CI verde. Versão final: tag `vX.Y.Z` na
      `main`. Candidato: pré-release `vX.Y.Z-rc.N` sobre um commit da `develop` (seção 6).
- [ ] Não é perto das **03:00** (backup diário). Evite de 02:30 às 03:30.
- [ ] Espaço em disco suficiente para o build (imagens novas e cache):

  ```bash
  df -h
  docker system df
  ```

- [ ] Memória livre. O build usa CPU e memória da mesma máquina do jogo:

  ```bash
  free -h
  ```

  Prefira publicar com o jogo desligado ou fora do horário de uso, e confira que sobra memória.

- [ ] A versão atual em produção está anotada (`<tag-anterior>`): é para onde se volta.

  ```bash
  git describe --tags
  docker compose -f deploy/compose.yaml images
  ```

- [ ] O `.env` tem todas as variáveis que a nova versão pede (veja `deploy/.env.example` da tag nova).
- [ ] Cópia do banco feita (seção 4).
- [ ] Para um candidato: a janela de validação combinada (seção 6).

## 4. Cópia do banco do dashboard

Feita **antes de toda publicação**. É o que permite voltar atrás se a nova versão aplicar uma
migração (seção 7). O método é o mesmo da cópia do `backup.sh`: `sqlite3 .backup`, que dá uma
cópia consistente com a API no ar, e roda como UID 1000 para o dono dos arquivos continuar certo.

```bash
sudo -u '#1000' mkdir -p <pasta-de-dados>/backups
sudo -u '#1000' sqlite3 <pasta-de-dados>/dashboard.db ".backup <pasta-de-dados>/backups/dashboard-<tag>-<data>.db"
sudo -u '#1000' sqlite3 <pasta-de-dados>/backups/dashboard-<tag>-<data>.db 'PRAGMA integrity_check;'
```

- `<pasta-de-dados>` é do UID 1000 com permissão `700`: por isso todo comando que a toca leva
  `sudo -u '#1000'`.
- `<tag>` é a versão que **vai ser publicada**, e `<data>` vem de `date +%Y%m%d-%H%M%S`.
- A última linha deve imprimir `ok`. Qualquer outra coisa: apague a cópia e refaça.
- `sqlite3` precisa existir na VPS (`sudo apt install sqlite3` se faltar; é uma mudança na VPS, com
  "sim").

> [!NOTE]
> A issue #102 (E9-01) escolheu o `sqlite3` no host, como acima, também para a cópia do `backup.sh`
> (veja [backup-integration.md](backup-integration.md)). O comando `db-backup` da CLI não foi criado.

**Plano B** (a API não está no ar ou o comando falhou): pare a API e copie os três arquivos
**juntos**. Copiar só o `dashboard.db` com a API rodando pode gerar uma cópia corrompida.

```bash
docker compose -f deploy/compose.yaml stop api
sudo -u '#1000' sh -c 'mkdir -p <pasta-de-dados>/backups/dashboard-<tag>-<data>.manual && cp -p <pasta-de-dados>/dashboard.db* <pasta-de-dados>/backups/dashboard-<tag>-<data>.manual/'
docker compose -f deploy/compose.yaml start api
```

A pasta `.manual` guarda os três arquivos (`dashboard.db`, `-wal` e `-shm`). Para restaurar, copie os
três de volta, juntos, como na seção 7.2. Apague essas pastas à mão quando não servirem mais.

### Limpeza das cópias

Mantenha as **5 mais recentes** cópias manuais (`dashboard-v*`) e apague o resto: a VPS tem pouco
espaço. Olhe a lista antes de apagar:

```bash
# O que seria apagado:
sudo -u '#1000' sh -c 'cd <pasta-de-dados>/backups && ls -1t dashboard-v*.db | tail -n +6'
# Apagar:
sudo -u '#1000' sh -c 'cd <pasta-de-dados>/backups && ls -1t dashboard-v*.db | tail -n +6 | xargs -r rm --'
```

As cópias `dashboard-<data>-<hora>-pre-migration.db` são da própria API, que guarda as 3 mais
recentes e apaga as outras sozinha. Não mexa nelas.

## 5. Publicar uma versão ou um candidato

Com a seção 3 cumprida e a cópia da seção 4 feita:

```bash
cd <pasta-do-dashboard>
git fetch --tags
git checkout <tag>
export DZ_VERSION=<tag>
docker compose -f deploy/compose.yaml up -d --build --wait
```

- O `git checkout <tag>` deixa o repositório em `HEAD` solto: é o esperado, a publicação é da tag.
- `DZ_VERSION` dá nome às imagens (`dz-dashboard/api:<tag>`). Sem ela o compose usa `dev`.
- `--build` constrói as três imagens na VPS (leva alguns minutos); `--wait` só termina quando os
  três serviços estão saudáveis, ou falha.
- O compose recria só o que mudou, e o contêiner do jogo não é tocado.

> [!WARNING]
> Todo `up` precisa de `DZ_VERSION`. Se a variável sumir (por exemplo, numa sessão SSH nova), o
> compose volta a usar `dev` e constrói imagens `dev`. Use `export DZ_VERSION=<tag>` em cada sessão, ou
> confira com `docker compose -f deploy/compose.yaml images` o que está rodando.

### Conferir depois de publicar

1. **Estado dos serviços**: três saudáveis, e só o `caddy` com portas:

   ```bash
   docker compose -f deploy/compose.yaml ps
   ```

2. **Logs da API**: migrações aplicadas (se houver) e autoverificação `ok`:

   ```bash
   docker compose -f deploy/compose.yaml logs --since 10m api | grep -E 'migrat|self-check'
   ```

   Procure `self-check passed`. Se aparecer `self-check failed`, as gravações ficam bloqueadas:
   veja a seção 10. Se aparecer `database migrated`, a versão trouxe migração (anote: muda a volta
   atrás, seção 7).

3. **Certificado**: o Caddy emite sozinho no primeiro acesso (desafio HTTP-01 na porta 80):

   ```bash
   docker compose -f deploy/compose.yaml logs --since 10m caddy | grep -i certificate
   ```

4. **De fora da VPS** (computador da mantenedora):

   ```bash
   curl -I https://<dominio>
   curl -I http://<dominio>
   ```

   O primeiro deve responder 200 com `Strict-Transport-Security`, `Content-Security-Policy`,
   `X-Content-Type-Options`, `Referrer-Policy` e `Permissions-Policy`, e sem o cabeçalho `Server`.
   O segundo deve redirecionar para `https://`.

5. **A rede dos serviços**: o controller não alcança a internet:

   ```bash
   docker network inspect dz-dashboard_control --format '{{.Internal}}'    # deve imprimir true
   ```

6. **No navegador**: a tela de login abre com o certificado válido, sem a faixa "Simulação". Depois de
   entrar, o estado do Painel bate com `docker ps` do contêiner do jogo (ligado ou desligado).

Se algo não bater, **volte atrás primeiro e investigue depois** (seção 7).

_Desfazer_: seção 7. O dashboard fora do ar não afeta o jogo: em problema sério,
`docker compose -f deploy/compose.yaml down` é seguro (nunca com `-v`; veja a seção 11).

## 6. Janela de validação

Toda funcionalidade que grava arquivos ou mexe na energia é validada no servidor real antes do uso
no dia a dia (ADR-0010). Não existe homologação na VPS: a validação é feita num **candidato a
release** em produção, com backup feito na hora.

### 6.1 Criar o candidato

Um candidato é um commit da `develop` com o CI verde, marcado como `vX.Y.Z-rc.N`. A mantenedora cria
a pré-release no GitHub, que já cria a tag sem nenhum push:

```bash
gh release create v1.0.0-rc.1 --target <commit-da-develop> --prerelease --title "v1.0.0-rc.1"
```

Se algo exigir correção, ela entra por PR na `develop` e a publicação se repete com `-rc.2`.
_Desfazer_: `gh release delete v1.0.0-rc.1 --cleanup-tag` (só se a tag ainda não foi publicada em
lugar nenhum).

### 6.2 Checklist do ADR-0010

Todos os itens antes do primeiro cenário:

- [ ] **Sem jogadores**, e o grupo avisado do horário.
- [ ] **Alguém com SSH** participa (restaurar é tarefa de SSH).
- [ ] **Fora da janela do backup diário**: a janela termina antes das 02:30; o backup das 03:00 não
      pode começar durante ela.
- [ ] **Backup feito na hora** com o `backup.sh`, conferido no `backup.log` e com `restic snapshots`
      (cobre `Saves/Multiplayer/district`, `Server` e `db`; os mods são baixados de novo ao ligar).
- [ ] **Cópia do banco do dashboard** (seção 4).
- [ ] **Restauração completa já testada** pelo menos uma vez (issue #20, F0-17).
- [ ] O candidato está publicado (seção 5) e a autoverificação deu `ok`.
- [ ] A lista de mods de teste está combinada antes: mods pequenos da Workshop pública.

> [!NOTE]
> Se um jogador entrar durante a janela, pare. Desligue pelo dashboard só depois de avisar, ou
> remarque. Se a janela atrasar, encerre antes das 02:30.

### 6.3 Cenários, nesta ordem

Para cada um, anote o resultado: passou, falhou ou observação.

1. **Energia**
   - [ ] Ligar pelo dashboard e acompanhar os estados até "Ligado" (incluindo "Atualizando", se
         houver atualização).
   - [ ] Desligar e conferir, no log do jogo, as linhas de salvamento.
   - [ ] Reiniciar uma vez.
2. **Mod com o servidor desligado** (primeira gravação real, PRD §12)
   - [ ] Instalar um mod pequeno da lista combinada.
   - [ ] Conferir que só `Mods=`, `WorkshopItems=` (e `Map=`, se for um mapa) mudaram, comparando com
         a cópia que o dashboard guardou, e que a cópia existe.
   - [ ] Ligar e ver o mod "Carregado". Um mod "Não carregou" é um resultado a registrar, não uma
         falha da janela, se o dashboard mostrar o aviso.
3. **Pendência com o servidor ligado**
   - [ ] Com o jogo ligado, instalar outro mod (ou remover o do cenário 2): vira pendência e o
         arquivo **não** muda.
   - [ ] Desligar: a pendência é aplicada depois de o jogo encerrar.
4. **Falha e desfazer**
   - [ ] Provocar um "Falhou ao ligar" de forma segura e reversível, usar "Desfazer as últimas
         mudanças e tentar de novo" (com a senha) e ver o servidor ligar. Se não houver um jeito
         seguro, registre o cenário como coberto pelo simulador e pelos testes de integração, sem
         forçar a falha em produção.
5. **Conferência final**
   - [ ] O mundo carrega e um administrador entra no jogo.
   - [ ] Os arquivos do servidor conferem com a cópia.
   - [ ] As cópias do dashboard existem.
   - [ ] Toda ação da janela aparece na Atividade com o autor certo ("Sistema" nas automáticas).
   - [ ] Nenhum arquivo foi gravado com o servidor ligado.

### 6.4 Registrar o resultado

- Num comentário na issue da janela (#117): o checklist e o resultado de cada cenário, **sem** trecho
  real do `.ini`, do log do jogo, nome de jogador, domínio ou captura de tela do Painel.
- O resumo vai para o PR de release (`.github/PULL_REQUEST_TEMPLATE/release.md`).
- Se a detecção de "Com problema" apareceu por engano, registre com as linhas de log, sem dados
  sensíveis, para corrigir.

### 6.5 Depois da janela

- Passou: o candidato continua no ar até a release final. Depois do merge do PR de release, a VPS
  passa a rodar a tag `vX.Y.Z` da `main` (seção 5).
- Falhou: **volte atrás** (seção 7), corrija por PR e repita só os cenários afetados com um novo
  candidato. Se o mundo ou os arquivos do servidor ficaram diferentes do esperado e as cópias do
  dashboard não resolvem, restaure o backup da janela **antes de qualquer outra coisa**.

## 7. Voltar atrás

> [!IMPORTANT]
> Se algo der errado em produção, volte primeiro e investigue depois.

As imagens da versão anterior continuam na VPS (o compose as nomeia pela versão), então a volta
**não precisa de build**, a menos que a limpeza (seção 11) as tenha apagado.

### 7.1 A nova versão não aplicou migração

Não houve `database migrated` nos logs da nova versão (seção 5, passo 2): o banco continua
entendido pela versão anterior.

```bash
cd <pasta-do-dashboard>
git checkout <tag-anterior>
export DZ_VERSION=<tag-anterior>
docker compose -f deploy/compose.yaml up -d --wait
```

Se a versão anterior não tiver imagens na VPS, o `up` as constrói sozinho (mais demorado).
Confira como na seção 5.

### 7.2 A nova versão aplicou uma migração

A API recusa subir com um banco que tem uma migração que ela não conhece ("O banco tem migrações que
esta versão da API não conhece"). Então, para voltar, **restaure a cópia do banco**:

1. Pare a API (o jogo não é afetado):

   ```bash
   cd <pasta-do-dashboard>
   docker compose -f deploy/compose.yaml stop api
   ```

2. Ponha o banco atual de lado, **os três arquivos juntos** (um `-wal` velho sobre uma cópia nova
   corrompe o banco), e coloque a cópia no lugar:

   ```bash
   sudo -u '#1000' sh -c 'cd <pasta-de-dados> && mkdir -p backups/problema-<data> && mv dashboard.db* backups/problema-<data>/ && cp -p backups/dashboard-<tag>-<data>.db dashboard.db && ls -l'
   ```

   O `ls -l` final deve mostrar um `dashboard.db` do UID 1000, sem `-wal` nem `-shm`. Se a cópia
   for uma pasta `.manual` (plano B da seção 4), copie os três arquivos dela, juntos.

3. Volte o código e suba a versão anterior:

   ```bash
   cd <pasta-do-dashboard>
   git checkout <tag-anterior>
   export DZ_VERSION=<tag-anterior>
   docker compose -f deploy/compose.yaml up -d --wait
   ```

4. Confira como na seção 5. Os logs da API devem mostrar `self-check passed` e nenhum `migrat`.

> [!NOTE]
> A volta perde o que o banco ganhou depois da cópia: sessões abertas (todos entram de novo), a
> Atividade da janela e contas criadas depois dela (recrie com `create-user`, seção 8). Os arquivos
> do jogo não são do banco e não mudam.

Quando a nova versão aplicou a migração, a própria API deixou uma cópia
`dashboard-<data>-<hora>-pre-migration.db` em `backups/`. Ela serve se a cópia da seção 4 não
existir, mas a manual é a preferida: foi conferida com `integrity_check`.

> [!NOTE]
> O ADR-0012 pede que as migrações só **acrescentem**, para a versão anterior conseguir ler o banco
> novo. Mesmo assim a API recusa um banco com uma migração que não conhece: é uma escolha de
> previsibilidade, e a volta é sempre a restauração da cópia.

### 7.3 Arquivos do jogo com problema

Se a janela deixou os arquivos do servidor ou o mundo diferentes do esperado e as cópias que o
dashboard guarda (as 20 mais recentes de cada arquivo) não resolvem, restaure o **backup da
janela** (feito na hora, no item 6.2) seguindo o documento de restauração do backup (issue #20). O
dashboard fora do ar não impede isso.

### 7.4 Depois de voltar

- O que está rodando é a `<tag-anterior>`: confirme com `docker compose -f deploy/compose.yaml images`.
- Registre no PR ou na issue o que aconteceu, **sem** dados reais.
- Corrija o problema por PR na `develop`, e publique de novo com outra tag (um novo `-rc.N` se for
  candidato).

## 8. Contas

As contas são criadas e redefinidas pela CLI da API, dentro do contêiner. **A mantenedora roda os
comandos no terminal dela**: a senha temporária aparece uma vez na saída, e nada que a sessão
executa deve registrá-la.

```bash
cd <pasta-do-dashboard>

# Criar um administrador (3 a 32 caracteres: letras, números, ".", "_" e "-")
docker compose -f deploy/compose.yaml exec api node dist/cli.js create-user <usuario>

# Criar um Operador (liga, desliga e reinicia o servidor; não mexe em mods, Mundo, Backups nem Log)
docker compose -f deploy/compose.yaml exec api node dist/cli.js create-user <usuario> --role operator

# Mudar o perfil de quem já existe (admin ou operator); a API usa o novo perfil na hora
docker compose -f deploy/compose.yaml exec api node dist/cli.js set-role <usuario> operator

# Redefinir a senha e o 2FA de alguém (encerra as sessões dela; pede confirmação)
docker compose -f deploy/compose.yaml exec api node dist/cli.js reset-user <usuario>

# Ver os comandos
docker compose -f deploy/compose.yaml exec api node dist/cli.js --help
```

O perfil de quem entra por `create-user` é Administrador, a menos que se passe `--role operator`
([ADR-0018](../adr/0018-permission-profiles.md)). O último Administrador não pode ser rebaixado:
o `set-role` recusa. Cada mudança de perfil aparece na Atividade, como ação do Sistema.

A saída traz a senha temporária e até quando vale. No primeiro acesso, a pessoa troca a senha,
cadastra o 2FA (QR code) e confirma com um código.

> [!WARNING]
> Entregue a senha temporária **em mãos ou por um canal privado**, nunca no grupo do jogo, em
> issue, PR ou log. Se ela vazar, rode `reset-user` de novo.

## 9. Consultar logs e estado

```bash
cd <pasta-do-dashboard>

docker compose -f deploy/compose.yaml ps                       # saúde, portas e imagens
docker compose -f deploy/compose.yaml images                   # versão de cada serviço
docker compose -f deploy/compose.yaml logs --since 30m api     # últimos 30 minutos da API
docker compose -f deploy/compose.yaml logs --since 30m caddy
docker compose -f deploy/compose.yaml logs --tail 100 controller
docker stats --no-stream                                       # CPU e memória (inclui o jogo)
free -h && df -h                                               # memória e disco da VPS
```

Os logs da API são JSON, um por linha; `grep` por uma palavra ajuda (`grep -i error`).

## 10. Problemas comuns

### A autoverificação bloqueou as gravações

O Painel mostra o motivo e a pasta. Nos logs da API aparece `self-check failed` com `dir` e `reason`.
O dashboard continua no ar, só sem gravar. Corrija o motivo e reinicie **só a API** (a verificação
roda uma vez, na inicialização):

```bash
docker compose -f deploy/compose.yaml restart api
```

| Motivo           | O que significa                                       | O que fazer                                                                                                                                             |
| ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MISSING_DIR`    | A pasta não existe                                    | Confira o caminho no `.env` e o `ls`. Para `workshop`, a pasta `steamapps/workshop/content/108600` precisa existir dentro de `<pasta-do-jogo>`          |
| `NOT_READABLE`   | A API não consegue ler a pasta                        | `stat -c '%u:%g %a' <pasta>`: a pasta precisa deixar o UID 1000 ler (dono, grupo ou permissão de leitura para todos)                                    |
| `NOT_WRITABLE`   | A API não consegue gravar em `Server/` ou `run/`      | Dono UID 1000 e permissão de escrita; disco cheio (`df -h`); montagem somente leitura                                                                   |
| `RENAME_FAILED`  | Gravar e renomear na pasta `Server/` falhou           | Confira que `<pasta-zomboid>/Server` é uma pasta comum do host, não um arquivo nem um ponto de montagem especial; registre o erro dos logs              |
| `OWNER_MISMATCH` | O arquivo que a API cria tem dono diferente do `.ini` | O `.ini` não é do UID 1000. **Não mude o dono dos arquivos do jogo sozinha**: registre e decida com a mantenedora (muda o compose ou o dono, com "sim") |
| `INI_NOT_FOUND`  | Não há `<DZ_SERVER_NAME>.ini` em `Server/`            | Confira `DZ_SERVER_NAME` no `.env` e o nome do arquivo em `Server/`                                                                                     |
| `TIMEOUT`        | A verificação demorou mais de 5 segundos              | Disco ou montagem lenta ou travada: `ls` na pasta, `uptime`, `df -h`; depois reinicie a API                                                             |

Mudou algo no `.env`? Reinicie com `export DZ_VERSION=<tag-atual>` e
`docker compose -f deploy/compose.yaml up -d`: só o `restart` não relê o `.env`.

### O certificado não saiu

- O DNS aponta para a VPS? `dig +short <dominio>`.
- A porta 80 está liberada no firewall do provedor e livre na VPS? (`sudo ss -ltnp | grep ':80\s'`)
- Veja o motivo: `docker compose -f deploy/compose.yaml logs --since 30m caddy | grep -i -E 'error|certificate'`.
- Antes de tentar de novo, corrija a causa. O Let's Encrypt limita as emissões que falham, e
  insistir pode bloquear o domínio por um tempo.

### Um contêiner fica reiniciando

```bash
docker compose -f deploy/compose.yaml ps
docker compose -f deploy/compose.yaml logs --tail 50 <servico>
```

Causas comuns: `DZ_CONTROLLER_SECRET` ou `DZ_TOTP_KEY` ausente ou com valor de exemplo (a API e o
controller se recusam a subir); `DZ_DOCKER_GID` errado (o controller não alcança o socket); banco
com migração desconhecida (seção 7.2); pasta do `.env` que não existe (o `up` falha dizendo qual).

### O disco encheu

```bash
df -h
docker system df
sudo du -sh <pasta-de-dados>/backups
```

Apague as imagens antigas e o cache de build (seção 11) e as cópias do banco além das 5 mais recentes
(seção 4). O que é do jogo (saves, backups do restic) não se apaga por este runbook.

## 11. Limpeza

Depois de uma publicação estável, apague as imagens **mais antigas** que a versão anterior (a anterior
fica, é para onde se volta):

```bash
docker image ls 'dz-dashboard/*'
docker image rm dz-dashboard/web:<tag-antiga> dz-dashboard/api:<tag-antiga> dz-dashboard/controller:<tag-antiga>
docker builder prune --filter until=168h
```

> [!WARNING]
> Nunca rode `docker system prune`, `docker image prune -a` nem `docker compose down -v` na VPS. Os
> dois primeiros podem apagar a imagem do jogo, que não é deste projeto; o último apaga o volume dos
> certificados, e o próximo `up` pede certificados novos ao Let's Encrypt, que limita as emissões.
> Apague imagens sempre por nome e versão.

## 12. Ensaio na máquina local

Antes da primeira publicação real, e depois de mudar este runbook, ensaie as seções 4, 5 e 7 na
máquina de quem desenvolve, com o compose do simulador (sem jogo e sem VPS). Duas tags locais de teste
bastam: publicar a primeira, depois a segunda, e voltar da segunda para a primeira.

1. Prepare as pastas de exemplo e o `deploy/.env` (copie o `deploy/.env.example`; os valores de
   exemplo servem). O cabeçalho do `deploy/compose.sim.yaml` explica as portas.

   ```powershell
   yarn workspace @dz/api dev:prepare
   git tag v0.0.0-test.1
   git tag v0.0.0-test.2
   ```

2. Publique a primeira (substitui as seções 4 e 5):

   ```powershell
   git checkout v0.0.0-test.1
   $env:DZ_VERSION = 'v0.0.0-test.1'
   docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml up -d --build --wait caddy
   ```

3. Faça a cópia do banco como na seção 4 (a pasta de dados do ensaio é `apps/api/.dev-data/data`),
   publique a segunda e volte para a primeira como na seção 7:

   ```powershell
   git checkout v0.0.0-test.2
   $env:DZ_VERSION = 'v0.0.0-test.2'
   docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml up -d --build --wait caddy

   git checkout v0.0.0-test.1
   $env:DZ_VERSION = 'v0.0.0-test.1'
   docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml up -d --wait caddy
   ```

4. Confira com `docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml images` que a
   primeira tag voltou, e apague as tags de teste: `git tag -d v0.0.0-test.1 v0.0.0-test.2`.

Corrija este documento com o que não funcionou.

## 13. Conferência manual no navegador

Não há testes de ponta a ponta de navegador ([ADR-0013](../adr/0013-defer-e2e-tests.md)): o que só se
vê numa tela vira um roteiro, rodado **na máquina local, com o simulador**, antes de cada release que
mexe nessa tela. Quem percorre não precisa ler o código. Nada aqui toca a VPS.

Cada função tem a sua subseção, no formato: o que fazer e o que deve acontecer. Marque cada item; se
algum falhar, abra uma issue com o número do item e uma captura de tela.

### 13.1 Desligamento automático

**Preparar (uma vez)**

1. Crie `apps/web/.env.development.local` com o login de verdade e o servidor real da API local (o
   Git ignora este arquivo):

   ```
   VITE_DEV_FAKE_SESSION=false
   VITE_DASHBOARD_MOCK=false
   ```

2. Crie dois administradores (a senha temporária aparece uma vez; anote), e faça o primeiro acesso
   de cada um (troca de senha e 2FA), um num navegador e o outro numa janela anônima, para as duas
   sessões existirem ao mesmo tempo:

   ```powershell
   yarn workspace @dz/api cli create-user ana
   yarn workspace @dz/api cli create-user bea
   ```

3. Suba tudo e abra `http://localhost:5173` (use Chrome ou Firefox, ver o README):

   ```powershell
   yarn dev
   ```

4. Os comandos abaixo rodam na raiz do repositório, em outro terminal. A pasta de exemplo dos jogadores
   é `apps/api/.dev-data/Logs`. Para "colocar" um jogador no servidor simulado, escreva a linha de
   entrada que o jogo escreveria (e a de saída para ele sair):

   ```powershell
   $agora = [DateTime]::UtcNow.ToString('dd-MM-yy HH:mm:ss.fff')
   Add-Content apps/api/.dev-data/Logs/dev_user.txt "[$agora] 76561190000000001 `"Jogador1`" fully connected (1,2,0)."
   ```

   ```powershell
   $agora = [DateTime]::UtcNow.ToString('dd-MM-yy HH:mm:ss.fff')
   Add-Content apps/api/.dev-data/Logs/dev_user.txt "[$agora] 76561190000000001 `"Jogador1`" disconnected player (1,2,0)."
   ```

**Roteiro** (o tempo mínimo é 10 minutos; ao ver a contagem, o desligamento de verdade acontece ao
fim dela, no simulador)

- [ ] **Desativado de fábrica.** Com a conta `ana`, o cartão "Desligamento automático" do Painel diz
      "Desativado" e o campo de minutos está bloqueado. Nunca aparece "Ainda não ativo".
- [ ] **Esqueleto na carga.** Recarregue com a rede lenta (DevTools, Rede, "Slow 3G"): no lugar do
      cartão há o esqueleto cinza, nunca o texto "Desativado" antes da resposta.
- [ ] **Ativar e mudar o tempo (duas abas).** Com `ana` e `bea` abertas ao mesmo tempo, `ana` liga o
      interruptor e põe 10 minutos: o cartão de `bea` muda sozinho, sem recarregar. Depois `bea` muda para
      15: o de `ana` acompanha.
- [ ] **Valores inválidos.** No campo de minutos, digite 5, 33 e 300: aparece "Use um valor entre 10
      e 240 minutos, de 5 em 5." junto ao campo, em vermelho com o ícone, e nada é salvo (recarregue para
      ver o valor antigo).
- [ ] **Servidor desligado.** Com o servidor "Desligado" e a função ativa, o cartão diz "Ativo" e
      "Quando ligar, desliga após N min sem jogadores".
- [ ] **Contagem no computador.** Ligue o servidor pelo Painel e espere ficar "Ligado". O cartão passa a
      dizer "Desliga em N min se ninguém entrar", com a hora de início e a barra descendo. O número só
      muda quando muda o minuto.
- [ ] **Contagem no celular.** Com as ferramentas do navegador (DevTools, modo celular, menos de 768
      px), o Painel mostra só a linha "Desliga em N min se ninguém entrar", sem interruptor nem campo.
- [ ] **Jogador entra.** Escreva a linha de entrada (passo 4). Em até uns 10 segundos o cartão vira
      "Pausado: 1 jogador online" e a contagem some, nos dois tamanhos. Escreva a de saída: a contagem
      volta **do zero**.
- [ ] **Em espera: leitura dos jogadores.** Trave o arquivo de jogadores e espere uns 10 segundos: o
      cartão diz "Em espera" com o ícone de aviso e "Não foi possível confirmar quem está jogando", e
      **nunca** "Desliga em N min". No celular: "Desligamento automático em espera: sem confirmar os
      jogadores". Solte a trava e a contagem volta do zero.

  ```powershell
  $trava = [System.IO.File]::Open("$PWD\apps\api\.dev-data\Logs\dev_user.txt", 'Open', 'Read', 'None')
  # confira o cartão e depois solte:
  $trava.Close()
  ```

  Se o Windows não deixar travar assim, confira o mesmo "Em espera" com o item seguinte.

- [ ] **Em espera: backup.** Simule o script de backup com a trava dele e confira "Em espera" e
      "Backup em andamento." (e as ações de energia bloqueadas). Solte e a contagem volta do zero.

  ```powershell
  New-Item -ItemType Directory apps/api/.dev-data/run/backup.lock
  ```

  ```powershell
  Remove-Item -Recurse apps/api/.dev-data/run/backup.lock
  ```

- [ ] **Desativar.** Desligue o interruptor no meio da contagem: o cartão vira "Desativado" na hora,
      nas duas abas, e o servidor não desliga mesmo depois dos minutos.
- [ ] **Desligamento.** Deixe a contagem chegar a zero com o servidor vazio: ele passa por "Desligando"
      e fica "Desligado". A linha sob o selo diz "há N min · desligou por inatividade". Ligar de novo e
      desligar pelo botão mostra "desligado pelo painel".
- [ ] **Atividade.** Na tela Atividade aparecem, com horário e autor: "ana ativou o desligamento
      automático (10 min)", "bea mudou o desligamento automático de 10 para 15 min", "ana desativou o
      desligamento automático", "Sistema não conseguiu confirmar se há jogadores; desligamento
      automático em espera" (uma linha só, mesmo depois de muitos minutos), "Sistema voltou a contar o
      desligamento automático" e "Sistema desligou o servidor por inatividade" (uma vez só, com o avatar
      quadrado tracejado do Sistema).
- [ ] **Leitor de tela.** Com o Narrador do Windows (Ctrl + Win + Enter) ligado e o foco fora do
      cartão, ele anuncia "Desliga em N min se ninguém entrar" **só quando o minuto muda**, e anuncia a
      mudança de "Pausado" e de "Em espera"; não repete a cada atualização. A barra de progresso não é
      lida.
- [ ] **Teclado, foco e contraste.** Com Tab chega-se ao interruptor e ao campo de minutos, nessa
      ordem, e o foco é bem visível nos dois. O texto de erro, o motivo da espera e o subtítulo do cartão
      passam no contraste (DevTools, Acessibilidade ou a extensão de contraste: mínimo 4,5 para texto). O
      motivo da espera e o erro estão escritos; não dependem de cor.
- [ ] **Relógio do computador.** Mude o relógio do Windows em 1 hora para a frente e para trás: a
      contagem continua certa (ela usa o horário do servidor). Volte o relógio.
- [ ] **API reiniciada.** Pare e suba de novo o `yarn dev` no meio da contagem: a contagem recomeça do
      zero e a configuração (ativo e minutos) continua.
