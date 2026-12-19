# Perfis de permissão: Administrador e Operador

O dashboard tem dois perfis fixos ([ADR-0018](../adr/0018-permission-profiles.md), AUT-10 e AUT-11
do PRD). Este texto diz o que cada um pode, como criar uma conta de cada tipo, como mudar o perfil
de quem já existe e o que acontece quando o Operador tenta o que não pode.

> [!NOTE]
> Não existe tela para mudar perfis. A mudança é sempre pela CLI da API, dentro do contêiner, por
> quem tem acesso à VPS. O que o Operador vê na tela é conforto: quem decide é a API, que recusa o
> que o perfil não permite mesmo que alguém chame o endereço direto.

## O que cada perfil pode

| Área                                | Administrador                                | Operador                                                                                       |
| ----------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Ligar, desligar e reiniciar         | Sim                                          | Sim                                                                                            |
| "Desfazer as últimas mudanças"      | Sim, pedindo a senha                         | Sim, pedindo a senha                                                                           |
| Painel, jogadores e histórico       | Sim                                          | Sim                                                                                            |
| Atividade                           | Sim                                          | Sim                                                                                            |
| Mundo                               | Ver e editar                                 | Só ver (campos desabilitados)                                                                  |
| Mods                                | Ver, instalar, remover e descartar pendência | Só ver: lista, detalhes e Workshop                                                             |
| Mudanças pendentes no Painel        | Ver e descartar                              | Só ver                                                                                         |
| Alerta de backup no Painel          | Ver e marcar como visto                      | Só ver (sem "Marcar como visto")                                                               |
| Tela Backups e "Criar backup agora" | Sim                                          | Não (fora do menu; o endereço direto mostra a explicação)                                      |
| Log do jogo                         | Sim                                          | Não (fora do menu; o endereço direto mostra a explicação; o trecho da falha ao ligar continua) |
| Desligamento automático             | Ver e configurar                             | Só o estado e a contagem regressiva                                                            |
| Trocar a própria senha e o 2FA      | Sim                                          | Sim                                                                                            |

O Operador entra como todo mundo: senha e código do autenticador, com o mesmo bloqueio por
tentativas erradas.

Uma mudança de mod que um Administrador deixou pendente continua valendo quando o Operador liga o
servidor: ela é aplicada na partida, como sempre.

## Criar uma conta

Quem roda os comandos é a mantenedora, no terminal dela (a senha temporária aparece uma vez na saída
e nada que uma sessão automatizada execute deve registrá-la). Os comandos completos e o cuidado com a
senha temporária estão no [runbook de publicação](release.md), seção 8.

```bash
cd <pasta-do-dashboard>

# Administrador (é o perfil de quem entra sem --role)
docker compose -f deploy/compose.yaml exec api node dist/cli.js create-user <usuario>

# Operador
docker compose -f deploy/compose.yaml exec api node dist/cli.js create-user <usuario> --role operator
```

No primeiro acesso, a pessoa troca a senha temporária e cadastra o autenticador, igual para os dois
perfis.

## Mudar o perfil de quem já existe

```bash
# Rebaixar para Operador ou promover para Administrador
docker compose -f deploy/compose.yaml exec api node dist/cli.js set-role <usuario> operator
docker compose -f deploy/compose.yaml exec api node dist/cli.js set-role <usuario> admin
```

- A API passa a usar o perfil novo na hora, inclusive nas sessões abertas: a pessoa não precisa sair
  e entrar.
- **O último Administrador não pode ser rebaixado**: o comando recusa, para o dashboard nunca ficar
  sem quem o gerencie.
- Pedir o perfil que a conta já tem não muda nada e não registra nada.
- Quem existia antes dos perfis virou Administrador na atualização do banco, sem ação manual.

## O que fica registrado

Na Atividade:

- **Mudança de perfil** (`set-role`): uma linha do Sistema, "mudou o perfil de uma conta para ...".
- **Tentativa negada**: quando o Operador chama uma rota que o perfil dele não permite, a API
  responde `403` e a Atividade ganha uma linha no nome dele, por exemplo "tentou remover um mod, e o
  perfil dele não permite". Só vai o método e o caminho da rota, sem o conteúdo do pedido.

Se aparecer uma tentativa negada que o Operador não fez de propósito, é um sinal de que alguma tela
ofereceu algo que ele não pode usar: abra uma issue com o texto da Atividade.

## Quando o Operador diz que "não consegue"

| O que ele relata                                | O que é                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| "Não vejo Backups nem Log no menu"              | É o esperado. Os dois são só do Administrador.                                                    |
| "Os mods e o Mundo não deixam eu mexer"         | É o esperado: o aviso no alto da tela diz "Seu perfil só pode ver ...".                           |
| "Apareceu 'Seu perfil não permite fazer isso.'" | A API recusou uma ação. Se foi de propósito, nada a fazer; se não, veja a tentativa na Atividade. |
| "Preciso instalar um mod"                       | Peça a um Administrador, ou mude o perfil da conta pela CLI (`set-role`) enquanto for necessário. |

## Para quem mexe no código

- Cada rota que muda algo e exige sessão ativa declara `config: { permission: 'any' | 'admin' }`. Uma
  rota nova sem essa declaração faz a API falhar na partida e quebra o teste de rotas
  (`apps/api/src/app/composition-root.test.ts`), que também chama cada rota restrita como Operador e
  espera o `403`.
- Uma leitura (`GET`) sem declaração vale para os dois perfis. Se ela deve ser só do Administrador
  (como o log do jogo), declare `permission: 'admin'`.
- No front, `useIsOperator()` (em `features/auth`) diz se a tela deve esconder ou desabilitar algo, e
  `AdminOnly` (em `app/guards`) cobre uma tela inteira que é só do Administrador.
