# Dashboard web (`@dz/web`)

Interface do painel: Vite, React, TanStack Router e Query, Tailwind v4 e shadcn. A visão geral do
projeto está no [README da raiz](../../README.md) e a arquitetura do front no
[ADR-0007](../../docs/adr/0007-frontend-spa-architecture.md).

## Rodar em desenvolvimento

```powershell
yarn workspace @dz/web dev
```

O Vite abre em `http://localhost:5173` e envia `/api` para `http://127.0.0.1:3000` (a API local).
Na raiz, `yarn dev` sobe a API e o front juntos.

## Sessão de exemplo e login de verdade

As telas protegidas só abrem com uma sessão ativa. Para a pessoa conseguir ver o Painel (que mostra
dados de exemplo) sem subir a API, o `yarn dev` usa uma **sessão de exemplo**: o usuário "Ray",
sem chamar nenhuma rota `/api/auth/*`.

Quem decide é a variável `VITE_DEV_FAKE_SESSION`, lida num único arquivo
([`dev-session.ts`](src/features/auth/dev-session.ts)) e ligada por padrão em
[`.env.development`](.env.development):

| Valor           | O que acontece                                                                 |
| --------------- | ------------------------------------------------------------------------------ |
| `true` (padrão) | Painel aberto direto, como "Ray". "Sair" leva ao login (sem API, só para ver). |
| `false`         | Login de verdade contra a API local: usuário, senha e código do autenticador.  |

Com a sessão de exemplo, **recarregar a página volta a entrar como "Ray"**: o "Sair" só vale até a
próxima recarga.

### Testar o login real

1. Suba a API local (`yarn workspace @dz/api dev`) e tenha um usuário nela (os comandos da CLI
   aparecem em `yarn workspace @dz/api cli --help`).
2. Desligue a sessão de exemplo, de um destes jeitos:

   - só nesta execução, sem mexer em arquivo:

     ```powershell
     $env:VITE_DEV_FAKE_SESSION = 'false'; yarn workspace @dz/web dev
     ```

   - de forma fixa na sua máquina: crie `apps/web/.env.development.local` com
     `VITE_DEV_FAKE_SESSION=false` (o Git ignora esse arquivo).

3. Abra `http://localhost:5173`: sem sessão, o app mostra o login.

O Painel tem a sua própria chave, `VITE_DASHBOARD_MOCK`. Ligada (o padrão no desenvolvimento), ele
mostra o servidor de exemplo do design. Para ver o servidor real da API
local (estado, jogadores, ligar, desligar e reiniciar), desligue-a junto com a sessão de exemplo, por
exemplo em `apps/web/.env.development.local`: `VITE_DEV_FAKE_SESSION=false` e
`VITE_DASHBOARD_MOCK=false`. As métricas continuam de exemplo nos dois modos. O build de produção
mostra sempre o servidor real, a menos que seja gerado com `VITE_DASHBOARD_MOCK=true`.

### Garantia de que não vai para produção

A sessão de exemplo só existe quando `import.meta.env.DEV` é verdadeiro. O `yarn build` remove todo
o código dela, e o `yarn test:dist` falha se qualquer pedaço aparecer no pacote final.

## Navegadores suportados

O `build.target` é o padrão do Vite 8 (`baseline-widely-available`): Chrome e Edge 111, Firefox 114 e
Safari 16.4 (iOS 16.4). As metas do PRD (§9) pedem as duas versões mais recentes de cada
navegador, que são mais novas que isso. A conferência nos navegadores e a medição de desempenho
seguem o roteiro de [`docs/quality.md`](../../docs/quality.md).

## Comandos

```powershell
yarn workspace @dz/web test        # Vitest (unidade, integração e componentes, com MSW)
yarn workspace @dz/web typecheck
yarn workspace @dz/web build
yarn workspace @dz/web test:dist   # confere o pacote gerado (rode o build antes)
```
