# ADR-0007: SPA organizada por funcionalidade, com TanStack Query e SSE, sem store global

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

O PRD fixa Vite + React + TypeScript, hospedagem estática no Caddy, Zod compartilhado com a API e
SSE (§11.2). Quase todo o estado da interface é estado do servidor: situação do servidor, métricas,
jogadores, mods, pendências, atividade. Ele muda sozinho (outro usuário, o jogo, o backup) e precisa
aparecer em até 5 s (§9). O Painel precisa carregar em 2 s no 4G. A tela Mundo (F2) tem 330 campos
em 15 categorias. A biblioteca de componentes ainda está em aberto (§16 #7) e depende da
especificação de design.

## Decisão

- **SPA, sem SSR.**
- **Pastas por funcionalidade** (`features/<nome>/{api.ts, keys.ts, hooks/, components/, utils/, index.ts}`):
  `api.ts` com as funções que chamam a API, `keys.ts` com as chaves do cache, `hooks/` com os hooks
  do TanStack Query que as usam; `routes/` finas, com caminhos sempre em inglês; e
  `shared/{api,hooks,ui,utils}`. Uma funcionalidade não importa o interior de outra; `shared` não
  importa nenhuma funcionalidade (garantido pelo ESLint).
- **Nomes de arquivo sem repetir a pasta**: `features/mods/api.ts`, não `mods.api.ts`; o mesmo vale
  para os módulos da API (`modules/auth/service.ts`, não `auth.service.ts`).
- **TanStack Query** para todo o estado do servidor. **Um único `EventSource`** na estrutura da
  aplicação encaminha os eventos para o cache (`setQueryData` para estado, métricas e jogadores;
  `invalidateQueries` para as listas). Sem Redux ou Zustand; o pouco estado só do cliente (janelas,
  filtros) fica local ou na URL.
- **Roteador**: TanStack Router (rotas e parâmetros de busca tipados: busca, ordenação e página da
  Workshop ficam na URL). O React Router é uma alternativa aceitável.
- **Formulários**: React Hook Form + `zodResolver` com os esquemas de `@dz/shared`.
- **Desempenho**: divisão de código por rota (Mundo, Mods, Atividade e os gráficos carregam sob
  demanda); orçamento de tamanho do bundle da rota do Painel verificado no CI; uPlot, uma biblioteca
  leve de séries temporais, em vez de uma biblioteca de gráficos genérica e pesada (confirmado no
  spike da #79, seção "Gráficos" do [ADR-0011](0011-shadcn-ui-tailwind.md)).
- **Componentes**: uma biblioteca sem estilo próprio e acessível, encapsulada em `shared/ui`.
  Decidido no [ADR-0011](0011-shadcn-ui-tailwind.md): shadcn/ui (Radix) + Tailwind, com os tokens
  do design.

## Opções consideradas

### Opção A: SPA por funcionalidade + TanStack Query (escolhida)

| Dimensão                                    | Avaliação     |
| ------------------------------------------- | ------------- |
| Complexidade                                | Baixa a média |
| Adequação a dados do servidor em tempo real | Alta          |
| Tamanho do bundle                           | Pequeno       |

### Opção B: store global (Redux Toolkit / Zustand) guardando os dados do servidor

**Prós:** um único lugar para todo o estado.
**Contras:** reimplementa cache, nova consulta e invalidação, que o TanStack Query já faz.

### Opção C: framework com SSR (Next.js, React Router em modo framework)

**Prós:** primeira renderização mais rápida, em teoria.
**Contras:** exige um servidor Node na borda; não há necessidade de SEO; contraria a hospedagem
estática; mais peças na VPS compartilhada.

### Opção D: pastas por tipo técnico (`components/`, `hooks/`, `pages/`)

**Prós:** familiar.
**Contras:** cada funcionalidade fica espalhada pela árvore; as fronteiras se perdem conforme a
aplicação cresce.

## Análise dos trade-offs

A aplicação é uma visão fina e ao vivo sobre o estado do servidor. Colocar esse estado num cache de
consultas alimentado por SSE dá telas consistentes entre abas e usuários com muito pouco código.
As pastas por funcionalidade fazem com que as telas da F2 e da F3 (Mundo, Backups, Log) sejam
pastas novas, e não edições espalhadas.

## Consequências

- Fica mais fácil: adicionar telas; manter os dados atualizados; testar funcionalidades
  isoladamente.
- Fica mais difícil: o mapeamento SSE → cache precisa acompanhar a união de eventos (é tipado,
  então o compilador ajuda).
- Rever: a biblioteca de componentes, quando a especificação de design existir.

## Itens de ação

1. [ ] Criar `app/`, `routes/`, `features/` e `shared/`, com as regras de fronteira no lint.
2. [ ] Implementar o cliente da API, o mapeamento de erros e o distribuidor de eventos SSE.
3. [ ] Adicionar o orçamento de bundle e as verificações do axe ao CI.
4. [x] Escolher a biblioteca de componentes junto com a especificação de design (ADR-0011).
