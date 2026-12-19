# Política de segurança

## Como reportar uma vulnerabilidade

**Não abra uma issue pública, não comente em PRs e não publique detalhes em nenhum lugar aberto.**
Uma falha divulgada antes de ser corrigida pode ser usada contra quem administra um servidor.

Use o relato privado do GitHub:

1. Abra a aba **Security** do repositório.
2. Clique em **Report a vulnerability**
   ([ir direto ao formulário](https://github.com/moraesrayanne/district-zero/security/advisories/new)).
3. Descreva o problema.

Só quem mantém o projeto vê o relato. A conversa e a correção acontecem ali, em particular.

### O que incluir

- O que acontece e qual é o impacto (por exemplo: "alguém sem login consegue ver a lista de
  jogadores").
- Os passos para reproduzir, a versão ou o commit e a parte envolvida (front-end, API ou controller).
- Se tiver, uma sugestão de correção.

Não inclua senhas, tokens, chaves, IPs ou nomes reais de jogadores. Se for preciso mostrar um
exemplo, use valores inventados.

### O que esperar

Este é um projeto mantido por poucas pessoas, então os prazos são de melhor esforço. A ideia é:

1. confirmar o recebimento do relato;
2. avaliar e, se for uma falha real, corrigir na `develop` e publicar numa nova versão;
3. avisar você quando estiver corrigido e, se quiser, dar o crédito.

Pedimos que a divulgação pública espere pela correção.

## O que está no escopo

**Dentro do escopo:** o código deste repositório.

- o front-end (`apps/web`), a API (`apps/api`) e o controller (`apps/controller`);
- os contratos (`packages/shared`);
- os arquivos de publicação e de CI do repositório (Docker Compose, Caddy, workflows);
- por exemplo: falha no login ou no 2FA, sessões, permissões, execução de comandos, vazamento de
  dados e acesso indevido ao Docker ou aos arquivos do servidor.

**Fora do escopo:**

- o jogo **Project Zomboid** e seus mods (reporte ao desenvolvedor do jogo ou ao autor do mod);
- a Steam, o Docker, o Caddy e outras ferramentas de terceiros (reporte a elas; se a falha vem de
  uma dependência deste projeto, relate aqui para atualizarmos);
- a configuração de uma instalação específica (VPS, firewall, senhas de quem hospeda);
- ataques que exigem acesso físico ou que já dependem de a conta de quem administra estar
  comprometida.

## Versões suportadas

Recebe correção de segurança **a última versão publicada na `main`** (a tag `vX.Y.Z` mais recente).
Enquanto ainda não existe uma versão publicada, vale a branch `develop`. Versões antigas não
recebem correções: atualize para a última.

Veja como as versões são publicadas no [ADR-0012](docs/adr/0012-branches-and-releases.md).
