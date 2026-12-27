# MHost

Painel open-source, leve e direto ao ponto para gerenciar servidores Linux com **HestiaCP** (Nginx, PHP-FPM multi-versão, MariaDB, E-mail e SSL Let's Encrypt), com **migrador integrado a partir do Plesk**.

## Stack

- **Next.js 16 (App Router)** + **TypeScript** + **Tailwind CSS 4**
- **SQLite (`@libsql/client`)** + **Drizzle ORM** (banco local em `data/mhost.db`, criado automaticamente na primeira execução)
- **Adapters via SSH** para inspeção somente leitura do Plesk, gerenciamento de servidores HestiaCP e geração de roteiros de migração

## Como rodar localmente

```bash
pnpm install
pnpm dev
```

Acesse `http://localhost:3000`.

## Recursos atuais (v0.1)

- Telemetria em tempo real via SSH (CPU, RAM, disco, carga, sistema operacional)
- Inventário completo de servidores **Plesk** (domínios, versões de PHP, WordPress, bancos MariaDB/MySQL e contas de e-mail)
- Gerenciamento de servidores **HestiaCP** (listagem de usuários, sites, bancos, e-mails e criação rápida de domínios)
- Comando bootstrap 1-clique para provisionar **Ubuntu 24.04 LTS + HestiaCP** (sem BIND local, focado em DNS via Cloudflare)
- Planejador e gerador de script de migração seletiva **Plesk → HestiaCP**

## Licença

MIT
