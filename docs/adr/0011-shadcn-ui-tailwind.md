# ADR-0011: shadcn/ui + Tailwind CSS, com os tokens do design

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto
**Complementa:** [ADR-0007](0007-frontend-spa-architecture.md)

## Contexto

O ADR-0007 deixou a biblioteca de componentes em aberto até o design ficar pronto (PRD §16 #7).
O design está pronto, com uma especificação para React + TypeScript ("Specs v0.1"):

- tokens como variáveis CSS semânticas (`--dz-surface-1`, `--dz-state-on`, `--dz-mark-changed`…),
  só tema escuro por enquanto, com o tema claro previsto em `[data-theme="light"]`;
- fonte Geist e Geist Mono (licença OFL);
- uma lista de componentes: primitivos (Button, Select, Switch, Slider, Dialog, BottomSheet,
  Tabs, Tooltip, Toast, Skeleton, OtpInput) e de domínio (PowerControls, StatusBadge,
  ServerStepper, PendingChanges, SettingRow, ModCard…);
- regras de acessibilidade: ícone + texto em todo estado, foco inicial na ação segura, Esc fecha,
  `aria-disabled` com tooltip explicando o motivo, contraste AA.

## Decisão

- **shadcn/ui**, com o Radix como base dos primitivos acessíveis. Os componentes são **copiados
  para o projeto** (`apps/web/src/shared/ui/primitives/`) e passam a ser código nosso.
- **Tailwind CSS v4**, pelo plugin oficial do Vite.
- **Tokens do design como fonte da verdade**: as variáveis `--dz-*` do Specs ficam em
  `apps/web/src/shared/ui/theme.css` e são ligadas ao tema do Tailwind (`@theme`) e às variáveis
  que os componentes do shadcn esperam. Nomes semânticos, nunca `gray-900`.
- **Componentes de domínio** (`StatusBadge`, `PowerControls`, `ServerStepper`, `SettingRow`…)
  ficam em `shared/ui/` quando usados por mais de uma tela, ou na pasta da funcionalidade quando
  usados por uma só, montados sobre os primitivos.
- **Formulários**: o padrão de formulário do shadcn, que já usa React Hook Form + Zod (ADR-0007).
- **Ícones**: lucide-react (licença ISC), o padrão do shadcn.
- **Fontes servidas pelo próprio dashboard** (pacote da Geist ou arquivos `.woff2` no build), sem
  Google Fonts: a CSP fica mais simples, nenhuma requisição sai para terceiros e a fonte carrega
  mais rápido no 4G.
- **Feito à mão**: o `NumberField` com vírgula decimal (pt-BR), que o shadcn não tem, usando
  `Intl.NumberFormat` para formatar e interpretar.
- **Gráficos**: **uPlot**, num componente React próprio e fino, carregado sob demanda (`React.lazy`).
  Decidido no spike da #79, em 2026-12-09 (seção "Gráficos"). O componente `chart` do shadcn
  (Recharts) não será copiado.

## Opções consideradas

### Opção A: shadcn/ui + Tailwind (escolhida)

| Dimensão            | Avaliação                                             |
| ------------------- | ----------------------------------------------------- |
| Complexidade        | Baixa a média                                         |
| Aderência ao design | Alta: tema por variáveis CSS semânticas, como o Specs |
| Acessibilidade      | Alta (Radix: foco, teclado, ARIA)                     |
| Controle            | Total: o código é nosso                               |

### Opção B: React Aria Components

**Prós:** acessibilidade excelente; `NumberField` com formatação por idioma pronto.
**Contras:** sem estilo e sem um conjunto pronto como o do shadcn; mais trabalho para chegar ao
design; menos exemplos e menos familiaridade.

### Opção C: biblioteca com estilo próprio (MUI, Chakra, Mantine)

**Prós:** tudo pronto.
**Contras:** o estilo da biblioteca briga com o design próprio; personalizar até chegar no Specs
dá mais trabalho que partir de primitivos; bundles maiores.

### Opção D: tudo feito à mão

**Prós:** controle total.
**Contras:** reimplementar foco, teclado e ARIA de diálogos, selects e menus é caro e fácil de
errar, e a acessibilidade é meta do PRD (§9).

## Análise dos trade-offs

O shadcn entrega o que é difícil (comportamento acessível dos primitivos) e deixa o que é nosso
(o visual) em variáveis CSS, exatamente como o design foi especificado. Como o código é copiado,
não há uma dependência de estilo para atualizar ou contornar. O custo é manter os componentes
copiados e o uso do Tailwind.

## Gráficos (spike da #79)

Pergunta: qual biblioteca desenha o `HistoryChart` do Painel, o componente `chart` do shadcn
(Recharts) ou o uPlot?

**Decisão: uPlot**, com um componente React próprio. Os dois cumprem os critérios eliminatórios
(licença MIT, carga sob demanda, buracos rotulados), então valeu a regra do spike: a opção de
menor bundle que cumpre os critérios. Ela também confirma a indicação do ADR-0007, que não
precisa mudar.

### Como foi medido

Protótipo descartável (não mesclado) com dados sintéticos no formato em colunas do histórico da
#78: 4 séries x 720 pontos, três buracos (dois "Servidor desligado" e um "Sem dados"), em
`vite build` de produção e no navegador do app. O código do protótipo ficou nas notas da sessão
de orquestração, fora do repositório, porque não passaria no lint do projeto (e não deve
entrar). Versões: uPlot 1.6.32, Recharts 3.11.3, React 19.3.

### Resultado

| Critério             | A: Recharts (via shadcn)                                                                       | B: uPlot (escolhida)                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Tamanho (gzip)       | 116,6 KB de JS no chunk do gráfico (o relatório do Vite dá 118,3 KB), sem o wrapper do shadcn  | 23,1 KB de JS + 0,7 KB de CSS                                                                                                     |
| Chunk inicial        | Não muda (importação dinâmica)                                                                 | Não muda (importação dinâmica)                                                                                                    |
| Desempenho           | 60 atualizações de 1 ponto: mediana 19 a 23 ms, p95 31 a 34 ms por atualização; 203 nós no DOM | Mesma carga: mediana 0,9 ms, p95 6 ms; 15 nós no DOM (canvas)                                                                     |
| Buracos rotulados    | Cumpre: `ReferenceArea` com padrão de hachura e `label`; o texto cabe até em faixas estreitas  | Cumpre: o gancho `drawClear` desenha faixa, hachura e texto; o texto some em faixa com menos de 90 px (vale o resumo e a legenda) |
| Acessibilidade       | `accessibilityLayer` traz foco e setas do teclado prontos; o resumo em texto é nosso           | Resumo em texto e teclado (setas movendo o cursor, cerca de 15 linhas) são nossos; o canvas não é lido por leitor de tela         |
| Tema                 | Cores lidas dos tokens `--dz-*` (testado com `getComputedStyle`)                               | Idem; o canvas precisa ser redesenhado se o tema mudar                                                                            |
| Fuso e números       | Formatadores próprios no eixo e no tooltip (testado com `Intl` em `America/Sao_Paulo`)         | Idem (`values` do eixo e tooltip nosso)                                                                                           |
| Celular              | Tooltip por toque da própria biblioteca (não testado em aparelho)                              | Precisa de `pointermove` nosso e `touch-action: pan-y` (emulação de 360 px; não testado em aparelho)                              |
| Licença e manutenção | MIT; versão de 2026-11; 505 issues abertas, repositório ativo                                  | MIT; versão de 2025-03; 137 issues abertas, repositório ativo (último push em 2026-12)                                            |

Limites da medição, para não superestimar os números:

- A ferramenta de navegador do app não limita a CPU. Os tempos acima são da máquina de teste sem
  limite; multiplicados por 4 (estimativa linear, não medida) dão cerca de 4 ms para o uPlot e
  80 a 90 ms para o Recharts a cada 5 s no gráfico de 1 h. O segundo é uma tarefa longa
  (acima de 50 ms) que se repete na rolagem; o primeiro não é perceptível.
- O tempo medido inclui a atualização, a execução do ciclo de eventos e uma leitura de layout.
  Não inclui o desenho final na tela (o `requestAnimationFrame` do painel do app é limitado a
  cerca de 2 quadros por segundo e mediria o painel, não a biblioteca).
- O pior caso medido (4 séries) é maior que o do design: o Painel mostra uma métrica por vez
  (abas CPU, Memória, Disco, Rede), com uma linha, ou duas na rede. Com menos séries as duas
  bibliotecas ficam mais rápidas, mas a diferença de tamanho do bundle não muda.

### Por que uPlot

- **Tamanho e desempenho**: cinco vezes menos JavaScript e uma ordem de grandeza menos tempo por
  atualização, sobre uma tela que recebe um ponto a cada 5 s e deve rodar bem num celular no 4G
  (PRD §9).
- **Formato de dados**: o histórico da #78 já vem em colunas, que é o formato do uPlot; o
  Recharts exige converter para uma lista de objetos.
- **O que custa**: tooltip, teclado, toque, legenda e a alternativa em texto são nossos. É código
  pequeno (o protótipo fez teclado e tooltip em cerca de 40 linhas) e fica isolado no
  `HistoryChart`.
- **Risco**: a última versão do uPlot é de março de 2025. O repositório segue ativo, e o
  componente fica atrás de uma fronteira nossa (`HistoryChart`), então trocar de biblioteca no
  futuro não atinge o resto da tela.

### Padrão para o `HistoryChart` (#80)

1. **Alternativa em texto**: um parágrafo ligado ao gráfico por `aria-describedby`, com mínimo,
   média e máximo da métrica mostrada no intervalo e a lista de buracos com horas e motivos
   ("Servidor desligado de 03:00 a 03:20."). O contêiner do canvas leva `role="img"`,
   `aria-label` ("Histórico de CPU, últimas 24 horas") e `tabindex="0"`.
2. **Buracos nunca só por cor**: faixa com o token de fundo neutro (`--dz-surface-gap` ou o que o
   Specs definir), hachura diagonal e o rótulo no centro ("Servidor desligado" ou "Sem dados"),
   desenhados no gancho `drawClear` a partir do `gaps` da #78. Em faixa estreita o rótulo sai,
   e a legenda fixa sob o gráfico ("Servidor desligado (sem dados, normal)") e o resumo em texto
   continuam dizendo o motivo. Buraco é estado normal, não erro.
3. **Teclado**: com o foco no gráfico, setas esquerda e direita movem o cursor (`u.setCursor`),
   Home e End vão às pontas; o tooltip mostra data, hora e valores. Esc tira o cursor. O tooltip
   não é anunciado por leitor de tela (mudaria a cada 5 s): quem não vê o gráfico usa o resumo.
4. **Toque**: `pointermove` e `pointerdown` no `u.over` movem o cursor, com
   `touch-action: pan-y` para não bloquear a rolagem. O tooltip quebra linha (num primeiro
   protótipo ele estourou a largura em 360 px).
5. **Cores**: lidas dos tokens `--dz-*` com `getComputedStyle` ao montar e quando o tema muda,
   nunca literais. Contraste medido (WCAG 1.4.11 pede 3:1 para o desenho e 4,5:1 para texto): linha
   `#ededef` sobre `#141417` é 15,7:1; rótulo da faixa 16,1:1; hachura 3,6:1; texto `#8f8f98` 5,9:1.
   **O rótulo do eixo em `#6b6b74` dá 3,5:1, abaixo de 4,5:1 para texto**: no componente, usar o
   token do texto secundário (`#8f8f98`). Isso diverge da tela de referência (`tela-painel`), e
   fica para a mantenedora confirmar.
6. **Fuso e números**: eixo e tooltip com os formatadores da #38, em `America/Sao_Paulo`. O `at`
   do histórico vem em milissegundos; o uPlot usa segundos.
7. **Tempo real**: no intervalo de 1 h, cada evento `metrics.sample` desloca a janela e chama
   `u.setData`; os de 24 h e 7 d só recarregam o histórico de tempos em tempos.
8. **Sob demanda**: o gráfico (e o CSS do uPlot) entra por `React.lazy`; os cartões do Painel não
   dependem dele.

## Consequências

- Fica mais fácil: seguir os tokens do design; garantir acessibilidade; trocar para o tema claro no
  futuro (só valores em `[data-theme="light"]`).
- Fica mais difícil: melhorias do shadcn não chegam sozinhas (é preciso copiar de novo quando
  valer a pena).
- Rever: nada pendente sobre os gráficos; o custo de escolher o uPlot (tooltip, teclado, toque e
  alternativa em texto feitos por nós) está na seção "Gráficos".

## Itens de ação

1. [ ] Configurar Tailwind v4 e o shadcn em `apps/web`.
2. [ ] Criar `theme.css` com os tokens `--dz-*` do Specs e ligá-los ao Tailwind e ao shadcn.
3. [ ] Servir a Geist e a Geist Mono pelo próprio build.
4. [x] Escolher a biblioteca de gráficos (Recharts via shadcn ou uPlot): uPlot (spike da #79).
