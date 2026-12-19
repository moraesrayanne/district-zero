# PRD · Dashboard de administração do District Zero

## 1. Visão geral

### 1.1 Contexto

O District Zero é um servidor dedicado de Project Zomboid (Build 42) que roda em um contêiner Docker numa VPS. Antes da migração para a VPS, o servidor ficava em um provedor de hospedagem de jogos, que oferecia um painel web para as tarefas do dia a dia: ligar e desligar o servidor, instalar mods e ajustar as configurações do mundo.

Na VPS, essas tarefas passaram a exigir acesso SSH, que é restrito a quem administra a infraestrutura. Dar SSH a todos os administradores do jogo daria a eles acesso total à máquina, muito além do que a operação do jogo exige.

O servidor fica desligado a maior parte do tempo e só é ligado para as sessões de jogo. Por isso, ligar e desligar são as operações mais frequentes. Como a inicialização pode incluir a atualização do jogo e dos mods, o progresso dela também precisa ficar visível.

### 1.2 Proposta

Um dashboard web, protegido por autenticação forte, que permite operar o servidor de jogo sem acesso à VPS. Ele mostra o estado e as métricas do servidor, controla o liga e desliga e gerencia os mods e as configurações do mundo. O resto da VPS fica fora do alcance da aplicação.

### 1.3 Referência: painel do provedor anterior

O painel anterior serve de referência para as funcionalidades, não para o visual. Problemas observados nele, que o dashboard deve evitar:

- rótulos sem tradução e a mesma descrição genérica repetida em várias opções;
- opções de lista mostradas como um número solto (por exemplo, `ZombieRespawn = 4`, sem indicar que significa "Nenhum");
- campos críticos, como os identificadores do mundo, editáveis sem proteção;
- senhas exibidas em texto aberto.

## 2. Objetivos

1. Mostrar o estado e a saúde do servidor e permitir ligar, desligar e reiniciar.
2. Gerenciar mods (listar, instalar e remover) com proteções contra danos ao mundo salvo.
3. Configurar o mundo (`SandboxVars.lua`) por um formulário legível, sem editar arquivos à mão.
4. Registrar toda ação relevante: quem fez, o quê e quando.
5. Dar acesso seguro ao servidor de jogo sem expor a VPS.
6. Atingir as metas de qualidade da seção 9 (desempenho, compatibilidade e acessibilidade).

## 3. Fora de escopo

| Item                                                                                                              | Motivo                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Terminal, gerenciador de arquivos e console com comandos                                                          | O dashboard não executa comandos arbitrários. A administração avançada continua por SSH.                                                |
| Configurações gerais do servidor (`district.ini`: nome, senhas, vagas, PvP, rede, RCON)                           | Reúnem os parâmetros de maior risco e continuam sendo geridas na VPS. O dashboard altera apenas três linhas desse arquivo (seção 7.3).  |
| Reordenar mods                                                                                                    | A ordem é calculada pelas regras de dependência (seção 7.3).                                                                            |
| Restaurar ou excluir backups                                                                                      | São operações destrutivas e continuam sendo feitas por SSH.                                                                             |
| Perfis criados pela tela, permissões por área, subusuários, convites, FTP, importação de save e tarefas agendadas | Há só dois perfis fixos (seção 4, [ADR-0018](adr/0018-permission-profiles.md)); com poucas pessoas, esses recursos não são necessários. |
| Administração da VPS (firewall, snapshots, reinício da máquina)                                                   | Fica fora do propósito do produto.                                                                                                      |

## 4. Usuários e permissões

- O dashboard tem poucos usuários (hoje, **duas pessoas**) e **dois perfis fixos**, definidos no código ([ADR-0018](adr/0018-permission-profiles.md)). Não há cadastro público nem perfis criados pela tela.
  - **Administrador**: tudo o que existe no produto. Os usuários atuais são administradores.
  - **Operador**: liga, desliga e reinicia o servidor, usa o "Desfazer as últimas mudanças", vê o Painel, os jogadores, a Atividade, o Mundo e os mods (só leitura) e vê o alerta de backup e o cartão do desligamento automático sem ação. Não instala nem remove mods, não edita o Mundo, não vê Backups nem Log, não cria backup e não configura o desligamento automático.
- As contas são criadas, e o perfil é definido ou mudado, por um **comando administrativo no servidor (CLI)**, executado por quem tem acesso à VPS. Não há tela de gestão de perfis.
- Nem todo administrador tem acesso SSH. Por isso, qualquer falha que o próprio dashboard possa causar precisa ter uma saída dentro dele (ver o estado "Falhou ao ligar", seção 6.2.3).

## 5. Premissas e restrições

- **Custo:** nenhum custo de infraestrutura além do plano de VPS já contratado.
- **Independência do jogo:** o dashboard roda em contêineres separados do servidor de jogo e continua disponível com o jogo desligado ou em falha.
- **VPS compartilhada:** a VPS também hospeda outros serviços. O consumo de recursos do dashboard deve ser baixo e limitado por contêiner.
- **Idiomas:** interface e documentação do projeto (README, PRD, arquitetura e ADRs) em português (pt-BR); código, comentários no código e mensagens de commit em inglês.
- **Fuso horário:** todos os horários são exibidos no horário de Brasília (`America/Sao_Paulo`).
- **Repositório público:** o código ficará em um repositório público. Nenhum segredo, IP, hostname ou arquivo real de configuração do servidor entra no Git. Os testes usam arquivos reduzidos, escritos para esse fim.

## 6. Requisitos funcionais

Cada requisito indica a fase de entrega: **F1** (MVP), **F2** ou **F3**. O plano das fases está na seção 14.

### 6.1 Autenticação e conta

| ID     | Requisito                                                                                                                                                                                                                                                                                                                                              | Fase |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| AUT-01 | Login com usuário e senha, seguido de 2FA obrigatório.                                                                                                                                                                                                                                                                                                 | F1   |
| AUT-02 | 2FA por aplicativo autenticador (TOTP), compatível com qualquer aplicativo padrão (Google Authenticator, Microsoft Authenticator, Aegis e similares). Não haverá 2FA por e-mail: ele exigiria um serviço de envio, é menos seguro e acrescenta um ponto de falha. Passkey fica como evolução futura.                                                   | F1   |
| AUT-03 | Primeiro acesso: login com senha temporária → troca obrigatória da senha → leitura do QR code (ou digitação da chave manual) → confirmação de um código de 6 dígitos.                                                                                                                                                                                  | F1   |
| AUT-04 | Não há códigos de recuperação. Com poucos administradores e acesso SSH ao servidor, a redefinição por comando (AUT-05) cobre a perda do celular com menos telas, menos dados guardados e menos pontos de ataque.                                                                                                                                       | F1   |
| AUT-05 | Quem perder o celular (ou a senha) tem a senha e o 2FA redefinidos por comando administrativo no servidor; no próximo login, refaz o primeiro acesso. Não existe "esqueci minha senha".                                                                                                                                                                | F1   |
| AUT-06 | A sessão expira após 30 dias sem uso. Um prazo menor obrigaria a digitar senha e código com frequência, e o 2FA, o bloqueio por tentativas e a opção de encerrar sessões em Conta já protegem o acesso.                                                                                                                                                | F1   |
| AUT-07 | Ações sensíveis pedem a senha de novo: "Desfazer as últimas mudanças", trocar a senha e reconfigurar o 2FA. Remover mod não pede (decidido em 2026-12-19): a remoção já tem a confirmação com o aviso de perda, as checagens de mapa, dependentes e backup, e se desfaz instalando o mod de novo.                                                      | F1   |
| AUT-08 | Botão "Sair" em todas as telas.                                                                                                                                                                                                                                                                                                                        | F1   |
| AUT-09 | Tela **Conta**: trocar a senha, reconfigurar o 2FA, ver as sessões ativas e encerrar as outras sessões.                                                                                                                                                                                                                                                | F1   |
| AUT-10 | Cada usuário tem um perfil: **Administrador** ou **Operador** (seção 4). A regra vale na API: uma ação fora do perfil responde `403`, mesmo chamada direto, e a tentativa negada é registrada na Atividade. O front esconde ou desabilita o que a pessoa não pode usar e explica em texto. O Operador continua com login, senha e 2FA como todo mundo. | F3   |
| AUT-11 | O perfil é definido na criação da conta e mudado só pela CLI administrativa, nunca pela tela. Os usuários existentes são Administradores sem ação manual, o último Administrador não pode ser rebaixado e toda mudança de perfil aparece na Atividade.                                                                                                 | F3   |

### 6.2 Painel e controle do servidor

#### 6.2.1 Estado e métricas

| ID     | Requisito                                                                                         | Fase |
| ------ | ------------------------------------------------------------------------------------------------- | ---- |
| PAI-01 | Mostrar o estado do servidor (seção 6.2.3), o tempo ligado e a versão instalada do jogo.          | F1   |
| PAI-02 | Mostrar CPU, memória, disco e rede em tempo real, com gráficos de histórico (1 h, 24 h e 7 dias). | F1   |
| PAI-03 | Mostrar os jogadores online, lidos do log de conexões do jogo (`*_user.txt`), sem usar RCON.      | F1   |

#### 6.2.2 Controle de energia

| ID     | Requisito                                                                                                                                                         | Fase |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| PAI-04 | Ligar, desligar e reiniciar o servidor. No computador, a barra de ações fica sempre visível, sem cobrir o conteúdo.                                               | F1   |
| PAI-05 | Desligar ou reiniciar com jogadores online pede uma confirmação que lista quem está jogando. Não pede senha: a ação é reversível e precisa ser rápida no celular. | F1   |
| PAI-06 | Ações de energia e gravações em arquivo ficam bloqueadas enquanto o backup diário roda (seção 7.5).                                                               | F1   |

#### 6.2.3 Estados do servidor

| Estado          | Descrição                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desligado       | O contêiner do jogo está parado.                                                                                                                                                                                                                                                                                                                                                                                          |
| Atualizando     | O SteamCMD está baixando atualizações do jogo ou dos mods antes de iniciar. Pode levar vários minutos.                                                                                                                                                                                                                                                                                                                    |
| Ligando         | O jogo está carregando. O progresso é exibido em etapas, a partir do log, até a linha `SERVER STARTED`.                                                                                                                                                                                                                                                                                                                   |
| Ligado          | O servidor aceita conexões.                                                                                                                                                                                                                                                                                                                                                                                               |
| Desligando      | O jogo está salvando o mundo e encerrando (até 2 minutos).                                                                                                                                                                                                                                                                                                                                                                |
| Falhou ao ligar | A linha `SERVER STARTED` não apareceu dentro do tempo limite, o jogo encerrou durante a inicialização, ou o Docker o reiniciou 3 vezes seguidas sem que ele chegasse a `SERVER STARTED` (o jogo reinicia em loop, por exemplo quando a atualização do SteamCMD falha a cada ligação). A tela mostra as últimas linhas do log, um atalho para o log completo e a ação **"Desfazer as últimas mudanças e tentar de novo"**. |
| Com problema    | O contêiner parou ou reiniciou sem uma ação do dashboard.                                                                                                                                                                                                                                                                                                                                                                 |

A ação "Desfazer as últimas mudanças e tentar de novo" devolve as chaves alteradas pelo dashboard no último ciclo aos valores anteriores, nos dois arquivos (`district.ini` e `SandboxVars.lua`), e tenta ligar de novo. Ela pede a senha e fica registrada na Atividade. Voltar a versões mais antigas continua sendo feito por SSH.

Tempos limite (decididos): 10 minutos quando o log não mostrou nenhum download; 30 minutos quando mostrou um download do jogo ou de um mod. O prazo é fixo e conta do momento em que o dashboard manda o contêiner ligar, e não do último sinal do log. Só vale para uma tentativa feita pelo dashboard (ligar, reiniciar ou recuperar); um servidor ligado por fora não tem prazo. Se o jogo encerrar durante a inicialização, a falha aparece na hora, sem esperar o prazo. O dashboard não desliga o contêiner sozinho quando o prazo vence, porque um download lento ainda pode terminar. Se `SERVER STARTED` aparecer depois, o estado volta para "Ligado" e a Atividade registra o atraso. A tela mostra as últimas 100 linhas do log da tentativa, sem senhas, e abre o log completo em uma nova aba.

#### 6.2.4 Alertas do Painel

Os alertas aparecem no topo do Painel. Não há notificações externas (e-mail, Discord ou similares).

| Alerta                   | Quando aparece                                                                                                                                                                    | Conteúdo e ações                                                                                                                                           | Quando some                                                                                                                                                         | Fase             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Falha do backup          | O backup diário falhou ou não rodou na janela esperada.                                                                                                                           | Destaque de severidade crítica: data, motivo resumido e último backup bem-sucedido. Ações "Ver detalhes" e "Marcar como visto".                            | "Marcar como visto" oculta o alerta para os dois usuários e registra quem marcou. Ele volta a cada nova falha e some sozinho quando um backup seguinte termina bem. | F1               |
| Alterações pendentes     | Há mudanças aguardando o próximo ciclo do servidor (seção 7.1).                                                                                                                   | Lista das mudanças, com o autor de cada uma, e as ações "Descartar" e "Descartar todas".                                                                   | Quando as mudanças são aplicadas ou descartadas.                                                                                                                    | F1               |
| Pendências não aplicadas | O servidor foi ligado fora do dashboard enquanto havia mudanças pendentes (seção 7.7).                                                                                            | Aviso com a ação "Reiniciar para aplicar".                                                                                                                 | Quando as mudanças são aplicadas ou descartadas.                                                                                                                    | F1               |
| Backup em andamento      | O backup diário está rodando.                                                                                                                                                     | Informa que as ações de energia e as gravações estão bloqueadas temporariamente.                                                                           | Ao fim do backup.                                                                                                                                                   | F1               |
| Nova versão do jogo      | Existe uma versão do jogo mais nova que a instalada.                                                                                                                              | Aviso informativo: a atualização acontece no próximo "Ligar".                                                                                              | Quando o servidor é atualizado.                                                                                                                                     | F1 (seção 16 #4) |
| Desligamento automático  | Não há jogadores online e a contagem está ativa. **Não é um alerta do topo**: a contagem aparece no cartão "Desligamento automático" do Painel (e na linha de resumo do celular). | Contagem regressiva até o desligamento. Com dúvida (por exemplo, a leitura dos jogadores falhou), o cartão diz "Em espera" e o motivo, e nunca a contagem. | Quando um jogador entra, o servidor desliga ou a função é desativada.                                                                                               | F2               |

Os alertas não dependem só de cor para comunicar a severidade: cada nível tem ícone e texto próprios.

### 6.3 Mods

| ID     | Requisito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Fase |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| MOD-01 | Aba **Instalados**: imagem, nome, Workshop ID, Mod IDs, situação e ação "Remover".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | F1   |
| MOD-02 | Situação de cada mod: "Será baixado ao ligar", "Carregado" ou "Não carregou". As duas últimas são conferidas no log depois que o servidor liga.                                                                                                                                                                                                                                                                                                                                                                                                                      | F1   |
| MOD-03 | Aba **Workshop**: busca, ordenação, itens por página e selo "Instalado" nos mods que já estão no servidor.                                                                                                                                                                                                                                                                                                                                                                                                                                                           | F1   |
| MOD-04 | Instalar pela busca ou pelo Workshop ID. Antes de confirmar, uma janela mostra os Mod IDs detectados na página da Steam, que podem ser editados.                                                                                                                                                                                                                                                                                                                                                                                                                     | F1   |
| MOD-05 | Na instalação, as dependências vêm da lista de itens obrigatórios da página do mod na Steam, porque o `mod.info` só existe depois do download. O dashboard avisa o que falta (por exemplo, os veículos KI5 exigem o `damnlib`). Depois do download, o campo `require=` do `mod.info` serve para conferir.                                                                                                                                                                                                                                                            | F1   |
| MOD-06 | Instalar e remover mods atualizam as linhas `Mods=`, `WorkshopItems=` e `Map=` do `district.ini`, conforme a seção 7.3.                                                                                                                                                                                                                                                                                                                                                                                                                                              | F1   |
| MOD-07 | Proteções obrigatórias na remoção: (1) aviso claro de que itens, veículos e construções do mod podem sumir do mundo salvo; (2) cópia das configurações e verificação de que existe um backup recente; (3) **bloqueio** quando o mod fornece um mapa em uso na linha `Map=` (por exemplo, o mapa `map_distanciado` vem do mod Project RV Interior), com a explicação do motivo; (4) aviso de quais mods instalados dependem do que está sendo removido. A remoção não pede a senha (AUT-07): vale a confirmação do aviso, a sessão, o CSRF e o registro na Atividade. | F1   |
| MOD-08 | Aviso "Atualização disponível, será baixada ao ligar" na aba **Instalados**, calculado sozinho (sem botão), comparando a data da última atualização do mod na Workshop com a da versão instalada (a que o autor publicou, registrada pelo SteamCMD em `appworkshop_108600.acf`); [como funciona e onde erra](runbook/mod-update-notice.md).                                                                                                                                                                                                                          | F2   |

As chamadas à Steam Web API são feitas só pelo backend (API), com a chave guardada em variável de ambiente no servidor.

### 6.4 Configurações do mundo (F2)

A tela **Mundo** edita o `SandboxVars.lua` por formulário. Todas as opções do arquivo aparecem (hoje são 330), organizadas em 15 categorias, sem níveis "avançado" ou "oculto".

O próprio arquivo descreve cada chave em comentários: descrição, lista de valores no formato `N = Texto`, valor padrão, mínimo e máximo. O dashboard monta o formulário a partir dessas informações.

**Apresentação de cada opção**

- Nome em português, com texto de ajuda logo abaixo.
- Listas mostram o texto, não o número; o número só é gravado no arquivo.
- Números têm unidade e limites; opções de sim ou não aparecem como interruptor.
- Marcação de "alterado do padrão" e ação "Restaurar padrão".
- A gravação passa por "Revisar e salvar", que mostra o valor anterior e o novo de cada opção alterada.

**Avisos do jogo.** O leitor reconhece três formatos de aviso e os exibe como alerta na opção:

- no rótulo: `(not recommended)` (por exemplo, `GeneratorSpawning`);
- no texto: `[!] It is recommended that you DO NOT change this` (por exemplo, `RollsMultiplier` e `PlaceDirtAboveground`);
- uma recomendação forte de manter o valor padrão (por exemplo, `ZombiesCountBeforeDelete`).

Marcações de formatação do jogo, como `<BHC>` e `<RGB:1,1,1>`, são removidas antes da exibição.

**Opções de mods.** Ficam numa categoria própria, "Mods", com um grupo por mod e link para a página dele na Workshop. Hoje são seis: `FastReading`, `SkillRecoveryJournal`, `PropaneRefuel`, `DAMN`, `ISIL` e `RVAddon`. Quando uma opção não tem comentário, o tipo é deduzido pelo valor, e o texto de ajuda é escrito à mão a partir da página do mod, sem raspagem automática da Steam.

As opções de um mod recém-instalado só aparecem depois que o servidor liga uma vez com ele, porque é nesse momento que o jogo cria a seção do mod no arquivo. Até lá, a tela informa isso.

**Regras específicas**

- Alterar `Zombies` também altera `ZombieConfig.PopulationMultiplier`.
- `VERSION` é somente leitura.

### 6.5 Registro de atividade (F1)

| ID     | Requisito                                                                                                                                                                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ATV-01 | Registrar cada ação com autor, descrição e data e hora. Ações automáticas aparecem com o autor **"Sistema"**.                                                                                                                                   |
| ATV-02 | Registrar também os eventos de segurança: login, falha de login, bloqueio por tentativas, troca de senha, troca de 2FA, sessões encerradas, pendências descartadas, ações negadas por falta de permissão, mudanças de perfil e falha do backup. |
| ATV-03 | Guardar o IP de origem de cada ação sem exibi-lo na interface, por 90 dias (valor proposto). Depois desse prazo, fica só o autor e a ação. Os usuários são informados de que o IP é registrado.                                                 |

### 6.6 Desligamento automático (F2)

| ID     | Requisito                                                                                                                                                                                                                                                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DES-01 | Desligar o servidor depois de um período sem jogadores online. O tempo vai de 10 a 240 minutos, de 5 em 5, e o padrão é 30. A função pode ser desativada e **nasce desativada** na primeira publicação: quem administra a liga no Painel.                                                                                                                        |
| DES-02 | Mostrar a contagem regressiva no cartão do Painel (computador) e na linha de resumo (celular). O navegador calcula os minutos a partir do horário do servidor, não do relógio do computador. Ativar, desativar e mudar o tempo é feito no computador e vale na hora para os dois administradores.                                                                |
| DES-03 | Só desligar com certeza de que não há ninguém: log legível, contêiner saudável e nenhum backup em andamento. Na dúvida (log ilegível, jogo travado, sem contato com o controller, gravações bloqueadas ou estado inesperado), não desligar, mostrar "Em espera" com o motivo no cartão e registrar a dúvida na Atividade (uma linha por dúvida, não por rodada). |
| DES-04 | Registrar o desligamento na Atividade com o autor "Sistema" ("desligou o servidor por inatividade"), e cada mudança da configuração com quem a fez.                                                                                                                                                                                                              |
| DES-05 | Não agir durante a janela do backup diário: de 15 minutos antes das 03:00 (horário de Brasília) até 2 horas depois, ou até o backup do dia terminar, o que vier primeiro. A janela é uma espera esperada, não uma dúvida: não vira linha na Atividade, e a contagem recomeça do zero quando ela termina.                                                         |

### 6.7 Backups e log do servidor (F3)

| ID     | Requisito                                                                                                                                                                                                                                                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BKP-01 | Lista de backups com data, tamanho e situação.                                                                                                                                                                                                                                                                                                       |
| BKP-02 | Log do servidor em tempo real, somente leitura, com as ações pausar e copiar.                                                                                                                                                                                                                                                                        |
| BKP-03 | Ação "Criar backup agora" (o script de backup roda no servidor, fora dos contêineres do dashboard: a forma segura de acioná-lo, um arquivo de pedido em `run/` que a VPS consome, está no [ADR-0016](adr/0016-manual-backup-request.md); entregue no épico E15; a instalação e a validação na VPS ficam com a mantenedora, tarefas E15-02 e E15-07). |
| BKP-04 | Histórico de jogadores: quem entrou e quando. Entra no produto, guardando só o nome no jogo e os horários de entrada e saída, por 90 dias, numa tela só do computador aberta por um link na lista de jogadores do Painel; nunca IP, identificador da Steam nem posição ([ADR-0017](adr/0017-player-history.md); entregue no épico E15).              |

**Entregues (épico E14):** BKP-01 e BKP-02. Decisões que valem daqui em diante:

- **De onde vem a lista (BKP-01).** O script de backup grava um histórico, uma linha por execução, em
  `backup-history.jsonl` ao lado do `backup-result.json`; a API lê só esses dois arquivos e nunca o
  repositório do restic (ler o restic exigiria a senha dele dentro do contêiner da API). O formato
  está em [`runbook/backup-integration.md`](runbook/backup-integration.md).
- **O que a lista mostra.** As execuções dos últimos 30 dias, no máximo 60, da mais recente para a
  mais antiga: data, tamanho (o que o script anotou ao terminar, sem consultar o restic) e
  situação (em andamento, concluído, falhou com o motivo, não executado, removido pela retenção).
  A lista e o alerta de falha do Painel saem da mesma fonte, então nunca se contradizem. Sem o
  histórico (script antigo), a tela mostra ao menos o último resultado e avisa.
- **Só o que a API sabe.** A tela diz "Automático todo dia às 03:00" e o disco do servidor; não diz
  quantos backups o restic guarda nem quanto o repositório ocupa.
- **Log próprio (BKP-02).** O log ao vivo tem um fluxo SSE dedicado (`GET /api/server/log`), aberto
  só enquanto a tela Log está aberta, para o volume do log não disputar o canal de estado que todas
  as telas usam. No máximo 2 fluxos ao mesmo tempo (o controller aceita 4 e o supervisor usa um).
- **Dados sensíveis.** Toda linha passa por um filtro na API antes de sair: senhas, endereços IP
  (com ou sem porta) e identificadores da Steam (SteamID64) viram `[oculto]`; nomes de jogadores
  ficam. O que o navegador recebe, e o que "Copiar" leva, já está filtrado.
- **Somente leitura, com uma exceção.** Nenhuma das duas telas restaura ou exclui backups. A tela
  Backups cria um backup na hora (BKP-03, entregue na E15): o botão pede o backup por um arquivo em
  `run/` que a VPS consome ([ADR-0016](adr/0016-manual-backup-request.md)), só com o servidor
  desligado, um pedido por vez e no mínimo 1 hora entre pedidos; o pedido e o resultado vão para a
  Atividade com o autor.
- **Histórico de jogadores (BKP-04).** Quem entrou e quando, na tela `/players/history`, só do
  computador, aberta pelo link "Ver histórico" do cartão de jogadores do Painel (sem item no menu;
  [ADR-0017](adr/0017-player-history.md)). Guarda só o nome no jogo e os horários de entrada e de
  saída, por 90 dias, e nunca o IP, o identificador da Steam nem a posição. Os dados vêm dos eventos
  do `*_user.txt` (o mesmo leitor dos jogadores online, sem RCON), a partir do dia em que o histórico
  foi ligado: o passado do arquivo não é importado. Visita sem saída no log (queda do jogo) termina
  quando o jogo liga de novo ou é visto parado. A tela mostra as visitas por dia, "online agora" para
  quem está jogando, 7, 30 ou 90 dias, e diz quanto tempo guarda.

## 7. Regras de funcionamento

### 7.1 Quando as alterações passam a valer

O jogo lê as configurações ao iniciar e reescreve o `district.ini` ao encerrar. Por isso:

- **Servidor desligado:** o dashboard grava na hora, depois de fazer uma cópia do arquivo. A mensagem padrão é: "As mudanças valem na próxima vez que o servidor ligar."
- **Servidor ligado:** o dashboard **não grava nenhum arquivo**. As mudanças ficam pendentes e são aplicadas depois que o jogo salva e encerra, ao desligar ou reiniciar.
- Como o servidor fica desligado a maior parte do tempo, o caso mais comum é a gravação imediata.

### 7.2 Pendências e edição simultânea

- Cada pendência mostra quem a criou.
- Se o outro usuário já tiver pendências, o dashboard avisa e impede que uma mudança sobrescreva a outra sem que isso fique visível.
- Cada pendência pode ser descartada uma a uma, e também existe a ação "Descartar todas". O descarte fica registrado na Atividade.
- Voltar a uma versão anterior de um arquivo já gravado é feito por SSH, exceto pela ação de recuperação descrita na seção 6.2.3.

### 7.3 Escrita no `district.ini`

- O dashboard altera **somente** as linhas `Mods=`, `WorkshopItems=` e `Map=`. Todo o resto do arquivo é preservado sem nenhuma mudança.
- Na hora de aplicar, o arquivo atual é **lido de novo** e só essas três linhas são trocadas. Uma cópia antiga nunca é regravada por cima, para não desfazer alterações feitas diretamente na VPS.
- O mapa de um mod entra **antes** de `Muldraugh, KY` na linha `Map=`.
- Um mod entra na linha `Mods=` **depois** das dependências dele.
- O dashboard lê o arquivo inteiro para trocar essas linhas, mas não exibe, não guarda e não registra nenhum outro valor, em especial as senhas.
- `ResetID` e `ServerPlayerID` nunca são alterados.

### 7.4 Ciclo de reinício

1. Parar o jogo de forma controlada, com até 2 minutos para salvar o mundo.
2. Copiar os arquivos de configuração atuais.
3. Aplicar as pendências.
4. Ligar o servidor e acompanhar o log.
5. Conferir se cada mod novo carregou e avisar se algum não carregou.

### 7.5 Coordenação com o backup diário

O backup diário do mundo roda às 03:00 (horário de Brasília). Durante esse período, ligar, desligar, reiniciar e gravar arquivos ficam bloqueados, e o Painel mostra "Backup em andamento". O controle usa uma **trava compartilhada** entre o dashboard e o script de backup (seção 13). O desligamento automático também respeita essa janela.

### 7.6 Cópias e validação

- Antes de cada gravação, o dashboard faz uma cópia do arquivo e mantém as 20 mais recentes (valor proposto).
- Todo valor é validado antes de gravar: tipo, mínimo, máximo e existência da opção na lista.

### 7.7 Servidor ligado fora do dashboard

O contêiner do jogo usa a política de reinício `unless-stopped`: o Docker o religa sozinho se o jogo cair ou se a VPS reiniciar. O servidor também pode ser ligado diretamente na VPS. Por isso:

1. As pendências são aplicadas **antes de qualquer "Ligar"** feito pelo dashboard.
2. Se o servidor ligar fora do dashboard com pendências, o Painel mostra o alerta "Pendências não aplicadas" e oferece "Reiniciar para aplicar".

## 8. Interface

### 8.1 Telas

| Tela        | Conteúdo                                                                         | Fase |
| ----------- | -------------------------------------------------------------------------------- | ---- |
| Login e 2FA | Login, verificação do 2FA e primeiro acesso.                                     | F1   |
| Painel      | Tela inicial: estado, métricas, jogadores online, alertas e controle de energia. | F1   |
| Mods        | Abas Instalados e Workshop.                                                      | F1   |
| Atividade   | Registro de ações e eventos de segurança.                                        | F1   |
| Conta       | Senha, 2FA e sessões.                                                            | F1   |
| Mundo       | Configurações do `SandboxVars.lua`.                                              | F2   |
| Backups     | Lista de backups (entregue no épico E14).                                        | F3   |
| Histórico   | Sessões dos jogadores, por dia (sub-rota do Painel, sem item no menu; BKP-04).   | F3   |
| Log         | Log do servidor em tempo real (entregue no épico E14).                           | F3   |

A identidade visual é definida em uma especificação de design separada. O tema é escuro.

### 8.2 Computador e celular

O uso principal é no computador. No celular, o acesso é limitado de propósito.

| Dispositivo                                                              | Funcionalidades                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Computador (768 px ou mais, incluindo tablets e celulares na horizontal) | Todas.                                                                           |
| Celular (até 767 px)                                                     | Login com 2FA, Painel (estado, jogadores, métricas e alertas), ligar e desligar. |

No celular, as áreas exclusivas do computador não aparecem no menu. Quem abrir o endereço de uma delas vê a mensagem "Esta área só está disponível no computador". Reiniciar também fica restrito ao computador. A barra de ações não cobre o conteúdo em nenhum dos dois formatos.

## 9. Requisitos não funcionais

| Categoria       | Meta                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desempenho      | O Painel carrega em até 2 s numa conexão 4G. O estado do servidor é atualizado em até 5 s. A gravação de uma opção, com o servidor desligado, é confirmada em até 2 s. |
| Compatibilidade | No computador: as duas versões mais recentes de Chrome, Firefox, Safari e Edge. No celular: Chrome e Safari.                                                           |
| Acessibilidade  | Contraste WCAG AA medido (4,5:1 para texto), foco visível e navegação completa por teclado, com verificação automática no CI.                                          |
| Disponibilidade | O dashboard é independente do jogo e continua no ar se o jogo cair.                                                                                                    |

## 10. Segurança

- HTTPS obrigatório; cookies `Secure` e `HttpOnly`; proteção contra CSRF.
- Senhas com hash argon2; 2FA obrigatório.
- Limite de tentativas e bloqueio temporário no login e no código de 2FA.
- Um código TOTP já usado não é aceito de novo.
- Cabeçalhos de segurança no proxy: HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy` e `frame-ancestors 'none'`.
- Nenhuma senha do servidor de jogo é exibida, armazenada ou registrada (seção 7.3).
- Nenhum segredo, IP ou hostname no repositório. Os segredos ficam em variáveis de ambiente no servidor.
- Atualização automática de dependências (Dependabot ou Renovate). As atualizações também passam pelo CI.
- Busca automática de segredos vazados no CI (gitleaks).
- Só o proxy reverso publica portas. A API e o controller ficam restritos à rede interna do Docker (seção 11.6).
- O acesso ao Docker se limita a uma lista fixa de operações num único contêiner (seção 11.4).

## 11. Arquitetura

### 11.1 Visão geral

O sistema tem duas partes:

- **Frontend:** a interface que roda no navegador.
- **Backend:** os serviços que rodam na VPS e executam o trabalho de fato. São dois: a **API** (seção 11.3) e o **controller** (seção 11.4).

Na frente de tudo fica o **Caddy**, um proxy reverso que recebe as conexões HTTPS, entrega os arquivos do frontend e encaminha as requisições para a API.

```
Navegador (computador ou celular)
   │ HTTPS
Caddy ─────── proxy reverso; serve o frontend; único componente que publica as portas 80 e 443
   │ rede interna do Docker
API ───────── backend principal: autenticação, regras de negócio, configurações, banco de dados
   │ rede interna, operações fixas
Controller ── backend auxiliar: único componente com acesso ao Docker
   │
Contêiner do jogo (district-zero)
```

Cada componente roda no seu próprio contêiner, separado do contêiner do jogo.

### 11.2 Frontend

| Item                      | Escolha                                                                         |
| ------------------------- | ------------------------------------------------------------------------------- |
| Base                      | Vite + React + TypeScript                                                       |
| Comunicação com o backend | Requisições HTTP à API; atualizações em tempo real por Server-Sent Events (SSE) |
| Validação                 | Zod, com os mesmos esquemas usados pela API                                     |
| Hospedagem                | Arquivos estáticos servidos pelo Caddy                                          |
| Biblioteca de componentes | Em aberto (seção 16)                                                            |

### 11.3 Backend: API

A API concentra a lógica do produto. Responsabilidades:

- autenticação, 2FA, sessões e limite de tentativas;
- regras de negócio: pendências, trava com o backup, validação de valores e proteções de mods;
- leitura e escrita do `district.ini` (só as três linhas da seção 7.3) e do `SandboxVars.lua`;
- integração com a Steam Web API (busca na Workshop, Mod IDs e dependências);
- leitura dos logs do jogo (jogadores online, progresso da inicialização e carregamento dos mods);
- coleta e armazenamento das amostras de métricas usadas nos gráficos;
- registro de atividade;
- envio do estado e das métricas ao frontend em tempo real (SSE);
- desligamento automático (F2).

| Item                  | Escolha                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Linguagem e runtime   | Node.js (LTS) + TypeScript                                                                        |
| Servidor HTTP         | Fastify                                                                                           |
| Validação e contratos | Zod, compartilhado com o frontend                                                                 |
| Banco de dados        | SQLite: usuários, 2FA, sessões, atividade e amostras de métricas (biblioteca de acesso em aberto) |
| Autenticação          | Sessão em cookie `HttpOnly`, senha com argon2 e TOTP; passkey como evolução futura                |
| Tempo real            | Server-Sent Events (SSE)                                                                          |
| Configurações         | Leitor e gravador próprios de Lua e `.ini`, cobertos por testes com arquivos de exemplo           |
| Segredos              | Chave da Steam e segredo do controller em variáveis de ambiente                                   |

A API não acessa o Docker diretamente. Para ligar, desligar, reiniciar ou consultar o contêiner do jogo, ela chama o controller.

### 11.4 Backend: controller

Os proxies comuns do socket do Docker filtram por tipo de operação, não por contêiner. Por isso, o acesso ao Docker fica num serviço próprio e mínimo, o controller. Ele não tem interface, roda só na rede interna e executa apenas estas operações no contêiner `district-zero`:

- consultar o estado e as estatísticas;
- ligar;
- desligar com tempo de espera para salvar o mundo;
- reiniciar;
- ler o log do contêiner.

Qualquer outra operação é recusada. A API se autentica no controller com um segredo compartilhado e **não** monta o socket do Docker. O controller também é escrito em Node.js + TypeScript.

### 11.5 Acesso ao disco

Pastas do servidor de jogo que a API enxerga:

| Caminho          | Acesso            | Uso                                                                                                                                                                                                                                                                                |
| ---------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zomboid/Server` | Leitura e escrita | `district.ini` e `SandboxVars.lua`                                                                                                                                                                                                                                                 |
| `zomboid/Logs`   | Leitura           | Entrada e saída de jogadores                                                                                                                                                                                                                                                       |
| `game/steamapps` | Leitura           | Versão instalada do jogo (`appmanifest_380870.acf`) e conteúdo da Workshop (`workshop/content/108600`: `mod.info` e mapas dos mods). A pasta inteira é montada porque o SteamCMD substitui o arquivo ao atualizar; a Workshop não tem montagem própria, porque o acesso é o mesmo. |

A pasta `zomboid/` inteira, que inclui os saves e o banco de contas do jogo, **nunca** é montada.

### 11.6 Rede e firewall

- Só o Caddy publica portas (80 e 443). A API e o controller não publicam nenhuma e só são alcançáveis pela rede interna do Docker.
- O Docker ignora o firewall do sistema (UFW) nas portas publicadas. A proteção efetiva fica no firewall de rede do provedor da VPS, onde as portas 80 e 443 precisam ser liberadas.

### 11.7 Estrutura do código

Monorepo com workspaces:

| Pasta             | Conteúdo                                                     |
| ----------------- | ------------------------------------------------------------ |
| `apps/web`        | Frontend                                                     |
| `apps/api`        | API                                                          |
| `apps/controller` | Controller                                                   |
| `packages/shared` | Esquemas Zod e tipos compartilhados entre frontend e backend |

## 12. Qualidade e entrega

- **Gerenciador de pacotes:** Yarn 4 com workspaces e `nodeLinker: node-modules` (compatível com Vite, Vitest e Fastify). A versão do Yarn fica no próprio repositório (`yarn set version`, `.yarn/releases`, `yarnPath`) e não depende do Corepack, que deixou de vir com o Node a partir da versão 25. A versão do Node é fixada em `.nvmrc` e `engines`.
- **Em cada pull request:** `yarn install --immutable`, lint, typecheck, testes (Vitest), build e busca de segredos (gitleaks).
- **Branches `main` e `develop` protegidas:** sem push direto nem forçado, sem exceções. Todo trabalho, inclusive documentação, entra por PR na `develop`; a `main` só recebe o PR de release vindo da `develop` (ADR-0012).
- **Antes do commit:** um hook local roda lint, typecheck e testes para encontrar erros cedo.
- **Publicação:** manual, só a partir de uma tag da `main` aprovada, por um comando na VPS (`git checkout vX.Y.Z` e `docker compose up -d --build`) ou por um workflow acionado à mão. Não há deploy automático a cada merge, porque ele exigiria uma credencial do GitHub na VPS.
- **Testes prioritários:** leitor e gravador de `.ini` e de `SandboxVars.lua`; regras de pendência e de trava; lista de operações do controller; testes das telas com a API simulada. Os testes de ponta a ponta com Playwright ficam para a F3 (ADR-0013); até lá, o caminho completo é conferido na janela de validação no servidor real (ADR-0010).
- **Validação antes do uso real:** toda funcionalidade que grava arquivos é testada num contêiner de teste antes de operar no servidor real. Na Fase 1, a primeira gravação real é a instalação ou a remoção de um mod, feita com um backup recente disponível.

## 13. Dependências de infraestrutura

Mudanças no servidor que a implementação exige. Cada uma é feita na hora da implantação, com aprovação prévia.

1. **Trava compartilhada** entre o dashboard e o script de backup, num diretório visível para os dois (proposta: `/srv/district-zero/run/`).
2. **Registro do resultado do backup:** o script de backup grava o resultado de cada execução (data, sucesso ou falha e motivo) num local que o dashboard consegue ler, para alimentar o alerta da seção 6.2.4.
3. **Banco do dashboard no backup:** uma cópia consistente com `sqlite3 .backup` antes do envio pelo restic, porque copiar o arquivo com a aplicação rodando pode gerar uma cópia corrompida. As amostras de métricas têm retenção definida (proposta: 30 dias de detalhe).
4. **Chave da Steam Web API:** criada numa conta Steam e guardada no arquivo `.env` do servidor, nunca no Git.
5. **Contêineres** do Caddy, da API e do controller, com os volumes da seção 11.5.
6. **Portas 80 e 443** liberadas no firewall de rede do provedor.
7. **Contas do dashboard** criadas por comando administrativo.
8. (Opcional) Desativar a coleta de métricas por cron que já existe quando o dashboard passar a coletar os mesmos dados.

## 14. Fases de entrega

| Fase            | Escopo                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **F1 · MVP**    | Autenticação e conta; Painel com estado, métricas, jogadores online e alertas; controle de energia; mods (Instalados e Workshop); gravação de `Mods=`, `WorkshopItems=` e `Map=`; pendências; trava com o backup; registro de atividade; layout para celular. |
| **F2 · Mundo**  | Tela Mundo com todas as opções do `SandboxVars.lua`; desligamento automático; aviso de atualização dos mods (MOD-08).                                                                                                                                         |
| **F3 · Extras** | Lista de backups; log do servidor em tempo real; "Criar backup agora" e histórico de jogadores (épico E15).                                                                                                                                                   |

## 15. Critérios de aceite do MVP

1. Os usuários (Administrador e Operador) entram com senha e 2FA; tentativas repetidas com erro causam bloqueio temporário.
2. O primeiro acesso funciona de ponta a ponta: senha temporária, troca de senha, QR code e confirmação do código.
3. O comando administrativo redefine a senha e o 2FA de um administrador, que refaz o primeiro acesso no login seguinte.
4. Ligar e desligar funcionam e mostram o estado correto, incluindo "Atualizando" e "Falhou ao ligar".
5. Desligar com jogadores online mostra a confirmação com a lista de jogadores.
6. Instalar um mod com o servidor desligado grava na hora e vale na próxima inicialização. Com o servidor ligado, a mudança fica pendente e é aplicada depois que o jogo encerra.
7. Nenhum arquivo é gravado com o servidor ligado.
8. A gravação relê o `district.ini` e altera só as linhas `Mods=`, `WorkshopItems=` e `Map=`.
9. A remoção de um mod que fornece o mapa em uso é bloqueada. A remoção de qualquer outro mod mostra o aviso e faz a cópia antes.
10. Depois de um reinício pelo dashboard, o mundo continua intacto e a cópia do arquivo existe.
11. Se o servidor ligar fora do dashboard com pendências, o Painel mostra o aviso e oferece aplicá-las.
12. Uma falha do backup aparece como alerta no Painel e segue as regras de exibição da seção 6.2.4.
13. Toda ação aparece na Atividade com o autor ("Sistema" nas ações automáticas).
14. No celular, o Painel mostra o estado e permite ligar e desligar sem cobrir o conteúdo; as outras áreas informam que só abrem no computador.
15. Nenhum pull request entra na `main` com falha de lint, typecheck, testes ou build.
16. As metas da seção 9 são atingidas.

## 16. Questões em aberto

| #   | Questão                                                                           | Proposta                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Proxy reverso exclusivo do dashboard ou compartilhado com outros serviços da VPS. | Caddy próprio no compose do dashboard; unificar depois, se fizer sentido.                                                                                                                                                 |
| 2   | Licença do repositório público.                                                   | Decidido: MIT. Fontes e ícones só com licença livre.                                                                                                                                                                      |
| 3   | Tempos limite do estado "Falhou ao ligar".                                        | Decidido: 10 minutos sem download; 30 minutos com download em andamento, contados do início da tentativa (seção 6.2.3).                                                                                                   |
| 4   | Como detectar uma nova versão do jogo.                                            | Decidido ([ADR-0014](adr/0014-game-update-detection.md)): comparar o `buildid` do `appmanifest` instalado com o do mesmo branch em `api.steamcmd.net`, consultado a cada 6 h; se a fonte falhar, o alerta só não aparece. |
| 5   | Como acionar "Criar backup agora" com segurança (F3).                             | Decidido ([ADR-0016](adr/0016-manual-backup-request.md)): arquivo de pedido em `run/` que a VPS consome.                                                                                                                  |
| 6   | Fase da ação "Verificar atualizações" dos mods.                                   | Decidido: F2, como aviso automático (sem botão). O SteamCMD já atualiza os mods a cada inicialização; o MVP não precisa dele.                                                                                             |
| 7   | Biblioteca de componentes da interface.                                           | Decidido: shadcn/ui + Tailwind (ADR-0011).                                                                                                                                                                                |
| 8   | Biblioteca de acesso ao SQLite.                                                   | A definir.                                                                                                                                                                                                                |
| 9   | Prazos de retenção: IP na Atividade, cópias de arquivo e amostras de métricas.    | 90 dias, 20 cópias e 30 dias (agregados por minuto; as amostras brutas ficam 24 h), respectivamente. O histórico de jogadores (BKP-04) também fica 90 dias.                                                               |
| 10  | Manter a política `unless-stopped` no contêiner do jogo.                          | Manter.                                                                                                                                                                                                                   |
| 11  | Domínio do dashboard.                                                             | Definir antes da publicação.                                                                                                                                                                                              |

## Apêndice A · Glossário

| Termo             | Significado                                                                            |
| ----------------- | -------------------------------------------------------------------------------------- |
| `district.ini`    | Configurações gerais do servidor (rede, senhas, vagas e lista de mods).                |
| `SandboxVars.lua` | Configurações do mundo (zumbis, loot, clima, tempo e opções de mods).                  |
| Workshop ID       | Identificador numérico de um item na Steam Workshop.                                   |
| Mod ID            | Identificador interno do mod no jogo; um item da Workshop pode ter mais de um.         |
| `mod.info`        | Arquivo de metadados de cada mod, incluindo as dependências (`require=`).              |
| Pendência         | Mudança feita no dashboard que ainda não foi gravada porque o servidor estava ligado.  |
| SteamCMD          | Ferramenta da Steam que baixa e atualiza o jogo e os mods antes de cada inicialização. |
| Controller        | Serviço interno do dashboard com acesso restrito ao Docker.                            |
| Trava             | Arquivo de bloqueio que impede ações do dashboard durante o backup diário.             |

## Apêndice B · Referências

Em `docs/referencia/`:

- `district_SandboxVars.lua`: amostra do arquivo real de configurações do mundo. Não vai para o repositório público.
- `mapa-de-configs.csv` e `catalogo-por-categoria.md`: catálogo das 330 opções (85 listas, 66 sim ou não, 68 inteiros, 100 decimais e 11 textos; 33 sem comentário, quase todas de mods; 16 alteradas em relação ao padrão).
- `gerar-mapa.py` e `gerar-catalogo-md.py`: protótipos do leitor que gera o catálogo.
