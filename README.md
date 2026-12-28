# MHost — Painel Moderno de Hospedagem & Revenda (Open-Source)

**MHost** é um painel de controle moderno, intuitivo e multi-nível para gerenciamento de servidores Linux, revendas, clientes, sites, e-mails, bancos de dados, DNS e segurança — criado por **[Ricardo Macari](https://macari.com.br)** como alternativa moderna e open-source a painéis proprietários.

---

## Principais Recursos

- **Hierarquia real em 3 níveis (RBAC no backend):**
  - **Root (Admin Total):** gestão completa do servidor, Sub-Admins, firewall, PHP, atualizações de segurança LTS, logs globais e migrações.
  - **Revenda (Sub-root):** cria e gerencia seus próprios clientes, planos e domínios.
  - **Cliente:** controle completo dos seus sites, e-mails, bancos, DNS, Laravel, Node.js, Docker e logs do domínio.
  - **Acesso em 1 clique (Impersonation):** Root acessa qualquer Revenda ou Cliente e Revendas acessam seus Clientes com pilha de retorno (`Root → Revenda → Cliente`).
- **Planos & Cotas escaláveis:** criação/edição/remoção em GB ou MB, busca e alternância Cards/Lista, além de modais inline `+ Novo`.
- **DNS & Zonas Unificado:**
  - **Conta Cloudflare por usuário** (AES-256-GCM) com gestão de registros, Purge Cache, Modo Dev, Under Attack e botão *Apontar para este servidor*.
  - **DNS Local (BIND9)** sob demanda (instalação global restrita ao Root).
- **E-mail, Webmail & Anti-Spam:**
  - **Webmail (Roundcube)** por caixa, **Autoconfig Apple (`.mobileconfig`)** e instruções IMAP/SMTP.
  - **Anti-Spam Global (Rspamd + Redis Bayes + ClamAV)** com limiares editáveis, Blacklist/Whitelist e auto-atualização.
- **Apps Modernos:** módulo **Laravel** (`/public`, Artisan 1-clique, `.env` com backup), **Node.js (PM2)**, **Docker** e **phpMyAdmin**.
- **Segurança Hardened:**
  - Whitelist de IP anti-bloqueio, 4 perfis rápidos de Firewall + **Modo Sob Ataque integrado à Cloudflare**;
  - Rate-limiting contra brute-force no login, cookies `HttpOnly` assinados, senhas com `scrypt`, tokens criptografados com **AES-256-GCM**, headers HSTS/X-Frame-Options/nosniff;
  - **Logs & Auditoria** imutáveis por perfil e logs de serviços ao vivo.
- **Notificações Multi-Canal:** Sino + Web Notifications no navegador, **E-mail via SMTP Autenticado (`nodemailer` + SSL/TLS)** e **WhatsApp (Orkesio / UAZAPI padrão, Evolution API ou Webhook)**.
- **Migração Universal com Autodetecção:** detecta automaticamente **Plesk**, **cPanel / WHM**, **DirectAdmin**, **CyberPanel**, painéis Linux e **Linux sem painel (Nginx/Apache)**, migrando planos, revendas, clientes, arquivos, bancos, e-mails e regras Rspamd — com **Cutover Seguro de DNS na Cloudflare** após confirmação explícita.

---

## Requisitos

- **Servidor:** Ubuntu 24.04 LTS (64-bit)
- **Runtime:** Node.js 22+ e `pnpm`
- **Motor Linux:** Nginx + Apache2 + PHP-FPM + MariaDB + Exim4 + Dovecot + Rspamd + Fail2ban (via base open-source HestiaCP)

## Instalação Rápida (Desenvolvimento / VPS)

```bash
cp .env.example .env.local
# Edite .env.local com suas credenciais iniciais
pnpm install
pnpm build
pnpm start
```

---

## Autor, Créditos & Licença

- **Autor:** [Ricardo Macari](https://macari.com.br)
- **Base / Motor Open-Source:** Baseado no fork open-source **[HestiaCP](https://github.com/hestiacp/hestiacp)** (GPL-3.0).
- **Licença:** Este projeto é software livre licenciado sob a **GNU General Public License v3.0 (GPL-3.0)** — veja o arquivo [LICENSE](./LICENSE) para detalhes.
