# ADR-0004: Pendências salvas como intenções, em grupos de mudanças

**Status:** Aceito
**Data:** 2026-12-06
**Decisores:** Mantenedores do projeto

## Contexto

Com o servidor ligado, as mudanças esperam o jogo desligar (PRD §7.1). O jogo reescreve o
`district.ini` ao encerrar, e os administradores podem editá-lo na VPS, então o que foi guardado
antes pode estar desatualizado na hora de aplicar (§7.3: reler, trocar só três linhas, nunca
regravar uma cópia antiga). As pendências têm autor, podem ser descartadas uma a uma (§7.2), e
"Desfazer as últimas mudanças" precisa devolver as chaves alteradas no último ciclo, nos dois
arquivos (§6.2.3).

## Decisão

- Uma pendência é uma **intenção**, não conteúdo de arquivo: `mod.install {workshopId, title,
modIds, maps, requires}`, `mod.remove {workshopId, title, modIds, maps}` (os Mod IDs e os mapas
  são guardados na criação, a partir da lista de instalados, para aplicar não precisar ler a pasta
  da Workshop e para a tela mostrar o que vai sair), `sandbox.set {key, value, expectedPrevious, name, valueText, previousText}`
  (um por chave; o pedido do Mundo entra todo no mesmo grupo, ver "Rever" abaixo).
- As mudanças pertencem a um **grupo de mudanças** (change set): o grupo aberto reúne as
  pendências; aplicar fecha o grupo e registra, **por chave e no grupo** (`applied_keys`), o valor
  que estava no arquivo logo antes da gravação (`previous`) e o que foi gravado (`applied`), porque
  várias intenções do mesmo grupo mexem na mesma linha (`Mods=`). Há no máximo **um grupo aberto**
  (`pending` ou `applying`); o estado `applying` permite retomar sem erro uma aplicação
  interrompida por um reinício da API.
- **Aplicar** = reler o arquivo atual → calcular os novos `Mods=`, `WorkshopItems=` e `Map=` (ou
  as chaves do sandbox) a partir dos valores atuais do arquivo mais as intenções, com a ordem de
  dependências e a regra do mapa antes de `Muldraugh, KY` → validar → copiar → gravar de forma
  atômica. Só essas linhas mudam.
- **Desfazer** = um novo grupo de mudanças com o inverso do último aplicado (devolver os valores
  `previous` das mesmas chaves), aplicado pelo mesmo caminho. Histórico mais antigo continua sendo
  tarefa de SSH.
- **Dois usuários**: criar uma mudança quando o outro usuário tem pendências mostra um aviso. Uma
  mudança numa chave que já tem pendência de outra pessoa é recusada com um conflito que diz quem é
  o autor, a menos que o usuário escolha explicitamente substituí-la (o que fica registrado).
- Se um `sandbox.set` encontrar no arquivo um valor diferente de `expectedPrevious`, a mudança é
  aplicada mesmo assim, mas a Atividade registra que o arquivo tinha sido alterado fora do
  dashboard.

## Opções consideradas

### Opção A: intenções em grupos de mudanças (escolhida)

| Dimensão     | Avaliação                                                  |
| ------------ | ---------------------------------------------------------- |
| Complexidade | Média                                                      |
| Segurança    | Alta: sempre calculado sobre o arquivo como ele está agora |
| Desfazer     | Natural (intenções inversas)                               |

### Opção B: guardar o arquivo inteiro desejado

**Prós:** aplicar é trivial.
**Contras:** grava uma cópia antiga por cima de um arquivo que o jogo ou um administrador
alterou, exatamente o que a §7.3 proíbe.

### Opção C: guardar um diff/patch de texto

**Prós:** genérico.
**Contras:** o patch falha ou se aplica errado quando o arquivo mudou por baixo; mais difícil
mostrar "quem mudou o quê" e descartar uma mudança só.

## Análise dos trade-offs

Intenções carregam significado ("instalar X"): é o que a interface lista, o que a Atividade
registra e o que pode ser descartado ou invertido. Elas são recalculadas sobre o arquivo atual,
então não atropelam edições externas. O custo é que cada tipo de intenção precisa da sua própria
lógica de aplicação, mas são só três, e essa lógica fica no `core/`, puro e fácil de testar.

## Consequências

- Fica mais fácil: o alerta "Alterações pendentes", o descarte por autor, o desfazer, a detecção
  de conflitos.
- Fica mais difícil: a ordem de dependências precisa ser recalculada a partir do arquivo atual a
  cada aplicação.
- Resolvido na E12: o `sandbox.set` fica **um por chave**, no mesmo grupo de mudanças, e um pedido
  do Mundo com várias opções entra todo ou nada. A chave aplicada (`AppliedKey`) leva o arquivo
  (`serverIni` ou `sandboxVars`), e a Atividade resume o pedido numa linha.

## Itens de ação

1. [ ] Modelar as tabelas `change_sets` e `changes`.
2. [ ] Implementar aplicar e inverter para `mod.install` e `mod.remove` no `core/` (F1);
       `sandbox.set` na E12 (feito).
3. [ ] Testes: aplicar depois de uma edição externa numa linha não relacionada; depois de o jogo
       reescrever o arquivo; descartar uma de duas pendências; desfazer.
