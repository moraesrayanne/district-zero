# ADR-0013: Adiar os testes de ponta a ponta com Playwright

**Status:** Aceito
**Data:** 2026-12-07
**Decisores:** Mantenedores do projeto
**Altera:** [ADR-0010](0010-environments-and-simulation.md) (o que roda no CI),
[ADR-0012](0012-branches-and-releases.md) (verificações do CI) e a estratégia de testes da
[arquitetura](../architecture.md) (§9)

## Contexto

A arquitetura previa uma suíte de testes de ponta a ponta (E2E) com Playwright no CI: o
navegador abrindo o `web`, falando com a API, com o simulador no lugar do jogo. O backlog tinha
quatro tarefas só para isso (F0-08, E3-13, E5-13, E8-08), e duas tarefas do MVP usavam o
Playwright como meio (o teste do SSE pelo Caddy na E11-01 e a acessibilidade no CI na E11-07).

Para um dashboard de dois usuários, mantido por uma pessoa, o custo é alto:

- navegadores para instalar e manter no CI, e um job mais lento em todo PR;
- testes de navegador são os mais frágeis e os mais caros de corrigir;
- a maior parte do risco já é coberta mais embaixo: as regras puras (`core`), as rotas
  (`fastify.inject`), os componentes com a API simulada (Testing Library + MSW) e, no fim, a
  janela de validação no servidor real (ADR-0010).

## Decisão

- **Adiar os testes E2E com Playwright.** Eles saem do MVP e vão para um épico próprio da F3,
  "E16 · Testes ponta a ponta (Playwright)", com as quatro tarefas que já existem. Ficam prontos
  para quando valer a pena.
- **O CI não roda E2E.** As verificações são: lint, typecheck, testes (unidade, integração e
  componentes), build e gitleaks.
- **O que cobre o lugar do E2E no MVP:**
  - fluxos de tela testados com Vitest + Testing Library + MSW, incluindo os eventos do SSE;
  - teste de integração do SSE pelo Caddy (E11-01): Vitest fazendo `fetch` no compose com o
    simulador e conferindo que os eventos chegam sem esperar o buffer;
  - acessibilidade com o `vitest-axe` nos testes de componente, rodando no CI (E11-07);
  - tempo de carregamento no 4G medido com o Lighthouse, à mão, e navegadores conferidos à mão
    na janela de validação (E11-07);
  - a janela de validação do ADR-0010 para tudo o que grava arquivos ou mexe na energia.
- A pasta `e2e/` só é criada quando o épico E16 começar.

## Opções consideradas

### Opção A: adiar o Playwright (escolhida)

| Dimensão     | Avaliação                                                                  |
| ------------ | -------------------------------------------------------------------------- |
| Complexidade | Baixa                                                                      |
| Custo no CI  | Menor: sem navegadores, PRs mais rápidos                                   |
| Cobertura    | Alta nas regras e telas; o caminho completo fica com a janela de validação |
| Reversível   | Sim: as tarefas continuam no épico E16                                     |

### Opção B: manter o E2E no MVP, como planejado

**Prós:** prova o caminho inteiro (navegador, API, SSE) a cada PR.
**Contras:** custo de manutenção alto para o tamanho do projeto; atrasa o MVP com testes que
repetem o que os testes de componente e de rota já cobrem.

### Opção C: manter só um E2E de fumaça (a página abre)

**Prós:** pega uma quebra grosseira de build ou de roteamento.
**Contras:** traz todo o custo de infraestrutura do Playwright para provar pouco; o build e o
teste de integração da E11-01 já pegam esse tipo de quebra.

## Análise dos trade-offs

O E2E protege principalmente a integração entre o navegador e a API. Aqui, os dois lados usam
os mesmos esquemas do `@dz/shared` (ADR-0005), o que já pega a maior parte das quebras de
contrato em tempo de compilação, e os testes de componente rodam contra os mesmos esquemas pelo
MSW. O que sobra (uma tela que não chama a rota certa, por exemplo) aparece no uso local com o
simulador e na janela de validação. O ganho do E2E não paga o custo enquanto o projeto tem uma
pessoa desenvolvendo.

## Consequências

- Fica mais fácil: CI mais rápido e estável; menos ferramentas para manter; MVP mais curto.
- Fica mais difícil: uma quebra que só aparece com navegador e API juntos só é vista no uso
  local ou na janela de validação.
- Rever: quando houver uma segunda pessoa desenvolvendo, ou se um defeito desse tipo escapar
  para a produção.

## Itens de ação

1. [x] Criar o épico E16 na F3 e mover para ele F0-08, E3-13, E5-13 e E8-08.
2. [x] Trocar o teste E2E do SSE da E11-01 por um teste de integração.
3. [x] Trocar a acessibilidade da E11-07 para o `vitest-axe` e a medição de 4G para o Lighthouse.
4. [x] Ajustar a arquitetura, o PRD, o backlog, a estrutura de pastas, o ADR-0005, o ADR-0010,
       o ADR-0012 e o modelo de PR.
