# ADR-0008: Acesso ao SQLite com Drizzle ORM e `node:sqlite`

**Status:** Aceito
**Data:** 2026-12-06 (confirmado pelo spike F0-14 em 2026-12-07)
**Decisores:** Mantenedores do projeto

## Contexto

O SQLite guarda usuários, 2FA, sessões, atividade, grupos de mudanças, operações e amostras de
métricas (PRD §11.3). A biblioteca de acesso está em aberto (§16 #8). Requisitos: consultas
tipadas, migrações versionadas, acesso rápido para um único processo, modo WAL e uma imagem que
compile sem surpresas (módulos nativos são uma causa comum de falha no build do Docker).

A primeira versão deste ADR escolheu o Drizzle com better-sqlite3 e pediu para preferir o driver
nativo `node:sqlite` se o Drizzle tivesse suporte estável. O spike F0-14 ([#17](https://github.com/moraesrayanne/district-zero/issues/17))
testou essa possibilidade.

## Decisão

Usar **Drizzle ORM** com o módulo **`node:sqlite`** do Node 26 (driver `drizzle-orm/node-sqlite`),
migrações geradas pelo `drizzle-kit` e versionadas no repositório, em modo WAL. Sem módulo nativo
na imagem.

Condições da escolha:

- **Versões fixas, sem `^`:** `drizzle-orm` e `drizzle-kit` em `1.0.0-rc.6`. O driver
  `node-sqlite` só existe na linha 1.0 do Drizzle, que ainda está em release candidate (a versão
  `latest` do npm, 0.45.4, não tem o driver). Atualizar de propósito, lendo as notas de versão.
- **Validação com o Zod pelo próprio Drizzle:** `drizzle-orm/zod` (`createSelectSchema` e
  similares) funciona com o Zod 4 do projeto. Não é preciso o pacote `drizzle-zod`.
- **Saída de emergência:** se o `node:sqlite` ou o Drizzle 1.0 derem problema, trocar para
  better-sqlite3 (opção B) exige mudar o módulo de conexão e o migrador (`drizzle-orm/better-sqlite3`);
  o esquema (`sqlite-core`) e as consultas são os mesmos. Essa troca não foi testada neste spike.

## Opções consideradas

### Opção A: Drizzle + `node:sqlite` (escolhida)

| Dimensão           | Avaliação                                                                            |
| ------------------ | ------------------------------------------------------------------------------------ |
| Complexidade       | Baixa; nenhuma dependência nativa                                                    |
| Segurança de tipos | Alta (esquema em TypeScript)                                                         |
| Migrações          | Geradas pelo `drizzle-kit`, SQL revisável; `migrate()` síncrono na inicialização     |
| Estabilidade       | Média: `node:sqlite` é "Stability 1.2, release candidate" no Node 26; Drizzle 1.0 RC |
| Imagem             | Nada a compilar nem a baixar além do próprio Node                                    |

### Opção B: Drizzle + better-sqlite3

**Prós:** driver mais antigo e muito usado; Drizzle estável (0.45.x) tem o driver.
**Contras:** módulo nativo na imagem (binário pronto ou compilação com compilador no build);
uma dependência a mais para atualizar a cada versão do Node. Não foi testada, porque a A funcionou.

### Opção C: Kysely + SQLite, migrações escritas à mão

**Prós:** excelente query builder tipado, muito próximo do SQL.
**Contras:** tipos do esquema e migrações mantidos em sincronia à mão.

### Opção D: Prisma

**Prós:** ferramentas maduras.
**Contras:** runtime e etapa de geração mais pesados; mais do que um SQLite pequeno precisa.

### Opção E: `node:sqlite` puro, com SQL em strings

**Prós:** sem ORM.
**Contras:** resultados sem tipos; migrações feitas à mão.

## Resultado do spike

Protótipo na branch `spike/f0-14-drizzle-node-sqlite` (não vai para a `develop`; o esquema de
verdade é da E1-04): tabelas `users` e `sessions`, uma migração gerada, abertura do banco com
migração, 6 testes do Vitest.

Ambiente: Node 26.14.0 (SQLite 3.54.1 embutido), `drizzle-orm` e `drizzle-kit` 1.0.0-rc.6, Zod 4.6.7,
Windows 11.

| Critério da issue         | Resultado                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Estabilidade e aviso      | Documentação do Node 26: "Stability 1.2 - Release candidate". `import 'node:sqlite'` no Node 26.14.0 não imprime aviso; o Node 24.14.1 imprime `ExperimentalWarning`.                            |
| Migrações                 | `drizzle-kit generate` gerou `migration.sql` e `snapshot.json`; `migrate()` rodou ao abrir o banco, é idempotente e os dados continuaram depois de fechar e reabrir o arquivo.                   |
| Transações síncronas      | `db.transaction()` é síncrona. Ler o usuário, conferir o passo TOTP e gravar o passo na mesma transação funciona (a E3-04 pode usar), e um erro dentro dela desfaz tudo.                         |
| WAL e `busy_timeout`      | `PRAGMA journal_mode = WAL` e `PRAGMA busy_timeout = 5000` (e `foreign_keys = ON`) aplicados e conferidos na abertura.                                                                           |
| Cópia consistente         | `VACUUM INTO` e `backup()` do `node:sqlite` geraram cópias com a conexão aberta; as duas passam em `PRAGMA integrity_check` e têm os dados.                                                      |
| Pacote da API (esbuild)   | O `node:sqlite` fica como import externo (é do Node) e o resto, inclusive o Drizzle, entra no arquivo único: 228 kB com o protótipo. Não sobra módulo nativo para instalar.                      |
| Zod do `@dz/shared`       | `createSelectSchema(users)` de `drizzle-orm/zod` valida com o Zod 4.                                                                                                                             |
| Imagem `node:26-slim`     | Provada no CI: abrir banco, WAL, inserir, ler e `VACUUM INTO` num contêiner `--read-only` com `/tmp` gravável, sem aviso.                                                                        |
| Tamanho da imagem e tempo | Sem módulo nativo, o `drizzle-orm` (8,8 MB no disco, todo JavaScript) é a única adição na etapa `prod-deps`; o `drizzle-kit` (7,6 MB) é só de desenvolvimento. Medida da imagem: no CI da E1-04. |

### Imagem `node:26-slim`

Provada pelo CI (job `docker`, passo "Check node:sqlite inside the api image"): um contêiner da
imagem da API, com o usuário padrão, `--read-only` e `--tmpfs /tmp` como no compose, abriu um banco
em arquivo com o Node v26.14.0 da imagem, ligou o WAL, criou a tabela, inseriu, leu de volta e fez
`VACUUM INTO` para outro arquivo, sem nenhum aviso. O passo continua no CI e falha se isso quebrar.
Isso prova o `node:sqlite` na imagem; o Drizzle e as migrações dentro da imagem ficam para a E1-04.

### O que não foi provado neste spike

- **Protótipo completo (Drizzle, migrações) no Linux:** o protótipo rodou só no Windows; no Linux
  só o `node:sqlite` foi provado, pelo passo do CI.
- **`sqlite3 .backup` pela linha de comando:** não testado aqui (nada na VPS foi tocado).
- **Opção B:** não testada.

## Análise dos trade-offs

Dois riscos, ambos de maturidade e não de funcionamento: o `node:sqlite` está em release candidate
no Node 26 e o Drizzle 1.0 ainda é RC. O que pesa a favor da A é que o dashboard tem dois usuários
e um processo, a troca para better-sqlite3 é pequena e contida (um módulo), e a A elimina uma
classe inteira de falhas do build Docker. Por isso o risco foi aceito, com as versões fixas.

## Consequências

- Fica mais fácil: nenhum módulo nativo no SQLite; imagem e CI mais simples; repositórios tipados e
  migrações revisáveis nos PRs.
- Fica mais difícil: acompanhar duas coisas ainda em RC (`node:sqlite` e Drizzle 1.0); as pastas de
  migração precisam ser copiadas para a imagem (o `migrate()` lê os arquivos em tempo de execução).
- O único módulo nativo que sobrava era o do argon2. A E3-02 o dispensou: o hash de senha usa o
  `crypto.argon2` do Node, que a documentação do Node 26 não marca como experimental. A API não
  tem módulo nativo.
- A API é síncrona no acesso ao banco, como seria com o better-sqlite3: consultas lentas bloqueiam
  o processo, então ficam curtas e com índices.
- Rever quando o `node:sqlite` virar "Stable" na documentação do Node e o Drizzle 1.0 virar a
  versão `latest`; então trocar `1.0.0-rc.x` pela versão estável.

## Cópia consistente do banco (PRD §13 item 3)

Nunca copiar o arquivo `.db` com a API rodando: com o WAL, o arquivo sozinho pode estar
inconsistente. Formas de cópia consistente:

- **De dentro da API** (verificada no spike): `VACUUM INTO '<destino>'` ou `backup(db, '<destino>')`
  do `node:sqlite`. O resultado é um arquivo único, sem `-wal`.
- **Do script de backup na VPS** (item de infraestrutura do PRD §13.3): `sqlite3 <banco> ".backup '<destino>'"`,
  que é o comando já previsto no PRD. Exige o programa `sqlite3` na VPS; conferir isso na F1, junto
  com a trava do backup.

O contêiner da API usa a imagem slim, que não traz o programa `sqlite3`; por isso a cópia feita
pela própria API é a alternativa quando o script de backup não puder chamar o `sqlite3`.

## Itens de ação

1. [x] Teste rápido: tabelas de usuários e sessões, uma migração, uma consulta (spike F0-14).
2. [x] Documentar o comando de cópia consistente para o item de infraestrutura §13.3.
3. [x] E1-04: fixar `drizzle-orm` e `drizzle-kit` em `1.0.0-rc.6`, copiar as migrações para a
       imagem da API (o `build.mjs` as coloca em `dist/migrations`) e provar, no job `docker` do
       CI, a migração na inicialização e a persistência do banco num volume com o contêiner
       recriado.

## Referências

- Documentação do Node 26: [módulo `node:sqlite`](https://nodejs.org/download/release/v26.13.1/docs/api/sqlite.html)
- SQLite: "Write-Ahead Logging", "VACUUM INTO" e "Online Backup API"
