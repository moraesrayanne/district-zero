# ADR-0008: Acesso ao SQLite com Drizzle ORM

**Status:** Aceito (a confirmar num teste rápido)
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

O SQLite guarda usuários, 2FA, sessões, atividade, grupos de mudanças, operações e amostras de
métricas (PRD §11.3). A biblioteca de acesso está em aberto (§16 #8). Requisitos: consultas
tipadas, migrações versionadas, acesso rápido para um único processo, modo WAL e uma imagem que
compile sem surpresas (módulos nativos são uma causa comum de falha no build do Docker).

## Decisão

Usar **Drizzle ORM** com **better-sqlite3**, migrações geradas pelo `drizzle-kit` e versionadas no
repositório. Rodar em modo WAL. Confirmar num teste rápido que: a imagem compila em
`node:<lts>-slim`; as migrações rodam na inicialização; `drizzle-zod` (ou Zod escrito à mão) se
encaixa nos esquemas compartilhados.

Se, na hora de montar o projeto, o Drizzle tiver suporte estável ao driver nativo `node:sqlite`,
preferi-lo, para eliminar a dependência nativa.

## Opções consideradas

### Opção A: Drizzle + better-sqlite3 (escolhida)

| Dimensão           | Avaliação                       |
| ------------------ | ------------------------------- |
| Complexidade       | Baixa                           |
| Segurança de tipos | Alta (esquema em TypeScript)    |
| Migrações          | Geradas, SQL revisável          |
| Consumo            | Pequeno, sem processo de engine |

### Opção B: Kysely + better-sqlite3, migrações escritas à mão

**Prós:** excelente query builder tipado, muito próximo do SQL.
**Contras:** tipos do esquema e migrações mantidos em sincronia à mão.

### Opção C: Prisma

**Prós:** ferramentas maduras.
**Contras:** runtime e etapa de geração mais pesados; mais do que um SQLite pequeno precisa.

### Opção D: `node:sqlite` / better-sqlite3 puro, com SQL em strings

**Prós:** sem ORM.
**Contras:** resultados sem tipos; migrações feitas à mão.

## Análise dos trade-offs

O Drizzle mantém esquema, tipos e migrações num só lugar, com pouco custo em tempo de execução. O
Kysely é um segundo lugar muito próximo; a escolha entre os dois importa menos do que ter um, então
o teste deve ser curto.

## Consequências

- Fica mais fácil: repositórios tipados; migrações revisáveis nos PRs.
- Fica mais difícil: um módulo nativo na imagem (a menos que o `node:sqlite` seja viável).
- Rever: depois do teste rápido.

## Itens de ação

1. [ ] Teste rápido: tabelas de usuários e sessões, uma migração, uma consulta, build do Docker na
       imagem slim.
2. [ ] Documentar o comando de cópia consistente para o item de infraestrutura §13.3
       (`sqlite3 .backup`).
