#!/usr/bin/env bash
set -euo pipefail

# MHost — Instalador Oficial 1-Comando para Ubuntu 24.04 LTS (GPL-3.0)
# Repositório: https://github.com/rmacari/MHost

MHOST_HOSTNAME=""
MHOST_EMAIL=""
MHOST_USER=""
MHOST_PASS=""
MHOST_LANG="pt-BR"
MHOST_LANG_SET="no"
MHOST_YES="no"
MHOST_REPO="https://github.com/rmacari/MHost.git"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hostname) MHOST_HOSTNAME="${2:-}"; shift 2 ;;
    --email)    MHOST_EMAIL="${2:-}"; shift 2 ;;
    --user)     MHOST_USER="${2:-}"; shift 2 ;;
    --password) MHOST_PASS="${2:-}"; shift 2 ;;
    --lang)     MHOST_LANG="${2:-pt-BR}"; MHOST_LANG_SET="yes"; shift 2 ;;
    --yes|-y)   MHOST_YES="yes"; shift ;;
    *) echo "Parâmetro desconhecido: $1"; exit 1 ;;
  esac
done

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Erro: execute como root (sudo bash)." >&2
  exit 1
fi

# Modo interativo (funciona mesmo via curl ... | sudo bash lendo de /dev/tty)
if [[ -z "$MHOST_HOSTNAME" || -z "$MHOST_EMAIL" ]]; then
  if [[ ! -r /dev/tty ]]; then
    echo "Erro: terminal interativo indisponível. Informe --hostname e --email." >&2
    exit 1
  fi

  DEFAULT_HOST="$(hostname -f 2>/dev/null || hostname 2>/dev/null || echo "painel.seudominio.com")"
  echo ""
  echo "============================================================"
  echo "  MHost — Official Interactive Installer (Ubuntu 24.04 LTS)"
  echo "============================================================"
  echo ""

  if [[ "$MHOST_LANG_SET" != "yes" ]]; then
    echo "Select language / Selecione o idioma / Seleccione el idioma:"
    echo "  1) Português (Brasil) [padrão]"
    echo "  2) English"
    echo "  3) Español"
    read -r -p "Option / Opção [1]: " LANG_OPT </dev/tty
    case "${LANG_OPT:-1}" in
      2|en|EN) MHOST_LANG="en" ;;
      3|es|ES) MHOST_LANG="es" ;;
      *)       MHOST_LANG="pt-BR" ;;
    esac
    echo ""
  fi

  while [[ -z "$MHOST_HOSTNAME" ]]; do
    read -r -p "Hostname do painel [${DEFAULT_HOST}]: " INPUT_HOST </dev/tty
    MHOST_HOSTNAME="${INPUT_HOST:-$DEFAULT_HOST}"
  done

  while [[ -z "$MHOST_EMAIL" || "$MHOST_EMAIL" != *@*.* ]]; do
    read -r -p "E-mail do administrador (ex: admin@seudominio.com): " MHOST_EMAIL </dev/tty
    if [[ "$MHOST_EMAIL" != *@*.* ]]; then
      echo "  -> Informe um e-mail válido."
    fi
  done

  if [[ -z "$MHOST_USER" ]]; then
    read -r -p "Usuário administrador do painel [admin]: " INPUT_USER </dev/tty
    MHOST_USER="${INPUT_USER:-admin}"
  fi

  if [[ -z "$MHOST_PASS" ]]; then
    read -r -s -p "Senha do administrador (deixe vazio para gerar forte automaticamente): " INPUT_PASS </dev/tty
    echo ""
    MHOST_PASS="${INPUT_PASS:-}"
  fi

  if [[ "$MHOST_YES" != "yes" ]]; then
    echo ""
    echo "Resumo da instalação:"
    echo "  Hostname : ${MHOST_HOSTNAME}"
    echo "  E-mail   : ${MHOST_EMAIL}"
    echo "  Usuário  : ${MHOST_USER}"
    echo "  Senha    : ${MHOST_PASS:+(definida por você)}${MHOST_PASS:-(será gerada automaticamente)}"
    echo ""
    read -r -p "Confirmar e iniciar instalação agora? [S/n]: " CONFIRM </dev/tty
    if [[ "${CONFIRM:-S}" =~ ^[Nn]$ ]]; then
      echo "Instalação cancelada."
      exit 0
    fi
  fi
fi

MHOST_USER="${MHOST_USER:-admin}"

echo ">>> [1/6] Atualizando pacotes base e instalando pré-requisitos..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git ca-certificates gnupg sshpass unzip openssl

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | tr -d 'v' | cut -d. -f1)" -lt 22 ]]; then
  echo ">>> [2/6] Instalando Node.js 22 LTS e pnpm..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi
npm install -g pnpm >/dev/null 2>&1

if [[ ! -d /usr/local/hestia ]]; then
  echo ""
  echo "============================================================"
  echo "   __  __ _   _           _   "
  echo "  |  \/  | | | | ___  ___| |_ "
  echo "  | |\/| | |_| |/ _ \/ __| __|"
  echo "  | |  | |  _  | (_) \__ \ |_ "
  echo "  |_|  |_|_| |_|\___/|___/\__|"
  echo ""
  echo "  MHost — Linux Hosting Engine Setup (Ubuntu 24.04 LTS)"
  echo "============================================================"
  echo "  Componentes: Nginx · Apache2 · PHP-FPM · MariaDB · Exim4"
  echo "               Dovecot + Sieve · ClamAV · Vsftpd · Fail2ban"
  echo "  Log detalhado: /var/log/mhost-engine-install.log"
  echo "============================================================"
  echo ""
  echo ">>> [3/6] Instalando motor Linux de hospedagem MHost (pode levar 5–10 min)..."
  ENGINE_PASS="$(openssl rand -base64 16 | tr -dc 'A-Za-z0-9' | head -c 16)"
  ENGINE_LOG="/var/log/mhost-engine-install.log"
  : > "$ENGINE_LOG"
  curl -fsSL https://raw.githubusercontent.com/hestiacp/hestiacp/release/install/hst-install.sh -o /tmp/mhost-engine-setup.sh
  bash /tmp/mhost-engine-setup.sh \
    --apache yes --phpfpm yes --multiphp no --vsftpd yes --proftpd no \
    --named no --mysql yes --postgresql no --exim yes --dovecot yes \
    --sieve yes --clamav yes --spamassassin no --iptables yes --fail2ban yes \
    --quota no --api yes --interactive no --force \
    --hostname "$MHOST_HOSTNAME" --email "noreply@${MHOST_HOSTNAME}" \
    --username mhostadmin --password "$ENGINE_PASS" >"$ENGINE_LOG" 2>&1 &
  ENG_PID=$!
  START_TS=$(date +%s)
  LAST_STEP=""
  while kill -0 "$ENG_PID" 2>/dev/null; do
    ELAPSED=$(( $(date +%s) - START_TS ))
    MINS=$(( ELAPSED / 60 ))
    SECS=$(( ELAPSED % 60 ))
    CUR_STEP="$(grep -E '^\[ \* \] ' "$ENGINE_LOG" 2>/dev/null | tail -n 1 | sed -E 's/Hestia(CP| Control Panel)?/MHost Engine/gi' || true)"
    if [[ -n "$CUR_STEP" && "$CUR_STEP" != "$LAST_STEP" ]]; then
      printf "\r\033[K  %s\n" "$CUR_STEP"
      LAST_STEP="$CUR_STEP"
    fi
    printf "\r  [MHost] Instalando serviços do servidor... (%02dm %02ds) " "$MINS" "$SECS"
    sleep 2
  done
  printf "\r\033[K"
  if ! wait "$ENG_PID"; then
    echo "ERRO: falha ao instalar o motor Linux de hospedagem. Últimas linhas do log ($ENGINE_LOG):" >&2
    tail -n 25 "$ENGINE_LOG" | sed -E 's/Hestia(CP| Control Panel)?/MHost Engine/gi; s/www\.hestiacp\.com/github.com\/rmacari\/MHost/gi' >&2
    rm -f /tmp/mhost-engine-setup.sh
    exit 1
  fi
  rm -f /tmp/mhost-engine-setup.sh
  echo "  ✓ Motor Linux de hospedagem instalado com sucesso!"
fi

# Rebrand system notifications from HestiaCP to MHost
if [[ -f /usr/local/hestia/conf/hestia.conf ]]; then
  if grep -q "^APP_NAME=" /usr/local/hestia/conf/hestia.conf; then
    sed -i "s/^APP_NAME=.*/APP_NAME='MHost'/" /usr/local/hestia/conf/hestia.conf
  else
    echo "APP_NAME='MHost'" >> /usr/local/hestia/conf/hestia.conf
  fi
fi

echo ">>> [4/6] Clonando e compilando MHost em /opt/mhost..."
if [[ ! -d /opt/mhost/.git ]]; then
  rm -rf /opt/mhost
  git clone --branch main "$MHOST_REPO" /opt/mhost
fi
cd /opt/mhost

if [[ -z "$MHOST_PASS" ]]; then
  MHOST_PASS="$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 16)"
fi
MHOST_SECRET="$(openssl rand -hex 32)"

chmod +x /opt/mhost/scripts/mhost-auto-update.sh 2>/dev/null || true
cat > /etc/cron.d/mhost-auto-update <<'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
0 4 * * * root /opt/mhost/scripts/mhost-auto-update.sh >/dev/null 2>&1
EOF
chmod 644 /etc/cron.d/mhost-auto-update

if [[ ! -f /opt/mhost/.env.local ]]; then
  cat > /opt/mhost/.env.local <<EOF
MHOST_ADMIN_USER=${MHOST_USER}
MHOST_ADMIN_PASS=${MHOST_PASS}
MHOST_SESSION_SECRET=${MHOST_SECRET}
MHOST_DEFAULT_LANG=${MHOST_LANG}
EOF
  chmod 600 /opt/mhost/.env.local
fi

mkdir -p /opt/mhost/data && chmod 700 /opt/mhost/data
pnpm install --no-frozen-lockfile --ignore-scripts || true
./node_modules/.bin/next build

echo ">>> [5/6] Configurando serviço systemd (mhost.service)..."
cat > /etc/systemd/system/mhost.service <<'EOF'
[Unit]
Description=MHost Control Panel
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/mhost
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=127.0.0.1
ExecStart=/opt/mhost/node_modules/.bin/next start -H 127.0.0.1 -p 3000
Restart=always
RestartSec=3
SuccessExitStatus=143

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now mhost.service

echo ">>> [6/6] Configurando Proxy Nginx (/phpmyadmin/, /webmail/ e SSL Let's Encrypt)..."
cat > /usr/local/hestia/data/templates/web/nginx/mhost-proxy.tpl <<'EOF'
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;
    return 301 https://$host$request_uri;
}
EOF

cat > /usr/local/hestia/data/templates/web/nginx/mhost-proxy.stpl <<'EOF'
server {
    listen      %ip%:%proxy_ssl_port% ssl;
    server_name %domain_idn% %alias_idn%;
    ssl_certificate     %ssl_pem%;
    ssl_certificate_key %ssl_key%;

    include /etc/nginx/conf.d/phpmyadmin.inc*;

    location = /phpmyadmin { return 301 /phpmyadmin/; }
    location = /webmail    { return 301 /webmail/; }

    location /webmail/ {
        alias /var/lib/roundcube/public_html/;
        index index.php;
        location ~ ^/webmail/(config|temp|logs|SQL|bin|vendor|tests)/ { deny all; return 404; }
        location ~ ^/webmail/(?<rc_php>.+?\.php)(?<rc_path>/.*)?$ {
            include       /etc/nginx/fastcgi_params;
            fastcgi_index index.php;
            fastcgi_param SCRIPT_FILENAME /var/lib/roundcube/public_html/$rc_php;
            fastcgi_param PATH_INFO $rc_path;
            fastcgi_pass  unix:/run/php/www.sock;
        }
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

/usr/local/hestia/bin/v-add-web-domain mhostadmin "$MHOST_HOSTNAME" 2>/dev/null || true
/usr/local/hestia/bin/v-add-letsencrypt-domain mhostadmin "$MHOST_HOSTNAME" 2>/dev/null || true
/usr/local/hestia/bin/v-change-web-domain-proxy-tpl mhostadmin "$MHOST_HOSTNAME" mhost-proxy yes 2>/dev/null || true
nginx -t && systemctl reload nginx

bash "$APP_DIR/scripts/setup-sso.sh" || true

# Configure Rspamd global blacklist/whitelist multimap if Rspamd is installed
if [[ -d /etc/rspamd/local.d ]]; then
  touch /etc/rspamd/local.d/mhost_blacklist.map /etc/rspamd/local.d/mhost_whitelist.map
  cat > /etc/rspamd/local.d/multimap.conf <<'EOF'
# MHost Global Blacklist / Whitelist maps
MHOST_BLACKLIST_FROM {
  type = "from";
  map = "/etc/rspamd/local.d/mhost_blacklist.map";
  action = "reject";
  score = 20.0;
  description = "MHost global blocked sender";
}
MHOST_BLACKLIST_DOMAIN {
  type = "from";
  filter = "email:domain";
  map = "/etc/rspamd/local.d/mhost_blacklist.map";
  action = "reject";
  score = 20.0;
  description = "MHost global blocked domain";
}
MHOST_WHITELIST_FROM {
  type = "from";
  map = "/etc/rspamd/local.d/mhost_whitelist.map";
  action = "accept";
  score = -20.0;
  description = "MHost global allowed sender";
}
MHOST_WHITELIST_DOMAIN {
  type = "from";
  filter = "email:domain";
  map = "/etc/rspamd/local.d/mhost_whitelist.map";
  action = "accept";
  score = -20.0;
  description = "MHost global allowed domain";
}
EOF
  systemctl reload rspamd 2>/dev/null || true
fi

# Send official MHost welcome email (replacing legacy HestiaCP email)
if command -v sendmail >/dev/null 2>&1 && [[ -n "${MHOST_EMAIL:-}" && "$MHOST_EMAIL" != "noreply@${MHOST_HOSTNAME}" ]]; then
  case "$MHOST_LANG" in
    en)
      WELCOME_SUBJ="MHost — Panel installed successfully (${MHOST_HOSTNAME})"
      WELCOME_BODY="Congratulations!\n\nMHost has been successfully installed on your server.\n\nPanel URL: https://${MHOST_HOSTNAME}\nAdmin User: ${MHOST_USER}\nPassword: The password defined during installation (saved in /opt/mhost/.env.local)\n\nGitHub: https://github.com/rmacari/MHost\nMHost · Developed by Ricardo Macari"
      ;;
    es)
      WELCOME_SUBJ="MHost — Panel instalado con éxito (${MHOST_HOSTNAME})"
      WELCOME_BODY="¡Felicidades!\n\nMHost fue instalado con éxito en su servidor.\n\nURL del Panel: https://${MHOST_HOSTNAME}\nUsuario Admin: ${MHOST_USER}\nContraseña: La contraseña definida en la instalación (guardada en /opt/mhost/.env.local)\n\nGitHub: https://github.com/rmacari/MHost\nMHost · Desarrollado por Ricardo Macari"
      ;;
    *)
      WELCOME_SUBJ="MHost — Painel instalado com sucesso (${MHOST_HOSTNAME})"
      WELCOME_BODY="Parabéns!\n\nO MHost foi instalado com sucesso no seu servidor.\n\nURL do Painel: https://${MHOST_HOSTNAME}\nUsuário Admin: ${MHOST_USER}\nSenha: A senha definida durante a instalação (salva em /opt/mhost/.env.local)\n\nGitHub: https://github.com/rmacari/MHost\nMHost · Desenvolvido por Ricardo Macari"
      ;;
  esac
  printf "From: MHost <noreply@%s>\nTo: %s\nSubject: %s\nContent-Type: text/plain; charset=UTF-8\n\n%b\n" \
    "$MHOST_HOSTNAME" "$MHOST_EMAIL" "$WELCOME_SUBJ" "$WELCOME_BODY" | sendmail -t || true
fi

cat >/etc/cron.daily/mhost-mail-cleanup <<'CRONEOF'
#!/usr/bin/env bash
set -euo pipefail
cd /opt/mhost && node /opt/mhost/scripts/mail-cleanup.mjs >/dev/null 2>&1 || true
CRONEOF
chmod +x /etc/cron.daily/mhost-mail-cleanup

echo ""
echo "=========================================================="
echo "  MHost instalado com sucesso!"
echo "  URL:     https://${MHOST_HOSTNAME}"
echo "  Usuário: ${MHOST_USER}"
echo "  Senha:   (salva em /opt/mhost/.env.local)"
echo "=========================================================="
