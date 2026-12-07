---
name: Tarefa
about: Uma tarefa do backlog, com escopo, abordagem, testes e critérios de aceite
title: '[ID] '
labels: ['type:task']
---

<!--
Siga o docs/issue-guide.md. Troque [ID] no título pelo código da tarefa (ex.: E3-04) e
acrescente a label layer:* da camada. Apague os comentários e as seções que não se aplicam.
Nunca coloque IP, hostname, senha, chave, token, nome real de jogador nem trecho real de
arquivo de configuração do servidor.
-->

## Contexto

Épico: #<n> · PRD: <requisitos> · ADR: <links> · Design: <tela, se houver>

Por que esta tarefa existe e onde ela entra no fluxo (2 a 4 frases).

## Objetivo

O resultado, em uma frase.

## Escopo

**Inclui:** …
**Não inclui:** … (e qual tarefa cuida disso)

## Abordagem técnica

- Onde fica o código (caminhos da estrutura de pastas).
- Funções, portas, contratos e tabelas envolvidos.
- Regras e parâmetros importantes.
- Bibliotecas sugeridas, se houver, com o motivo.

## Regras e casos de borda

- Situações que mudam o comportamento (erros, limites, concorrência, horário).

## Segurança

- O que nunca pode ir para log, resposta ou Git (omitir a seção se não houver nada).

## Testes

- [ ] Unidade: casos …
- [ ] Integração: casos …

## Critérios de aceite

- [ ] Dado …, quando …, então …

## Depende de

- #<n> [ID] título

## Decisões em aberto

- Pergunta → recomendação e motivo (omitir se não houver).

## Referências

- Links para padrões, RFCs ou documentação externa usados.
