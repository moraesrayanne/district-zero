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
- **Gráficos**: a decidir numa tarefa própria, entre o componente de gráfico do shadcn (Recharts)
  e uma biblioteca leve de séries temporais (uPlot). Em qualquer caso, carregados sob demanda.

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

## Consequências

- Fica mais fácil: seguir os tokens do design; garantir acessibilidade; trocar para o tema claro no
  futuro (só valores em `[data-theme="light"]`).
- Fica mais difícil: melhorias do shadcn não chegam sozinhas (é preciso copiar de novo quando
  valer a pena).
- Rever: a biblioteca de gráficos, na tarefa própria.

## Itens de ação

1. [ ] Configurar Tailwind v4 e o shadcn em `apps/web`.
2. [ ] Criar `theme.css` com os tokens `--dz-*` do Specs e ligá-los ao Tailwind e ao shadcn.
3. [ ] Servir a Geist e a Geist Mono pelo próprio build.
4. [ ] Escolher a biblioteca de gráficos (Recharts via shadcn ou uPlot).
