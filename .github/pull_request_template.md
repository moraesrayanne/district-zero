<!--
Título do PR: Conventional Commits, em inglês (ex.: "feat: add TOTP verification").
Ele vira o commit na develop (squash). Apague as seções e linhas que não se aplicam.
-->

## 📌 Resumo
<!-- Em 1 a 3 frases: o que este PR entrega e para quem. -->


Closes #

## 🎯 Contexto
<!-- Por que este PR existe? Qual problema resolve? -->

| | |
|---|---|
| **Issue / épico** | # |
| **PRD** | <!-- ex.: AUT-02, §10 --> |
| **ADR / arquitetura** | <!-- ex.: ADR-0002, architecture §4.3 --> |
| **Design** | <!-- ex.: tela L2 --> |

## 🛠️ O que mudou
<!-- Agrupe por parte do monorepo. -->
- **shared:**
- **api:**
- **controller:**
- **web:**
- **infra / CI:**
- **docs:**

## 🧭 Decisões
<!-- Escolhas feitas durante a tarefa, alternativas descartadas e o motivo.
Se uma decisão muda o PRD, a arquitetura ou um ADR, atualize o documento neste mesmo PR. -->


## 🖼️ Telas
<!-- Para mudanças de interface: computador e celular (corte de 767 px). -->
| Antes | Depois |
|---|---|
| | |

## 🧪 Como testar
<!-- Passos que quem revisa consegue repetir, com o simulador. -->
1.
2.

**Testes automatizados**
- [ ] Unidade
- [ ] Integração
- [ ] E2E com o simulador

## ⚠️ Riscos e impacto
<!-- Responda "não" quando não se aplicar; não apague a seção. -->
- **Banco:** tem migração? Ela só acrescenta (ADR-0012)?
- **Arquivos do servidor:** grava ou muda arquivos do jogo? Precisa da janela de validação (ADR-0010)?
- **Segurança:** mexe em login, sessões, permissões, segredos ou dados pessoais?
- **Contratos:** muda um esquema de `packages/shared` usado pelo front e pela API?
- **🔧 VPS:** exige alguma ação na VPS? Qual, e quem dá o "sim"?

## ✅ Checklist
- [ ] Título em Conventional Commits, em inglês
- [ ] Issue ligada e critérios de aceite dela atendidos
- [ ] Testes novos ou atualizados; o CI passou
- [ ] Interface em pt-BR; código, comentários e commits em inglês
- [ ] Acessibilidade: teclado, foco visível, contraste AA, ícone + texto em todo estado
- [ ] Documentação atualizada quando uma decisão mudou
- [ ] Nenhum segredo, senha, token, IP, hostname, nome real de jogador ou arquivo real de configuração

## 📝 Para quem revisa
<!-- Onde olhar com mais atenção, dúvidas abertas e o que ficou para depois (com link da issue). -->

