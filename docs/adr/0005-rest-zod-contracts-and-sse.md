# ADR-0005: REST com contratos Zod compartilhados, SSE para tempo real

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

O PRD já escolhe HTTP + SSE e Zod compartilhado entre front e back (§11.2, §11.3). Falta definir
como o contrato é expresso e garantido: como o cliente web obtém os tipos, como a API valida e
serializa, e como os eventos SSE são tipados.

## Decisão

- **REST + JSON**, caminhos orientados a recurso em `/api` (`/api/server`, `/api/server/start`,
  `/api/mods`, `/api/changes`, `/api/activity`…).
- Os esquemas de requisição e resposta de cada endpoint ficam em `@dz/shared/api`. A API usa o
  `fastify-type-provider-zod` para validar a entrada e serializar a saída. O web usa um wrapper fino
  e tipado sobre o `fetch`, que em desenvolvimento valida as respostas com os mesmos esquemas.
- **Um único fluxo SSE** (`GET /api/events`) com uma união de eventos definida em
  `@dz/shared/events` (`server.state`, `server.progress`, `metrics.sample`, `players`, `alerts`,
  `changes`, `activity`, `mods.status`, mais o `heartbeat`, o sinal de vida enviado a cada ~15 s). Ao reconectar, o cliente
  refaz as consultas; os eventos não têm garantia de reenvio.
- Os erros seguem um formato único (`{ code, message, details? }`), com códigos estáveis que a
  interface traduz em mensagens em pt-BR.

## Opções consideradas

### Opção A: REST + Zod compartilhado (escolhida)

| Dimensão              | Avaliação                                       |
| --------------------- | ----------------------------------------------- |
| Complexidade          | Baixa                                           |
| Segurança de tipos    | De ponta a ponta, pelos esquemas compartilhados |
| Facilidade de depurar | Alta (curl, ferramentas do navegador)           |

### Opção B: tRPC

**Prós:** tipos de ponta a ponta sem duplicar esquemas.
**Contras:** acopla o cliente ao formato dos procedimentos do servidor; acrescenta uma camada de
framework sobre o Fastify; as assinaturas em tempo real precisariam do adaptador próprio dele; as
regras de CSRF e cache ficam menos óbvias.

### Opção C: OpenAPI primeiro, com geração de código

**Prós:** especificação formal, clientes gerados.
**Contras:** uma etapa de geração para um único consumidor que controlamos; o Zod já é a fonte da
verdade.

### Opção D: WebSocket em vez de SSE

**Prós:** bidirecional.
**Contras:** nada precisa de mensagens do cliente para o servidor nesse canal; o SSE reconecta
sozinho, funciona com cookies e passa por proxy HTTP comum.

## Análise dos trade-offs

Com um único cliente, que mora no mesmo repositório, esquemas compartilhados dão o principal
benefício do tRPC ou do OpenAPI (tipos dos dois lados) com o mínimo de maquinário. O REST mantém a
camada HTTP simples, o que importa para autenticação, CSRF e o Caddy.

## Consequências

- Fica mais fácil: adicionar endpoints; testar com `fastify.inject`; ler o tráfego no navegador.
- Fica mais difícil: não há documentação gerada da API (pode ser gerada depois a partir dos
  esquemas Zod, se necessário).
- Rever: se surgir um segundo cliente (por exemplo, um bot), gerar OpenAPI a partir dos esquemas.

## Itens de ação

1. [ ] Definir o formato e os códigos de erro em `@dz/shared`.
2. [ ] Definir a união de eventos SSE e um cliente tipado.
3. [ ] Configurar o Caddy para não reter `/api/events` em buffer; verificar com um teste de integração pelo Caddy (ADR-0013).
