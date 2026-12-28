# Regras obrigatórias do projeto MHost (Ricardo)

1. **Autorização prévia obrigatória:** Toda criação, alteração ou pedido (código, servidor, VPS, arquivos, Git/GitHub ou configurações) precisa ser explicitamente autorizado pelo usuário antes de ser executado.
2. **Preview em HTML obrigatório para mudanças visuais:** Todo pedido visual (telas, componentes, layouts, cores, cards ou ajustes de interface) precisa apresentar um preview em HTML para ser aprovado pelo usuário antes da implementação.
3. **Zero decisões unilaterais:** Nenhuma decisão técnica, arquitetural, visual ou de infraestrutura pode ser tomada sem autorização prévia do usuário.
4. **Plano detalhado com revisão e checks antes da execução:** Todo pedido, antes de ser executado, precisa apresentar um plano detalhado contendo revisão prévia e checks anti-erros e anti-bugs.
5. **Controle de GitHub e Actions:** Não criar workflows de GitHub Actions nem fazer `git push` para o GitHub sem autorização explícita do usuário.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
