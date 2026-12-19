# ADR-0018: Perfis de permissão: Administrador e Operador

**Status:** Aceito
**Data:** 2026-12-19
**Decisores:** Mantenedores do projeto
**Substitui em parte:** PRD §3 e §4 (usuários de "acesso idêntico", "sem papéis diferentes")
**Épico:** E18 (#394)

## Contexto

O PRD foi escrito para dois usuários do mesmo nível: a seção 3 deixou "perfis de permissão" de fora
("com dois usuários do mesmo nível, esses recursos não são necessários") e a seção 4 diz que ambos
são administradores de acesso idêntico, sem papéis diferentes.

A situação mudou. O irmão da mantenedora vai entrar no dashboard para **ligar, desligar e reiniciar o
servidor nos horários dele**: o desligamento automático (DES-*) só funciona bem se qualquer
um dos dois puder ligar quando quiser. Mas ele não deve instalar nem remover mods, que é a ação com
mais risco para o mundo salvo, nem mexer no que a mantenedora cuida (mundo, backups, log e o
desligamento automático).

O que pesa na decisão:

- São **duas pessoas**, e a regra é conhecida de antemão. Não há necessidade de um sistema de papéis
  genérico.
- Esconder um botão não protege nada: quem tem a sessão pode chamar o endereço da API direto.
  A regra precisa valer **no servidor**.
- Tudo o que dá para fazer na VPS por SSH continua só com quem tem SSH. O dashboard não pode abrir um
  caminho mais largo do que o perfil permite.
- O repositório é público e o dashboard roda em uma VPS pequena: a solução tem de ser simples de
  testar e de manter, sem tabelas novas de permissões.

## Opções

| Opção                                                                                | Avaliação                                                                                                                                                               |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Dois perfis fixos (Administrador e Operador), definidos no código                 | **Escolhida.** Cobre o caso real, cabe numa coluna do usuário e numa tabela de regras versionada no código e testada rota por rota.                                     |
| B. Permissões por área (uma caixa de marcar por tela ou por ação, para cada usuário) | Descartada. Dá flexibilidade que ninguém pediu, multiplica os casos de teste e exige uma tela de gestão. Se a necessidade aparecer, o perfil fixo é o ponto de partida. |
| C. Perfis criados pela tela, com permissões escolhidas na hora                       | Descartada. Pede tela de gestão, mais estados para conferir e mais superfície de ataque, para dois usuários.                                                            |
| D. Manter o acesso idêntico e combinar de boca que o irmão não mexa nos mods         | Descartada. Nada impede um clique errado, e o dashboard existe justamente para ter proteções que não dependem de lembrar.                                               |

## Decisão

Opção A: **dois perfis fixos**, sem tela de "criar perfil" e sem caixas de marcar uma a uma.

- **Administrador** (`admin`): tudo o que existe hoje.
- **Operador** (`operator`): liga, desliga e reinicia o servidor, usa o "Desfazer as últimas mudanças",
  vê o que não é de gestão e não mexe em mais nada. O nome "Operador" pode ser trocado sem mudar a
  decisão.

### O que cada perfil pode

| Área                                | Administrador                                | Operador                                                                           |
| ----------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------- |
| Ligar, desligar e reiniciar         | Sim                                          | Sim                                                                                |
| "Desfazer as últimas mudanças"      | Sim                                          | Sim, com a senha pedida e a ação na Atividade (AUT-07)                             |
| Painel, jogadores e histórico       | Sim                                          | Sim                                                                                |
| Atividade                           | Sim                                          | Sim                                                                                |
| Mundo                               | Ver e editar                                 | Só ver (nenhuma opção é editável)                                                  |
| Mods                                | Ver, instalar, remover e descartar pendência | Só ver: lista, detalhes e Workshop (sem instalar, remover nem descartar pendência) |
| Alerta de backup no Painel          | Sim, com as ações                            | Só ver, sem link para Backups e sem botão de dispensar                             |
| Tela Backups e "Criar backup agora" | Sim                                          | Não                                                                                |
| Log do jogo                         | Sim                                          | Não                                                                                |
| Desligamento automático             | Ver e configurar                             | Só ver o estado e a contagem regressiva no cartão                                  |
| Trocar a própria senha e o 2FA      | Sim                                          | Sim                                                                                |

O Operador continua com login, senha e 2FA como todo mundo.

### Como a regra vale

- **Na API.** Toda rota restrita responde `403` para o Operador, mesmo chamada direto, e a tentativa
  negada vai para a Atividade com o autor certo. A verificação fica em **um ponto só**, usado por todas
  as rotas restritas, e não espalhada rota por rota. A sessão já informa o perfil, para a verificação
  não depender de uma ida extra ao banco.
- **No front.** Esconde ou desabilita o que a pessoa não pode usar, com a explicação em texto (por
  exemplo, "Seu perfil só pode ver os mods"). Isso é conforto, não proteção.
- **Nas mudanças pendentes.** O Operador não cria nem descarta mudanças de mod, mas as que um
  Administrador deixou pendentes continuam sendo aplicadas na partida, como hoje, quando ele liga o
  servidor.

### Quem tem qual perfil

- Cada usuário tem **um** perfil. Os usuários existentes viram **Administrador** na migração, sem ação
  manual.
- **A mudança de perfil é só pela CLI administrativa** nesta versão, a mesma que cria contas e redefine
  senha e 2FA (executada por quem tem acesso à VPS). **Não há tela de gestão de perfis.** A criação de
  conta ganha a opção de definir o perfil.
- **O último Administrador não pode ser rebaixado**, para não deixar o dashboard sem quem o gerencie.
- Toda mudança de perfil e toda tentativa negada aparecem na Atividade (ATV-02).

## Consequências

- O PRD passa a ter dois perfis (§3, §4 e os requisitos AUT-10 e AUT-11), e a regra de AUT-07 continua
  valendo para as ações sensíveis de cada perfil.
- O banco ganha uma coluna de perfil no usuário, e a sessão passa a carregá-lo (#398).
- A CLI ganha a definição e a mudança do perfil (#400).
- A API ganha o ponto único de verificação e o `403` nas rotas restritas, com um teste que chama cada
  rota restrita com cada perfil (#399).
- O front passa a esconder, explicar e deixar em leitura o que o Operador não pode usar (#401).
- Permissões mais finas por área ficam para depois, se aparecer a necessidade. Não há como um
  Administrador mudar o perfil de alguém pelo dashboard; quem precisar faz isso por SSH.
- A conta do Operador é mais um alvo de login. Ela tem o mesmo bloqueio por tentativas, a mesma senha e
  o mesmo 2FA, e o que ela alcança é menor.

## Fora do escopo

Cadastro público, convites ou e-mail; perfis criados pela tela; permissões diferentes por mod ou por
arquivo.
