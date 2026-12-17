# Design do District Zero

Cópia do projeto de design **"District Zero"** do Claude Design, exportada em **2026-12-08**. A partir
daqui, esta pasta é a **fonte de verdade das telas**: qualquer trabalho de interface começa por ela.

> [!NOTE]
> Todos os dados que aparecem nos arquivos são **de exemplo**: nomes de pessoas (`Ray`, `Jack`,
> `Bea`), horários, versões do jogo, números de uso do servidor e lista de mods. Nenhum deles vem do
> servidor real. O nome de exemplo `Bia` do export original foi trocado por `Bea` antes de entrar no
> repositório (que é público).

## Como usar estes arquivos

Os arquivos `*.dc.html` são o formato do Claude Design (componentes com props de estado, escritos
como HTML). Eles são **abertos no Claude Design**; aqui no repositório servem como **texto de
referência**: leia os tokens, os textos, as props e os estados direto no código.

Duas coisas para saber ao ler:

- Cada arquivo carrega um `support.js` (o ambiente de execução do Claude Design) que **não foi
  copiado**. Por isso, abrir um `.dc.html` direto no navegador não mostra a tela renderizada.
- As pranchas importam as telas pelo nome original do projeto (`<dc-import name="DZ Painel" ...>`).
  Esses nomes foram **mantidos** para que o arquivo continue igual ao do Claude Design. A tabela
  abaixo diz qual arquivo daqui corresponde a cada nome original.

## Regra de precedência

- O **Specs** vale para **tokens, nomes e comportamento** (variáveis CSS, objeto `tokens`, tipos,
  máquina de estados, props dos componentes, rotas e regras de texto).
- As **telas** valem para o **layout** (posição, proporção, composição, textos de cada estado).
- Em caso de divergência entre uma tela e o Specs, **perguntar à mantenedora** antes de decidir.

## Specs e Design System

| Arquivo | Nome original | O que tem |
| --- | --- | --- |
| [`specs.dc.html`](specs.dc.html) | District Zero - Specs | Especificação para React + TypeScript (v0.1), em seis seções: (1) tokens como variáveis CSS (`--dz-*`: superfícies, texto, estados do servidor, marcações de campo, perigo, tipografia, espaços, raios, sombras, movimento e densidade compacta/confortável); (2) o mesmo em objeto TypeScript (`tokens`, `ServerStatus`, `StartStep`, `StateTone`, `statusTone`, `Author`); (3) máquina de estados do servidor, em tabela de transições (evento, estado de destino, regra de interface); (4) tabela de componentes com props e variantes; (5) mapa de rotas, com o corte desktop/celular em 767 px; (6) glossário e regras de texto (gênero das opções, mudanças pendentes, autoria, números em pt-BR, ajuda das opções, somente leitura). |
| [`design-system.dc.html`](design-system.dc.html) | District Zero - Design System | Catálogo visual (v0.1, tema escuro) em 13 blocos: cor, tipografia, espaço/raio/elevação/movimento, botões (estados padrão, hover, foco, carregando e desativado), controles de energia, campos (TextField, NumberField, Select, Switch, Slider, ListField), linha de opção (SettingRow: alterado, não recomendado, ligado a outra opção, somente leitura), estado e progresso (StatusBadge e ServerStepper), banners (perigo, pendente, sem comunicação, conflito), cartões e gráficos (MetricCard, HistoryChart, Skeleton), tabela de mods, modal e toast, navegação (SideNav, Tabs, SegmentedControl, paginação). |

## Telas de referência (`tela-*`)

São os componentes de cada tela, com as props de estado. Valem para o layout.

| Arquivo | Nome original | O que mostra |
| --- | --- | --- |
| [`tela-painel.dc.html`](tela-painel.dc.html) | DZ Painel | Painel no desktop: casca com menu lateral, controles de energia, banners (backup falhou, sem comunicação, ligado por fora com pendências), mudanças pendentes, cartão do servidor (versão, versão nova, tempo ligado), jogadores online, desligamento automático, métricas e histórico, últimas linhas do log quando falha ao ligar. Props de estado: status, jogadores, pendências, densidade. |
| [`tela-painel-mobile.dc.html`](tela-painel-mobile.dc.html) | DZ Painel Mobile | Painel no celular (até 767 px): cabeçalho com avatar, cartão do servidor, jogadores, métricas, mudanças pendentes só para leitura, ação de ligar/desligar num rodapé próprio (o botão Reiniciar, ao lado de Desligar quando o servidor está ligado, foi acrescentado depois, a pedido da mantenedora, na issue #283; o design original não o tinha), folha de confirmação (BottomSheet), menu do avatar e o aviso "Esta área só está disponível no computador". |
| [`tela-sidebar.dc.html`](tela-sidebar.dc.html) | DZ Sidebar | Menu lateral: logo e nome, itens de navegação com selo, grupo "Em breve" e usuário no rodapé. |
| [`tela-login.dc.html`](tela-login.dc.html) | DZ Login | Login e 2FA, no desktop e no celular: usuário e senha, código de 6 dígitos, código inválido, conta bloqueada, sessão expirada e primeiro acesso (nova senha, QR code com chave manual, confirmar código). |
| [`tela-mods.dc.html`](tela-mods.dc.html) | DZ Mods | Mods: abas Workshop e Instalados, busca e paginação, janela de instalação (Mod IDs editáveis, dependência faltando), remover com senha e lista de dependentes, bloqueio por mapa em uso, estados de Steam fora do ar, busca sem resultado e carregando. |
| [`tela-mundo.dc.html`](tela-mundo.dc.html) | DZ Mundo | Mundo: 15 categorias com navegação, linhas de opção (alterado, não recomendado, somente leitura, campo ligado a outro), filtro "Só alteradas do padrão", busca, rodapé "Revisar e salvar", janela de revisão (antes e depois, quem alterou), conflito entre administradores, erro de validação e erro ao ler as configurações. |
| [`tela-atividade.dc.html`](tela-atividade.dc.html) | DZ Atividade | Atividade: linha do tempo por dia, com filtros de autor e de tipo, autor "Sistema" com avatar próprio, detalhes de diferença (antes e depois) e estado vazio. |
| [`tela-conta.dc.html`](tela-conta.dc.html) | DZ Conta | Conta: trocar senha (com requisitos), verificação em duas etapas e sessões ativas (encerrar uma ou as outras). |
| [`tela-backups.dc.html`](tela-backups.dc.html) | DZ Backups | Backups (fase futura): tabela com data, tamanho, origem e situação, banner de falha de hoje, em andamento e vazio. |
| [`tela-log.dc.html`](tela-log.dc.html) | DZ Log | Log ao vivo (fase futura): somente leitura, filtro por nível, pausar, copiar e contador de linhas novas desde a pausa. |

## Pranchas (`prancha-*`)

Combinam as telas acima em estados e fluxos. Servem para saber **qual estado existe** e como a tela
se comporta em cada um.

| Arquivo | Nome original | O que mostra |
| --- | --- | --- |
| [`prancha-indice.dc.html`](prancha-indice.dc.html) | District Zero | Índice do projeto, com a lista das pranchas (Design system, Painel, Login e 2FA, Mods, Mundo, Atividade/Conta/Backups/Log, Specs). |
| [`prancha-painel.dc.html`](prancha-painel.dc.html) | District Zero - Painel | Fluxos interativos (a) ligar com progresso, (d) desligar com jogadores online e (e) dois administradores; 12 estados do desktop (carregando, desligado, atualizando, ligando, ligado, falhou ao ligar, com problema, sem comunicação, backup falhou, backup em andamento, ligado por fora, pendências vazias) e 6 do celular. |
| [`prancha-login.dc.html`](prancha-login.dc.html) | District Zero - Login | Primeiro acesso (P1 a P3), login normal e erros (L1 a L6) e o fluxo no celular (LM1 a LM5). |
| [`prancha-mods.dc.html`](prancha-mods.dc.html) | District Zero - Mods | Fluxo (b): instalar, pendência, remover e bloqueio por mapa (Fb1 a Fb6); estados vazios, carregando, erro e densidade compacta. |
| [`prancha-mundo.dc.html`](prancha-mundo.dc.html) | District Zero - Mundo | Fluxo (c): editar, revisar a diferença e salvar (Fc1 a Fc5, com conflito e erro de validação); seções, filtros e estados (We1 a We6). |
| [`prancha-outras-telas.dc.html`](prancha-outras-telas.dc.html) | District Zero - Outras telas | Atividade (A1, A2), Conta (C1), Backups (B1 a B3) e Log ao vivo (G1). |
| [`prancha-direcao-2a.dc.html`](prancha-direcao-2a.dc.html) | District Zero - Direcao 2a | A direção visual escolhida, "2a Grafite": neutro, monocromático, menu lateral, Geist e Geist Mono. Mostra um Painel completo e a lista de estados. O arquivo ainda carrega as fontes Barlow Condensed e IBM Plex de uma exploração anterior, mas a tela usa Geist e Geist Mono; **os tokens valem os do Specs**. |

## Imagens de referência

Em [`refs/`](refs/): duas imagens (`draw-*.png`), capturas da prancha do Painel (fluxo (a), ligar com
progresso, no desktop e no celular) com marcações desenhadas à mão. São contexto histórico; não
definem layout nem tokens.

## Telas fora do primeiro corte

As telas Backups e Log já existem no front, fiéis ao design e com dados de exemplo, mas **ficam fechadas na produção** (issue #166). O que as liga é a variável
`VITE_SAMPLE_SCREENS`:

| Ambiente | Valor | Efeito |
| --- | --- | --- |
| Desenvolvimento (`yarn dev`) | `true`, em `apps/web/.env.development` | As telas abrem pelo menu e pelos atalhos do Painel. |
| Testes (Vitest) | `true`, em `vitest.config.ts` | Os testes das telas rodam; o teste do portão troca para `false`. |
| Produção (`yarn build`) | ausente, vale `false` | O item do menu vira "Em breve" (o atalho de Conta no rodapé deixa de ser link), a rota volta para o Painel e o código e os dados de exemplo das telas nem entram no pacote. |

Para ver as telas num build, use `$env:VITE_SAMPLE_SCREENS='true'; yarn workspace @dz/web build` (só para
conferência local; o `test:dist` falha de propósito com esse valor). Quando a API de cada tela
existir, o portão dela sai de `apps/web/src/app/features.ts`.

O Mundo já saiu desse grupo (E12): a tela lê `GET /api/world` e abre em qualquer build, sem
`VITE_SAMPLE_SCREENS`. Os dados de exemplo dela viraram fixture de teste
(`apps/web/src/features/world/test/`), servida pelo MSW, e não entram no pacote. Em
`yarn dev` o Mundo precisa da API local: use `VITE_DEV_FAKE_SESSION=false`.

## Segurança

Antes de publicar, os arquivos foram conferidos contra dados reais. Só restam URLs do Google Fonts
(Geist e Geist Mono, mais Barlow Condensed e IBM Plex na Direção 2a). Ao atualizar o design, repita a
conferência: sem IP, host, e-mail, token, nome real de jogador nem dado do servidor.
