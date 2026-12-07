# Guia para escrever as issues

Cada tarefa do [backlog](backlog.md) vira uma issue. A linha do backlog diz **o quê**; a issue
precisa dizer também **como**, **o que pode dar errado** e **como provar que ficou pronto**, para
que quem pegar a tarefa (pessoa ou Claude) não precise redescobrir o contexto.

## Como trabalhar

1. **Estudar antes de escrever.** Para cada tarefa, ler:
   - os requisitos do PRD que ela cobre;
   - os ADRs e as seções da arquitetura citados;
   - a [estrutura de pastas](folder-structure.md), para indicar onde o código fica;
   - as telas e o Specs do design, quando a tarefa tem interface;
   - as tarefas de que ela depende e as que dependem dela, para não deixar buracos nem repetir
     trabalho.
2. **Um épico por vez.** Escrever as issues de um épico, mostrar para a mantenedora, ajustar e só
   então criar no GitHub. Nada é criado sem o "ok" dela.
3. **Dúvida não vira suposição.** O que os documentos não respondem vai para "Decisões em aberto"
   na issue, com uma recomendação, em vez de ser decidido em silêncio.
4. **Repositório público.** Nenhuma issue traz IP, hostname, senha, chave, token, nome real de
   jogador ou trecho real de arquivo de configuração do servidor.

## Modelos no GitHub

Ao clicar em "New issue", o GitHub oferece os modelos de [`.github/ISSUE_TEMPLATE/`](../.github/ISSUE_TEMPLATE/):
Tarefa, Épico, Spike e Bug. Issue em branco fica desligada, e vulnerabilidade de segurança não
vira issue pública: o link da política de segurança aparece na mesma tela. Os modelos seguem os
formatos abaixo, e cada um já vem com a label de `type:*` certa. A label de camada (`layer:*`)
é acrescentada na hora.

## Labels

Os nomes são em inglês. Toda issue leva uma label `type:*` (o modelo já a coloca) e, quando
a camada é conhecida, uma `layer:*`.

| Label              | Quando usar                                                                      |
| ------------------ | -------------------------------------------------------------------------------- |
| `type:task`        | Tarefa do backlog, um PR                                                         |
| `type:epic`        | Épico: agrupa as tarefas como sub-issues e não recebe PR                         |
| `type:spike`       | Investigação com tempo limitado, que termina numa decisão registrada             |
| `type:bug`         | Algo que não funciona como esperado                                              |
| `layer:shared`     | Contratos e tipos em `packages/shared`                                           |
| `layer:api`        | API Fastify em `apps/api`                                                        |
| `layer:controller` | Controlador do Docker em `apps/controller`                                       |
| `layer:web`        | Interface React em `apps/web`                                                    |
| `layer:e2e`        | Testes de ponta a ponta (adiados para a F3, ADR-0013)                            |
| `layer:docs`       | Documentação                                                                     |
| `layer:infra`      | Repositório, CI, Docker e ferramentas                                            |
| `layer:ops`        | Ação na VPS: só acontece com o "sim" explícito da mantenedora                    |
| `accessibility`    | Barreira para pessoas com deficiência; combina com qualquer `type:*` e `layer:*` |

Uma issue que mexe em mais de uma camada leva mais de uma `layer:*`. As labels padrão do GitHub
(`good first issue`, `help wanted`, `question` etc.) seguem o significado delas.

## Modelo: tarefa

```markdown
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

- O que nunca pode ir para log, resposta ou Git; o que precisa de tempo constante, limite de
  tentativas etc. (omitir a seção se não houver nada).

## Testes

- [ ] Unidade: casos …
- [ ] Integração: casos …
- [ ] E2E: caso … (quando houver)

## Critérios de aceite

- [ ] Dado …, quando …, então …

## Depende de

- #<n> [ID] título

## Decisões em aberto

- Pergunta → recomendação e motivo (omitir se não houver).

## Referências

- Links para padrões, RFCs ou documentação externa usados.
```

## Modelo: épico

```markdown
## Objetivo

O que o épico entrega para quem usa o dashboard.

## Requisitos do PRD

- <ID>: resumo

## Critérios de aceite do MVP ligados a este épico

- §15 #<n>: …

## Ordem das tarefas

contrato (shared) → back (api/controller) → front (web)

## Fora do escopo

- …
```

As tarefas aparecem no épico como sub-issues.

## Modelo: spike (investigação)

```markdown
## Pergunta

O que precisa ser decidido.

## Opções

- A: … · B: …

## Critérios de escolha

Desempenho, tamanho, licença, acessibilidade…

## Limite de tempo

Ex.: 1 dia.

## Resultado esperado

A decisão registrada (ADR novo ou atualização do backlog) e, se fizer sentido, um protótipo
descartável.
```

## Exemplo completo: E3-04

```markdown
## Contexto

Épico: #<E3> · PRD: AUT-01, AUT-02, §10 · Arquitetura: §4.3 (tabela users), §8 (Segurança)
· ADR: 0002 · Design: telas L2/L3 e P3 (só como referência; as telas são da E3-10 e E3-11)

O login tem dois fatores: a senha (E3-03) e o código de 6 dígitos do app autenticador.
Esta tarefa cria o núcleo do segundo fator, usado pelo login e pelo primeiro acesso (E3-06), pela reconfiguração do 2FA em Conta (E3-09) e zerado pela CLI (E3-05).

## Objetivo

Gerar e guardar o segredo TOTP de forma segura e verificar códigos, recusando reuso.

## Escopo

**Inclui:** gerar o segredo; montar a URI `otpauth://` (o QR code é desenhado no front);
cifrar e decifrar o segredo; verificar o código com janela de tolerância; recusar código
reutilizado.
**Não inclui:** contadores de tentativas e bloqueio (E3-03); fluxo do primeiro acesso e
rotas HTTP (E3-06); telas (E3-10, E3-11); redefinição pela CLI (E3-05).

## Abordagem técnica

- Funções puras do TOTP em `apps/api/src/modules/auth/totp.ts` (sem I/O): gerar o código de
  um passo, verificar com janela, montar a URI.
- Cifragem atrás de uma porta em `modules/auth/ports.ts` (`SecretCipher`), implementada em
  `apps/api/src/platform/crypto/` com `node:crypto`.
- Parâmetros (RFC 6238), fixos para funcionar em qualquer app autenticador:
  HMAC-SHA1, 6 dígitos, passo de 30 s. Segredo de 20 bytes aleatórios
  (`crypto.randomBytes`), exibido em Base32.
- URI: `otpauth://totp/District%20Zero:<usuário>?secret=<base32>&issuer=District%20Zero`
  `&algorithm=SHA1&digits=6&period=30`.
- Janela: aceita o passo atual e ±1 (tolera até 30 s de diferença no relógio do celular).
- Reuso: a coluna "último passo aceito" da tabela `users` guarda o passo do último código
  válido; só é aceito um código cujo passo seja **maior** que o guardado. Verificar e gravar o
  novo passo na mesma transação do SQLite.
- Cifragem do segredo: AES-256-GCM, com vetor de inicialização novo a cada gravação; guardar
  versão, IV, tag e texto cifrado. A chave (32 bytes) vem de uma variável de ambiente
  (`DZ_TOTP_KEY`) lida pelo `platform/config`; a API não sobe sem ela em produção.
- O relógio entra pela porta de relógio que já existe (`platform/clock`), para os testes
  controlarem o tempo.

## Regras e casos de borda

- Código que não tem exatamente 6 dígitos é recusado já no contrato (Zod), sem chegar ao TOTP.
- Usuário sem segredo (antes do primeiro acesso ou depois da redefinição pela CLI) não passa
  pela verificação: o fluxo o manda para o primeiro acesso.
- Dois logins quase simultâneos com o mesmo código: só um vence (garantido pela transação).
- Um código errado conta como tentativa falha para o bloqueio da E3-03 (esta tarefa só
  devolve "inválido"; a contagem é de lá).

## Segurança

- Nunca registrar em log o segredo, a URI ou o código digitado.
- Comparar o código em tempo constante (`crypto.timingSafeEqual`).
- Um backup do banco sozinho não revela os segredos: sem a chave do ambiente, eles são
  ilegíveis.
- A chave nunca entra no Git; o `.env.example` traz só o nome da variável e como gerar uma
  (`openssl rand -base64 32`).

## Testes

- [ ] Unidade: vetor de teste da RFC 6238 (segredo ASCII `12345678901234567890`, T = 59 s →
      `287082` com 6 dígitos).
- [ ] Unidade, com relógio falso: aceita o passo atual, o anterior e o seguinte; recusa ±2.
- [ ] Unidade: recusa código de passo igual ou menor que o último aceito.
- [ ] Unidade: a URI tem issuer, usuário e parâmetros corretos e escapados.
- [ ] Integração (SQLite em memória): cifrar → gravar → ler → decifrar devolve o segredo;
      decifrar com outra chave falha com erro claro; dois pedidos concorrentes com o mesmo
      código, só um aceito.

## Critérios de aceite

- [ ] Dado um segredo cadastrado, quando chega o código atual do app, então é aceito.
- [ ] Dado um código já aceito, quando ele chega de novo dentro da janela, então é recusado.
- [ ] Dado o banco copiado sem a variável `DZ_TOTP_KEY`, então os segredos não podem ser lidos.
- [ ] Nenhum segredo ou código aparece nos logs dos testes.

## Depende de

- #<n> [E3-02] Tabelas users e sessions + CLI

## Decisões em aberto

- Biblioteca (`otpauth`) ou implementação própria com `node:crypto`? → Recomendo a
  implementação própria: são poucas linhas, sem dependência a mais num ponto sensível, e o
  vetor da RFC garante que está certa.

## Referências

- RFC 6238 (TOTP) e RFC 4226 (HOTP)
- Formato de URI dos apps autenticadores: "Key Uri Format" (google-authenticator)
```
