# MHost — Painel Moderno de Hospedagem & Revenda (Open-Source)

**MHost** é um painel de controle moderno, intuitivo e multi-nível para gerenciamento de servidores Linux, revendas, clientes, sites, e-mails, bancos de dados, DNS e segurança — criado por **[Ricardo Macari](https://macari.com.br)** como alternativa moderna e open-source a painéis proprietários.

---

## Principais Recursos

- **Hierarquia real em 3 níveis (RBAC no backend):**
  - **Root (Admin Total):** gestão completa do servidor, Sub-Admins, firewall, PHP, atualizações de segurança LTS, logs globais e migrações.
  - **Revenda (Sub-root):** cria e gerencia seus próprios clientes, planos e domínios.
  - **Cliente:** controle completo dos seus sites, arquivos, e-mails, bancos, FTP, cron jobs, backups, DNS, Laravel, Node.js, Docker e logs.
  - **Acesso em 1 clique (Impersonation):** Root acessa qualquer Revenda ou Cliente e Revendas acessam seus Clientes com pilha de retorno (`Root → Revenda → Cliente`).
- **Suíte Completa de Webhosting no Domínio:**
  - **Gerenciador de Arquivos** (navegar, editar, criar pasta/arquivo, upload até 50 MB, extrair `.zip`, apagar);
  - **E-mails** (Webmail Roundcube, Autoconfig Apple `.mobileconfig`, IMAP/SMTP, senha, cota, encaminhamento);
  - **Bancos MariaDB & phpMyAdmin** (criar, alterar senha, exportar `.sql`, importar `.sql`, apagar);
  - **FTP & Conexão**, **Tarefas Agendadas (Cron)** e **Backups & Restauração**.
- **DNS & Zonas Unificado:** Conta Cloudflare (AES-256-GCM) + DNS Local (BIND9) sob demanda.
- **Segurança Hardened:** Whitelist anti-bloqueio, 4 perfis de Firewall + **Modo Sob Ataque integrado à Cloudflare**, Anti-Spam Global (**Rspamd + Redis Bayes + ClamAV**), Rate-Limit contra brute-force, HSTS, `X-Frame-Options: DENY` e **Logs & Auditoria**.
- **Notificações Multi-Canal:** Navegador + Sino, **SMTP Autenticado (`nodemailer` + SSL/TLS)** e **WhatsApp (Orkesio / UAZAPI padrão, Evolution API ou Webhook)**.
- **Migração Universal com Autodetecção:** Plesk, cPanel/WHM, DirectAdmin, CyberPanel, painéis Linux e Linux sem painel — migrando planos, revendas, clientes, arquivos, bancos, e-mails e regras Rspamd, com **Cutover Seguro de DNS na Cloudflare**.

---

## Requisitos

- **Sistema Operacional:** Ubuntu 24.04 LTS (64-bit) limpo
- **Hardware mínimo recomendado:** 2 vCPUs · 4 GB RAM · 40 GB SSD/NVMe
- **DNS:** Um registro `A` apontando `painel.seudominio.com` para o IP do VPS (para emissão automática do SSL Let's Encrypt)

---

## 1. Instalação Automática em VPS (1 comando — Recomendado)

Conecte-se como `root` no seu VPS Ubuntu 24.04 LTS limpo e execute o instalador interativo (ele vai perguntar hostname, e-mail, usuário e senha):

```bash
curl -fsSL https://raw.githubusercontent.com/rmacari/MHost/main/install.sh | sudo bash
```

*(Para automação/cloud-init sem perguntas, você também pode passar `--hostname`, `--email`, `--user`, `--password` e `--yes` via `sudo bash -s -- ...`.)*

O instalador configura automaticamente:
1. **Motor Linux completo:** Nginx + Apache2 + PHP-FPM + MariaDB + Exim4 + Dovecot + Rspamd + ClamAV + Fail2ban + Roundcube + phpMyAdmin;
2. **Node.js 22 LTS + pnpm** e clone do MHost em `/opt/mhost` (já pronto para atualizações em 1 clique pelo painel);
3. **Credenciais seguras** geradas aleatoriamente em `/opt/mhost/.env.local` (`chmod 600`);
4. **Serviço `systemd`** (`mhost.service` na porta interna `127.0.0.1:3000`);
5. **Proxy reverso Nginx + SSL Let's Encrypt**, com `/phpmyadmin/` e `/webmail/` ativos.

---

## 2. Instalação Manual em VPS (Passo a Passo)

Caso já possua o motor Linux instalado no VPS:

```bash
git clone https://github.com/rmacari/MHost.git /opt/mhost
cd /opt/mhost
cp .env.example .env.local
chmod 600 .env.local
# Edite .env.local definindo MHOST_ADMIN_USER, MHOST_ADMIN_PASS e MHOST_SESSION_SECRET

pnpm install --no-frozen-lockfile --ignore-scripts
./node_modules/.bin/next build
```

Crie o serviço `/etc/systemd/system/mhost.service` apontando `ExecStart=/opt/mhost/node_modules/.bin/next start -H 127.0.0.1 -p 3000` (veja o modelo completo dentro do [install.sh](./install.sh)), ative com `systemctl enable --now mhost.service` e aponte o Nginx HTTPS do seu domínio para `http://127.0.0.1:3000`.

---

## 3. Atualização do MHost

- **Pelo painel (1 clique):** acesse **Serviços & PHP → Central de Atualizações → Atualizar MHost**.
- **Via SSH:**
  ```bash
  cd /opt/mhost && git pull --ff-only && pnpm install --no-frozen-lockfile --ignore-scripts && ./node_modules/.bin/next build && systemctl restart mhost.service
  ```

---

## 4. Desenvolvimento Local

```bash
git clone https://github.com/rmacari/MHost.git
cd MHost
cp .env.example .env.local
pnpm install
pnpm dev
```

Acesse `http://localhost:3000`.

---

## Idiomas & Internacionalização (i18n)

O MHost suporta nativamente **Português (Brasil — padrão)**, **English (`en`)** e **Español (`es`)**:
- Escolha o idioma padrão durante o setup interativo (`install.sh` ou flag `--lang pt-BR|en|es`);
- Cada usuário (**Root, Revenda ou Cliente**) pode alterar seu idioma preferido em **Perfil & Notificações** ou direto na tela de login.
- **Para adicionar um novo idioma (ex: `fr`, `de`, `it`):** copie `src/i18n/locales/en.json` para `src/i18n/locales/<codigo>.json`, traduza as chaves e registre o novo idioma em `src/i18n/index.ts`.

---

## Autor, Créditos & Licença

- **Autor:** [Ricardo Macari](https://macari.com.br)
- **Base / Motor Open-Source:** Baseado no fork open-source **[HestiaCP](https://github.com/hestiacp/hestiacp)** (GPL-3.0).
- **Licença:** Software livre licenciado sob a **GNU General Public License v3.0 (GPL-3.0)** — veja [LICENSE](./LICENSE).
