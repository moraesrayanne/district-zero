# ADR-0015: Padrão das opções do SandboxVars.lua que o comentário não documenta

**Status:** Proposto (a mantenedora decide na revisão do PR)
**Data:** 2026-12-16
**Decisores:** Mantenedores do projeto
**Resolve:** decisões em aberto do épico #120 (spike #244)
**Altera:** o texto das tarefas #246 e #250 (o catálogo "não guarda padrões")

## Contexto

O spike #244 leu o `SandboxVars.lua` real (330 opções). O jogo escreve o **padrão** só em duas
formas: `Default: N` nas opções numéricas (junto de `Min` e `Max`) e `Default = Texto` nas listas.
Isso cobre 249 opções (85 listas e 164 numéricas). As outras **81** não têm padrão no arquivo:

- as 66 opções de sim ou não (45 têm descrição, 21 não têm comentário nenhum, todas de mods);
- as 11 de texto;
- `VERSION`, `StartYear`, `StartDay` e `SecurityFeatures` (inteiros sem limites).

O épico pede, para **todas** as opções, a marca "alterado do padrão" e a ação "Restaurar padrão".
A #246 prevê "padrão ausente: a tela não mostra as duas coisas", e a #250 diz que o catálogo não guarda
padrões. Juntas, as duas deixariam quase um quarto das opções (as de sim ou não, as de texto e os
inteiros sem limites) sem as duas funções.

## Decisão

- O catálogo (`modules/world/catalog/`) ganha o campo opcional `default`, **usado só** quando o
  comentário do arquivo não traz padrão. Quando traz, vale o do arquivo (o jogo é a fonte).
- Sem `default` em nenhum dos dois lugares, vale o que a #246 já diz: a tela não mostra a marca nem
  "Restaurar padrão" naquela opção.
- Os valores vêm da **documentação do próprio jogo**, nunca do servidor real. A fonte mais provável é
  o arquivo `sandbox-options.txt` do jogo e dos mods (que traz o `default` de cada opção); isso
  **não foi confirmado** e precisa de uma leitura, só leitura, na imagem do jogo (ambiente local ou VPS).
- O script `yarn world:check` (#250) passa a listar também as opções de sim ou não e de texto sem
  `default`, para a mantenedora ver o que falta.

## Consequências

- O catálogo deixa de ser só texto: as tarefas E12-08 a E12-11 e E12-23 (#251 a #254 e #266) preenchem
  `default` nas opções sem padrão no comentário (sobretudo as de sim ou não).
- Um teste de integridade confere que `default` só aparece onde o comentário não tem padrão, para os
  dois não divergirem.
- Se a leitura do `sandbox-options.txt` não for possível, a alternativa é aceitar a #246 como está
  (sem marca nessas opções) e registrar a limitação na tela.
