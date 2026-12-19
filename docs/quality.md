# Qualidade: metas da §9 do PRD, como são medidas e os resultados

Este documento registra, para cada meta de desempenho, compatibilidade e acessibilidade da §9 do
[PRD](prd-dashboard.md), **como** ela é verificada, **onde**, e o **resultado** com data e versão.
Quem for medir de novo segue os roteiros daqui, para que duas medições sejam comparáveis. O PR de
release aponta para este arquivo; ele é atualizado a cada release.

Origem: issue #118 (E11-07), [ADR-0007](adr/0007-frontend-spa-architecture.md) e
[ADR-0013](adr/0013-defer-e2e-tests.md) (sem testes E2E por enquanto: o que precisa de navegador
é medido ou conferido à mão).

## 1. O que o CI já verifica (sem navegador)

| Meta                                  | Verificação                                                                                                                                                   | Onde fica                                    | Limite                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| Estado do servidor na tela em até 5 s | A API com o simulador, relógio real: uma mudança de estado chega em `/api/events`                                                                             | `apps/api/src/app/performance-goals.test.ts` | 4,5 s (o meio segundo que sobra é da tela desenhar)            |
| Gravação confirmada em até 2 s        | A API com o simulador, servidor desligado, relógio real: `POST /api/mods` (instalar um mod) responde com sucesso                                              | `apps/api/src/app/performance-goals.test.ts` | 1,5 s (o meio segundo que sobra é da tela desenhar)            |
| Gravação do Mundo em até 2 s          | A API com o simulador, servidor desligado, relógio real: `POST /api/world/changes` com 1 e com 20 opções, num `SandboxVars.lua` de 330 opções gerado no teste | `apps/api/src/app/performance-goals.test.ts` | 1,5 s para cada pedido (o mesmo orçamento da linha acima)      |
| Painel em até 2 s no 4G               | Orçamento do JavaScript que a rota `/` carrega (entrada, rota e página do Painel), em gzip                                                                    | `apps/web/test/bundle-size.test.ts`          | 225 KB (medido 217,1 KB em 2026-12-15; 203,9 KB em 2026-12-08) |
| Acessibilidade (WCAG 2.x A e AA)      | `vitest-axe` em todas as rotas, no computador e no celular; um teste falha se uma rota nova ficar sem verificação                                             | `apps/web/src/app/a11y-routes.test.tsx`      | sem violações                                                  |
| Contraste de cores                    | O `jsdom` não calcula cores: o teste dos pares de tokens cobre o contraste                                                                                    | `apps/web/src/shared/ui/theme.test.ts`       | pares do Specs                                                 |
| Marca de carregamento                 | O Painel marca `dz:panel-ready` quando o estado do servidor aparece pela primeira vez                                                                         | `apps/web/src/shared/utils/performance.ts`   | usada na medição da seção 2                                    |

O orçamento do bundle sobe só por decisão explícita: quem fizer o JavaScript crescer troca o número
no mesmo PR e explica o motivo. O limite de 225 KB já estava abaixo de "medido mais 10%" (239 KB)
quando a #118 foi fechada, e foi mantido de propósito: a folga é de 3,7%, e a próxima funcionalidade
que encostar nele precisa de uma decisão.

Os testes de tempo usam o relógio real e esperas por condição (nada de `vi.useFakeTimers`).
Se um deles ficar instável no CI, registre e investigue a causa; não suba o limite sem decisão.

## 2. Painel em até 2 s no 4G (manual, Lighthouse)

**Métrica:** tempo do início da navegação até a marca `dz:panel-ready` (o estado do servidor
aparece no Painel). O Lighthouse mostra a marca em "User Timing marks and measures".

**Condições (sempre as mesmas):**

- sessão já iniciada, cache vazio, janela anônima, sem extensões;
- Lighthouse no modo "Navigation" (Navegação), tela de computador e depois de celular;
- limitação de rede "4G lento": 150 ms de latência e 1,6 Mbps de download; CPU 4 vezes mais lenta;
- o build de produção servido pelo Caddy (é ele quem comprime, usa HTTP/2 e guarda em cache).

**Roteiro:**

1. Suba o compose com o simulador: `docker compose -f deploy/compose.yaml -f deploy/compose.sim.yaml up --build`.
2. Abra `https://dz.localhost` numa janela anônima do Chrome e entre com um usuário criado pela CLI.
3. Abra as ferramentas do desenvolvedor, aba Lighthouse; marque só "Performance"; escolha o
   dispositivo; em "Throttling" use o perfil de 4G lento e CPU 4x mais lenta; rode "Analyze".
4. Em "Trace" ou nos "User Timing", leia `dz:panel-ready`. Repita 5 vezes e registre a **mediana**.
5. Anote a versão do Chrome, do dashboard (commit ou tag) e o ambiente.
6. A segunda visita (arquivos em cache) é registrada só como referência.
7. Repita em produção, na janela de validação (#117), com os aparelhos reais.

Se o resultado oscilar, registre a oscilação e aumente o número de execuções; a meta (2 s) não muda.

| Ambiente                      | Aparelho e navegador | Mediana de 5                   | Segunda visita | Data | Versão |
| ----------------------------- | -------------------- | ------------------------------ | -------------- | ---- | ------ |
| Compose local com o simulador | Chrome (computador)  | a medir                        | a medir        |      |        |
| Compose local com o simulador | Chrome, modo celular | a medir                        | a medir        |      |        |
| Produção                      | Aparelhos reais      | a medir na janela de validação |                |      |        |

## 3. Navegadores e aparelhos (manual)

**Meta (§9):** no computador, as duas versões mais recentes de Chrome, Firefox, Safari e Edge; no
celular, Chrome e Safari. O alvo do build é o padrão do Vite 8 (`baseline-widely-available`):
Chrome e Edge 111, Firefox 114 e Safari 16.4 (iOS 16.4), todos mais antigos que as versões da meta.
Os recursos de CSS do Tailwind v4 exigem versões desse nível ou mais novas.

**Roteiro, para cada navegador:**

1. Abrir o login e entrar (com a verificação em duas etapas, se estiver ligada).
2. Abrir o Painel: o estado, as etapas, os jogadores e as métricas aparecem; o selo e a frase
   conferem com o design.
3. Fazer uma ação: Ligar e, depois, Desligar (com e sem jogadores online, no simulador).
4. Conferir o layout: no celular, o rodapé fixo não cobre o último elemento (role até o fim) e os
   botões têm pelo menos 44 x 44 px; girar para 768 px ou mais troca para o layout de computador.
5. Abrir o console: nenhum erro e nenhuma violação de CSP.
6. Conferir o log completo de uma falha ao ligar (cenário `hang` do simulador) numa aba nova.

| Navegador            | Onde                                    | Resultado  | Data | Versão |
| -------------------- | --------------------------------------- | ---------- | ---- | ------ |
| Chrome (computador)  | Compose local                           | a conferir |      |        |
| Edge (computador)    | Compose local                           | a conferir |      |        |
| Firefox (computador) | Compose local                           | a conferir |      |        |
| Safari (computador)  | Janela de validação (precisa de um Mac) | a conferir |      |        |
| Chrome (Android)     | Janela de validação, aparelho real      | a conferir |      |        |
| Safari (iPhone)      | Janela de validação, aparelho real      | a conferir |      |        |

## 4. Acessibilidade: o que o `vitest-axe` não cobre (manual)

- **Auditoria do Lighthouse** (categoria "Accessibility") no Painel, no login e na Conta: sem
  achados de contraste nem de nomes acessíveis.
- **Passada só com o teclado** por todas as telas: a ordem do Tab faz sentido, o foco é sempre
  visível (o `jsdom` não calcula estilos), diálogos e folhas prendem e devolvem o foco, Esc fecha.
- **Zoom de 200%** e largura de 320 px: nada fica cortado nem atrás do rodapé fixo do celular.
- **Leitor de tela** (NVDA no Windows, VoiceOver no iPhone): o estado do servidor é anunciado ao
  mudar, e só ao mudar.

| Verificação              | Onde                | Resultado  | Data | Versão |
| ------------------------ | ------------------- | ---------- | ---- | ------ |
| Auditoria do Lighthouse  | Compose local       | a conferir |      |        |
| Passada só com o teclado | Compose local       | a conferir |      |        |
| Zoom de 200% e 320 px    | Compose local       | a conferir |      |        |
| Leitor de tela           | Janela de validação | a conferir |      |        |

## 5. Checklist da janela de validação (#117)

O que falta medir à mão, na ordem em que rende mais. Ao terminar cada item, preencha a linha
correspondente nas tabelas das seções 2, 3 e 4, com data e versão.

- [ ] Lighthouse 4G lento, Painel, computador, pelo compose local: mediana de 5 (seção 2).
- [ ] Lighthouse 4G lento, Painel, modo celular, pelo compose local: mediana de 5 (seção 2).
- [ ] O mesmo em produção, no aparelho real (seção 2).
- [ ] Roteiro de navegadores: Chrome, Edge e Firefox no computador (seção 3).
- [ ] Roteiro de navegadores: Safari no Mac, Chrome no Android e Safari no iPhone (seção 3).
- [ ] Auditoria de acessibilidade do Lighthouse no Painel, no login e na Conta (seção 4).
- [ ] Passada só com o teclado, zoom de 200% e 320 px (seção 4).
- [ ] Leitor de tela no Windows (NVDA) e no iPhone (VoiceOver) (seção 4).
- [ ] Telas Backups e Log: roteiro da seção 6, com o simulador e depois com o backup real.
- [ ] Criar backup agora: roteiro da seção 6 (BKP-03), com o simulador e depois, na janela de validação (E15-07), com o backup real.
- [ ] Histórico de jogadores: roteiro da seção 8 (BKP-04), com o simulador e depois com o jogo real.

Um resultado fora da meta vira uma issue de bug ligada à tela dona, e não uma mudança de meta.

## 6. Conferência manual: telas Backups e Log (épico E14)

O que só o navegador mostra (ADR-0013: sem E2E por enquanto). Rode com o simulador (`yarn dev`
na raiz, ou o compose local) e, depois que a mantenedora aplicar o `history.sh` na VPS (#316), repita
os passos 1 a 4 com o backup real. Para provar a lista com falha e a em andamento sem a VPS, escreva
arquivos sintéticos em `<pasta-run>` (os exemplos de `apps/api/test/fixtures/backup/` servem: copie
`failure-restic_failed.json` ou `running.json` para `backup-result.json`, e um de `history/` para
`backup-history.jsonl`).

**Backups (BKP-01)**

1. Lista com sucesso e falha: a mais nova no topo; datas como "Hoje, 03:00" e "Ontem, 03:00" no
   horário de Brasília; tamanho em GB; situação com ícone e texto (não só cor); a falha de hoje tem o
   aviso no topo com o motivo em português e o mesmo motivo no alerta do Painel.
2. Backup em andamento: a linha de hoje diz "Em andamento"; ao terminar (troque o
   `backup-result.json` para `success`), a tela muda sozinha em até 30 s, sem recarregar.
3. Histórico ausente (apague o `backup-history.jsonl`): a tela mostra o último resultado e o aviso
   "O histórico completo começa depois da próxima execução do backup".
4. Linha removida pela retenção (`removed: true`): "Removido pela retenção", sem tamanho.
5. Não há botão de restaurar nem de excluir. No celular, a rota mostra o aviso de só computador.

**Criar backup agora (BKP-03, ADR-0016)**

Com o simulador (`yarn dev`), o pedido toca o próprio "backup": a API grava o `backup-result.json`
como o script gravaria (em andamento e, uns 4 s depois, sucesso). Na VPS (depois da E15-02) o
pedido é um arquivo `backup-request` em `<pasta-run>` que o envoltório consome.

- a. Servidor desligado e intervalo cumprido: o botão "Criar backup agora" abre a confirmação
  ("O backup leva alguns minutos e o servidor precisa estar desligado"); cancelar não pede nada;
  confirmar mostra o aviso de pedido feito e a linha "Em andamento" com origem "Manual".
- b. Ao terminar, a linha vira "Concluído" sozinha, e a Atividade tem "pediu um backup agora" e o
  resultado, os dois com o nome de quem pediu.
- c. Servidor ligado: o botão fica desativado e o texto diz "Desligue o servidor para criar um
  backup." Ligue de novo e, com ele desligado, o botão volta em até 15 s.
- d. Logo depois de um pedido: o botão fica desativado e diz a hora em que volta (intervalo de
  1 hora). Na VPS, sem o envoltório instalado, o pedido fica "Aguardando o início do backup" e,
  passados 10 minutos, vira "pediu um backup que o servidor não chegou a iniciar" na Atividade.
- e. Com um pedido esperando, "Ligar" o servidor é recusado com a mensagem de backup em andamento.
- f. Duas abas: pedir numa e ver o pedido pendente na outra (a lista é lida de novo sozinha).
- g. Falha do backup pedido (troque o `backup-result.json` para `failure`): a faixa de falha da tela,
  o alerta do Painel e a Atividade, com o autor do pedido.
- h. Teclado e leitor de tela: o diálogo prende o foco e o devolve ao botão; o motivo da recusa é
  lido junto com o botão.

O teste de integração `apps/api/test/integration/backup-now-flow.test.ts` cobre o caminho (pedido,
andamento, resultado, Atividade com o autor, falha, duas pessoas ao mesmo tempo e as recusas); este
roteiro cobre o que só o navegador mostra.

**Log (BKP-02)**

6. Log ao vivo: ao abrir, chegam as últimas linhas e, com o servidor ligado, as novas em poucos
   segundos; INFO, WARN e ERROR escritos, não só coloridos.
7. Pausar e retomar: ao pausar, a tela para; o botão conta as linhas novas; ao retomar, nenhuma se
   perdeu.
8. Copiar sem dado sensível: com o filtro "Erros" ligado, colar o trecho num editor: só o que estava
   na tela, sem senha, IP nem identificador da Steam (procure por `[oculto]` onde havia um).
9. Servidor desligado: aparece "Servidor desligado · mostrando a última execução" com as últimas
   linhas. Ligue o servidor e, em até cerca de 15 s, o log volta a correr.
10. Fechar a tela: ao sair para outra tela, o fluxo termina (na aba Rede do navegador, a conexão de
    `server/log` fecha e, ao abrir a tela de novo, o fluxo abre sem recusa). Abrir 3 abas do Log: a terceira
    diz "Há outro log aberto; feche-o e tente de novo", sem ficar tentando sozinha.
11. Teclado e leitor de tela (NVDA, VoiceOver): a lista do log recebe o foco, rola com as setas e
    **não** lê cada linha nova; só a faixa de situação ("Ao vivo", "Pausado", "Servidor desligado",
    "Reconectando…") é anunciada. Pausar, Retomar, Copiar e o filtro têm foco visível.

| Verificação                              | Onde                | Resultado  | Data | Versão |
| ---------------------------------------- | ------------------- | ---------- | ---- | ------ |
| Backups: passos 1 a 5 (simulador)        | Compose local       | a conferir |      |        |
| Backups: passos 1 a 4 com o backup real  | Produção            | a conferir |      |        |
| Log: passos 6 a 10                       | Compose local       | a conferir |      |        |
| Log: passo 11 (teclado e leitor de tela) | Janela de validação | a conferir |      |        |

## 7. Conferência manual: tela Mundo (épico E12)

Só o navegador mostra isto (ADR-0013). Rode com o simulador e, no fim, na janela de validação (E12-25).

1. Teclado: percorra a tela sem mouse (categorias, busca, filtro, cada tipo de campo, "Restaurar padrão", "Revisar e salvar"). Esperado: foco visível em todos, em ordem lógica.
2. Diálogo de revisão: foco preso dentro, `Esc` fecha e o foco volta ao botão; com lista longa, ela rola e o "Salvar" continua visível.
3. Leitor de tela (NVDA ou VoiceOver): uma opção de cada tipo. Esperado: nome, ajuda, valor e estado ("alterado", "não recomendado", "somente leitura"); o resultado do salvar e o conflito são anunciados.
4. Contraste: texto e marcas (ponto de "alterado", cadeado, octógono) com pelo menos 4,5:1 no tema escuro, em densidade compacta e confortável.
5. Duas pessoas, dois navegadores: uma altera uma opção com o servidor ligado. Esperado: a outra vê a pendência sem recarregar; os dois caminhos do conflito ("Manter a dela" e "Usar a minha") funcionam.
6. Servidor desligado: salvar e ver o valor mudar. Ligado: salvar, ver a pendência no Painel, desligar e ver aplicar.
7. "Falhou ao ligar" com mudanças do Mundo: o prévio do "Desfazer" lista as opções; desfazer e ligar.
8. 330 opções: rolagem fluida, busca sem travar, âncoras das categorias.
9. Celular (até 767 px): aviso "Esta área só está disponível no computador"; o item some do menu; as pendências do Mundo aparecem só para leitura no Painel.
10. Navegadores: as duas últimas versões de Chrome, Firefox, Safari e Edge no computador (PRD §9).
11. Movimento reduzido ativado: nada anima além do necessário.

Metas do Mundo: gravar em até 2 s está na seção 1 (medido na E12-18). O tamanho do pacote da rota `/world` ainda não foi medido: registre aqui no próximo build de release.

| Verificação          | Onde                                | Resultado  | Data | Versão |
| -------------------- | ----------------------------------- | ---------- | ---- | ------ |
| Mundo: passos 1 a 11 | Compose local e janela de validação | a conferir |      |        |

## 8. Conferência manual: histórico de jogadores (BKP-04, épico E15)

O que só o navegador, o jogo e o relógio mostram (ADR-0013). Rode com o simulador e, depois, com o jogo
real na janela de validação. A tela é `/players/history`, aberta por "Ver histórico" no cartão
"Jogadores online" do Painel. Use só nomes de teste.

1. Entrada: ligue o servidor e entre com um personagem. Esperado: em até uns 10 s, a tela mostra a
   visita com "online agora", a hora de entrada no horário de Brasília e o nome no jogo.
2. Saída: saia do jogo. Esperado: a visita ganha a hora de saída e a duração, e "online agora" some.
3. Entrada e saída rápidas: entre e saia em menos de 5 s. Esperado: a visita aparece mesmo assim.
4. Queda: com um jogador dentro, derrube o jogo (pare o contêiner sem sair do jogo) e ligue de novo.
   Esperado: a visita fica fechada (sem "online agora" para sempre) e a nova execução não a repete.
5. Reiniciar a API (sem reiniciar o jogo) com um jogador dentro. Esperado: nenhuma visita repetida; a
   visita em andamento continua aberta.
6. Passado não importado: o que o `*_user.txt` já tinha antes do dia em que o histórico foi ligado
   não aparece.
7. Prazo: a tela diz "Guardamos 90 dias". Para provar o apagamento sem esperar, mude o relógio do
   servidor de teste (ou o prazo no teste de integração) e confira que a visita some no ciclo
   seguinte (a limpeza roda na partida da API e uma vez por dia).
8. Privacidade: em nenhum lugar da tela, da resposta de `GET /api/players/history` (aba Rede) nem do
   banco aparece o IP, o identificador da Steam ou a posição.
9. Período e "Carregar mais": 7, 30 e 90 dias pedem a janela certa; com muitas visitas, "Carregar mais"
   acrescenta e o leitor de tela anuncia quantas vieram, sem rolagem infinita.
10. Teclado e leitor de tela: o link "Ver histórico", o controle de período e "Carregar mais" têm
    foco visível e ordem lógica; cada visita é lida com nome, entrada e saída.
11. Celular (até 767 px): o cartão do Painel não mostra o link, e abrir `/players/history` mostra
    "Esta área só está disponível no computador".

| Verificação                    | Onde                                | Resultado  | Data | Versão |
| ------------------------------ | ----------------------------------- | ---------- | ---- | ------ |
| Histórico de jogadores: 1 a 11 | Compose local e janela de validação | a conferir |      |        |

## 9. Conferência manual: aviso de atualização dos mods (MOD-08, épico E17)

O que só o navegador e o jogo mostram (ADR-0013). Como o aviso funciona e onde erra:
[`runbook/mod-update-notice.md`](runbook/mod-update-notice.md). Rode com o simulador e, depois, com o
jogo real na janela de validação. A tela é `/mods?tab=installed`.

1. Mod desatualizado: o cartão mostra "Atualização disponível, será baixada ao ligar", com ícone e texto,
   e o mesmo aviso aparece no diálogo de detalhes. Não há botão de atualizar nem de verificar.
2. Mod em dia: nenhum aviso.
3. Steam fora do ar (sem chave ou sem rede): a lista aparece como sempre, sem aviso em nenhum mod.
4. Depois de um "Ligar" que baixou a versão nova: o aviso some sozinho na listagem seguinte.
5. Leitor de tela: o aviso é lido como parte da situação do mod, não só pela cor.
6. Na VPS, quando um autor atualizar um mod de verdade: o aviso aparece antes de ligar e some depois.
   Anote também se um mod que o autor só reescreveu na página (sem versão nova) dispara o aviso e se
   ele some no "Ligar" seguinte: é o caso que o spike não confirmou.

| Verificação                          | Onde                                | Resultado  | Data | Versão |
| ------------------------------------ | ----------------------------------- | ---------- | ---- | ------ |
| Aviso de atualização dos mods: 1 a 6 | Compose local e janela de validação | a conferir |      |        |

## 10. Conferência manual: perfis Administrador e Operador (AUT-10 e AUT-11, épico E18)

O que só o navegador mostra (ADR-0013). O que cada perfil pode e como criar as contas:
[`runbook/permission-profiles.md`](runbook/permission-profiles.md). Rode com o simulador (duas contas,
uma de cada perfil, em dois navegadores ou numa janela anônima) e, no fim, na VPS, onde o primeiro uso
real é a mantenedora criar a conta do irmão pela CLI e conferir. Use só nomes de teste.

Entre como **Operador** e confira:

1. Menu: Painel, Mods, Mundo e Atividade aparecem; Backups e Log não. O rodapé do menu e a tela Conta
   dizem "Operador".
2. Endereços diretos `/backups` e `/log`: aparece "Seu perfil não tem acesso a esta área", com o
   caminho de volta ao Painel, e nenhum erro vermelho.
3. Energia: Ligar, Desligar e Reiniciar funcionam e a Atividade registra a ação no nome do Operador.
4. Mods, aba Instalados e aba Workshop: o aviso "Seu perfil só pode ver os mods" aparece; não há
   Remover, Instalar nem o campo de Workshop ID; o diálogo de detalhes abre sem botão de instalar.
5. Mundo: o aviso "Seu perfil só pode ver o Mundo" aparece; todos os campos estão desabilitados e não
   há "Restaurar" nem "Revisar e salvar".
6. Painel, cartão do desligamento automático: só o estado e a contagem regressiva, sem interruptor e
   sem campo de minutos.
7. Painel, com um backup que falhou: o alerta aparece com "Ver detalhes", sem "Marcar como visto" e
   sem link para Backups.
8. Painel, com mudanças pendentes de um Administrador: a lista aparece sem "Descartar" nem "Descartar
   todas". Ao ligar o servidor, as mudanças são aplicadas.
9. "Falhou ao ligar": o trecho do log e "Copiar linhas" aparecem, sem "Ver o log completo" nem "Abrir o
   log ao vivo"; "Desfazer as últimas mudanças" funciona e pede a senha.
10. Conta: trocar a senha e reconfigurar o 2FA funcionam.
11. Chamada direta: com a sessão do Operador aberta, tente uma ação restrita pelo console do
    navegador (por exemplo, um `fetch` de `POST /api/backups`). Esperado: `403` com a mensagem "Seu
    perfil não permite fazer isso.", e a Atividade ganha a linha da tentativa negada, no nome dele.
12. Celular (até 767 px): o Painel mostra o estado do desligamento automático em uma linha e os botões
    de energia; as demais áreas mostram "Esta área só está disponível no computador".

Entre como **Administrador** e confira:

13. Nenhuma diferença em relação a antes: o menu tem as seis áreas, e Mods, Mundo, Backups, Log, o
    desligamento automático e as pendências têm todos os controles.
14. Pela CLI, rebaixar a conta de teste para Operador (`set-role`) e promovê-la de volta: a API passa
    a usar o perfil novo na hora e a tela o acompanha na próxima leitura da sessão (até cerca de 30 s,
    ou ao recarregar), sem sair e entrar. Rebaixar o último Administrador é recusado.

Teclado e leitor de tela: percorra Mods, Mundo e o Painel como Operador. Esperado: os avisos de "só
pode ver" são lidos, nenhum campo desabilitado recebe foco como se fosse editável e a ordem do foco é a
mesma de antes.

| Verificação                                         | Onde                | Resultado  | Data | Versão |
| --------------------------------------------------- | ------------------- | ---------- | ---- | ------ |
| Perfis: Operador (1 a 12) e Administrador (13 e 14) | Compose local e VPS | a conferir |      |        |

## 11. Resultados já registrados

| Data       | Meta                                     | Resultado                                                                                                                                                      | Como                                                             |
| ---------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 2026-12-08 | Bundle da rota `/`                       | 203,9 KB em gzip (entrada, rota e página do Painel)                                                                                                            | `yarn workspace @dz/web build` e o cálculo do teste de orçamento |
| 2026-12-08 | Painel no celular, 375 x 812 e 320 x 640 | Último elemento acima do rodapé; botão de 52 px de altura; sem rolagem horizontal                                                                              | navegador embutido, modo de exemplo (PR #197)                    |
| 2026-12-08 | Estado em até 5 s                        | Passa com folga: a mudança chega em `/api/events` bem antes de 4,5 s                                                                                           | `apps/api/src/app/performance-goals.test.ts`, no CI              |
| 2026-12-15 | Gravação em até 2 s, servidor desligado  | Passa com folga: instalar um mod responde em bem menos de 1,5 s                                                                                                | `apps/api/src/app/performance-goals.test.ts`, no CI              |
| 2026-12-17 | Gravação do Mundo em até 2 s             | Passa com folga: 1 opção em cerca de 40 a 52 ms e 20 opções em cerca de 39 a 50 ms, num arquivo de 330 opções (3 execuções locais); orçamento de 1,5 s mantido | `apps/api/src/app/performance-goals.test.ts`, no CI              |
| 2026-12-15 | Bundle da rota `/`                       | 217,1 KB em gzip (entrada, rota e página do Painel); limite mantido em 225 KB                                                                                  | `yarn workspace @dz/web build` e o cálculo do teste de orçamento |
