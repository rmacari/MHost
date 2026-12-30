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
APP_DIR="/opt/mhost"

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

  case "$MHOST_LANG" in
    en)
      P_HOST="Panel hostname"; P_EMAIL="Administrator email (e.g. admin@yourdomain.com)"; P_EMAIL_ERR="  -> Please enter a valid email."
      P_USER="Panel admin username"; P_PASS="Admin password (leave empty to auto-generate a strong one)"
      P_SUM="Installation summary:"; L_HOST="Hostname"; L_EMAIL="Email"; L_USER="Username"; L_PASS="Password"
      V_PASS_SET="(set by you)"; V_PASS_AUTO="(will be auto-generated)"
      P_CONF="Confirm and start installation now? [Y/n]: "; P_CANCEL="Installation cancelled."
      ;;
    es)
      P_HOST="Hostname del panel"; P_EMAIL="Correo del administrador (ej: admin@tudominio.com)"; P_EMAIL_ERR="  -> Ingrese un correo válido."
      P_USER="Usuario administrador del panel"; P_PASS="Contraseña del administrador (deje vacío para generar una segura)"
      P_SUM="Resumen de la instalación:"; L_HOST="Hostname"; L_EMAIL="Correo"; L_USER="Usuario"; L_PASS="Contraseña"
      V_PASS_SET="(definida por usted)"; V_PASS_AUTO="(se generará automáticamente)"
      P_CONF="¿Confirmar e iniciar la instalación ahora? [S/n]: "; P_CANCEL="Instalación cancelada."
      ;;
    *)
      P_HOST="Hostname do painel"; P_EMAIL="E-mail do administrador (ex: admin@seudominio.com)"; P_EMAIL_ERR="  -> Informe um e-mail válido."
      P_USER="Usuário administrador do painel"; P_PASS="Senha do administrador (deixe vazio para gerar forte automaticamente)"
      P_SUM="Resumo da instalação:"; L_HOST="Hostname"; L_EMAIL="E-mail"; L_USER="Usuário"; L_PASS="Senha"
      V_PASS_SET="(definida por você)"; V_PASS_AUTO="(será gerada automaticamente)"
      P_CONF="Confirmar e iniciar instalação agora? [S/n]: "; P_CANCEL="Instalação cancelada."
      ;;
  esac

  while [[ -z "$MHOST_HOSTNAME" ]]; do
    read -r -p "${P_HOST} [${DEFAULT_HOST}]: " INPUT_HOST </dev/tty
    MHOST_HOSTNAME="${INPUT_HOST:-$DEFAULT_HOST}"
  done

  while [[ -z "$MHOST_EMAIL" || "$MHOST_EMAIL" != *@*.* ]]; do
    read -r -p "${P_EMAIL}: " MHOST_EMAIL </dev/tty
    if [[ "$MHOST_EMAIL" != *@*.* ]]; then
      echo "$P_EMAIL_ERR"
    fi
  done

  if [[ -z "$MHOST_USER" ]]; then
    read -r -p "${P_USER} [admin]: " INPUT_USER </dev/tty
    MHOST_USER="${INPUT_USER:-admin}"
  fi

  if [[ -z "$MHOST_PASS" ]]; then
    read -r -s -p "${P_PASS}: " INPUT_PASS </dev/tty
    echo ""
    MHOST_PASS="${INPUT_PASS:-}"
  fi

  if [[ "$MHOST_YES" != "yes" ]]; then
    echo ""
    echo "$P_SUM"
    echo "  ${L_HOST} : ${MHOST_HOSTNAME}"
    echo "  ${L_EMAIL}   : ${MHOST_EMAIL}"
    echo "  ${L_USER}  : ${MHOST_USER}"
    echo "  ${L_PASS}    : ${MHOST_PASS:+${V_PASS_SET}}${MHOST_PASS:-${V_PASS_AUTO}}"
    echo ""
    read -r -p "$P_CONF" CONFIRM </dev/tty
    if [[ "${CONFIRM:-S}" =~ ^[Nn]$ ]]; then
      echo "$P_CANCEL"
      exit 0
    fi
  fi
fi

MHOST_USER="${MHOST_USER:-admin}"

case "$MHOST_LANG" in
  en)
    S1=">>> [1/6] Updating base packages and installing prerequisites..."
    S2=">>> [2/6] Installing Node.js 22 LTS and pnpm..."
    S3=">>> [3/6] Installing MHost Linux hosting engine (may take 5-10 min)..."
    S3_SUB="  MHost — Linux Hosting Engine Setup (Ubuntu 24.04 LTS)"
    S3_LOG="  Detailed log: /var/log/mhost-engine-install.log"
    S3_RUN="  [MHost] Installing server services..."
    S3_OK="  ✓ Linux hosting engine installed successfully!"
    S3_ERR="ERROR: failed to install the Linux hosting engine. Last lines of log"
    S4=">>> [4/6] Cloning and building MHost in /opt/mhost..."
    S5=">>> [5/6] Configuring systemd service (mhost.service)..."
    S6=">>> [6/6] Configuring Nginx Proxy (/phpmyadmin/, /webmail/ and Let's Encrypt SSL)..."
    FIN_TITLE="  MHost installed successfully!"; FIN_USER="  User:    "; FIN_PASS="  Password: (saved in /opt/mhost/.env.local)"
    ;;
  es)
    S1=">>> [1/6] Actualizando paquetes base e instalando requisitos..."
    S2=">>> [2/6] Instalando Node.js 22 LTS y pnpm..."
    S3=">>> [3/6] Instalando motor Linux de alojamiento MHost (puede tardar 5-10 min)..."
    S3_SUB="  MHost — Instalación del Motor Linux (Ubuntu 24.04 LTS)"
    S3_LOG="  Log detallado: /var/log/mhost-engine-install.log"
    S3_RUN="  [MHost] Instalando servicios del servidor..."
    S3_OK="  ✓ ¡Motor Linux de alojamiento instalado con éxito!"
    S3_ERR="ERROR: fallo al instalar el motor Linux de alojamiento. Últimas líneas del log"
    S4=">>> [4/6] Clonando y compilando MHost en /opt/mhost..."
    S5=">>> [5/6] Configurando servicio systemd (mhost.service)..."
    S6=">>> [6/6] Configurando Proxy Nginx (/phpmyadmin/, /webmail/ y SSL Let's Encrypt)..."
    FIN_TITLE="  ¡MHost instalado con éxito!"; FIN_USER="  Usuario: "; FIN_PASS="  Contraseña: (guardada en /opt/mhost/.env.local)"
    ;;
  *)
    S1=">>> [1/6] Atualizando pacotes base e instalando pré-requisitos..."
    S2=">>> [2/6] Instalando Node.js 22 LTS e pnpm..."
    S3=">>> [3/6] Instalando motor Linux de hospedagem MHost (pode levar 5–10 min)..."
    S3_SUB="  MHost — Instalação do Motor Linux (Ubuntu 24.04 LTS)"
    S3_LOG="  Log detalhado: /var/log/mhost-engine-install.log"
    S3_RUN="  [MHost] Instalando serviços do servidor..."
    S3_OK="  ✓ Motor Linux de hospedagem instalado com sucesso!"
    S3_ERR="ERRO: falha ao instalar o motor Linux de hospedagem. Últimas linhas do log"
    S4=">>> [4/6] Clonando e compilando MHost em /opt/mhost..."
    S5=">>> [5/6] Configurando serviço systemd (mhost.service)..."
    S6=">>> [6/6] Configurando Proxy Nginx (/phpmyadmin/, /webmail/ e SSL Let's Encrypt)..."
    FIN_TITLE="  MHost instalado com sucesso!"; FIN_USER="  Usuário: "; FIN_PASS="  Senha:   (salva em /opt/mhost/.env.local)"
    ;;
esac

translate_engine_step() {
  local raw="$1"
  raw="$(printf '%s' "$raw" | sed -E 's/Hestia(CP| Control Panel)?/MHost Engine/gi')"
  if [[ "$MHOST_LANG" == "en" ]]; then
    printf '%s' "$raw"
    return
  fi
  if [[ "$MHOST_LANG" == "es" ]]; then
    printf '%s' "$raw" | sed -E \
      -e 's/Configuring system settings/Configurando ajustes del sistema/gi' \
      -e 's/Configuring MHost Engine/Configurando motor MHost/gi' \
      -e 's/Configuring OpenSSL to improve TLS performance/Configurando OpenSSL para rendimiento TLS/gi' \
      -e 's/Generating default self-signed SSL certificate/Generando certificado SSL inicial/gi' \
      -e 's/Adding SSL certificate to MHost Engine/Aplicando certificado SSL al motor MHost/gi' \
      -e 's/Enabling SFTP jail/Activando aislamiento SFTP/gi' \
      -e 's/Enabling SSH jail/Activando protección SSH/gi' \
      -e 's/Creating default admin account/Creando cuenta administrativa base/gi' \
      -e 's/Configuring NGINX/Configurando Nginx/gi' \
      -e 's/Updating Cloudflare IP Ranges for Nginx/Actualizando rangos IP de Cloudflare en Nginx/gi' \
      -e 's/Configuring Apache Web Server/Configurando servidor web Apache/gi' \
      -e 's/Installing PHP/Instalando PHP/gi' \
      -e 's/Configuring PHP-FPM/Configurando PHP-FPM/gi' \
      -e 's/Configuring PHP/Configurando PHP/gi' \
      -e 's/Configuring Vsftpd server/Configurando servidor FTP (Vsftpd)/gi' \
      -e 's/Configuring MariaDB database server/Configurando base de datos MariaDB/gi' \
      -e 's/Installing phpMyAdmin/Instalando phpMyAdmin/gi' \
      -e 's/Configuring Exim mail server/Configurando servidor de correo Exim/gi' \
      -e 's/Configuring Dovecot/Configurando servidor IMAP\/POP3 Dovecot/gi' \
      -e 's/Configuring ClamAV/Configurando antivirus ClamAV/gi' \
      -e 's/Configuring Fail2ban/Configurando firewall y Fail2ban/gi' \
      -e 's/Installing Roundcube/Instalando webmail base/gi' \
      -e 's/Installing dependencies/Instalando dependencias/gi'
    return
  fi
  printf '%s' "$raw" | sed -E \
    -e 's/Installing dependencies/Instalando dependências/gi' \
    -e 's/Configuring system settings/Configurando ajustes do sistema/gi' \
    -e 's/Configuring MHost Engine/Configurando motor MHost/gi' \
    -e 's/Configuring OpenSSL to improve TLS performance/Configurando OpenSSL para desempenho TLS/gi' \
    -e 's/Generating default self-signed SSL certificate/Gerando certificado SSL inicial/gi' \
    -e 's/Adding SSL certificate to MHost Engine/Aplicando certificado SSL ao motor MHost/gi' \
    -e 's/Enabling SFTP jail/Ativando isolamento SFTP/gi' \
    -e 's/Enabling SSH jail/Ativando proteção SSH/gi' \
    -e 's/Creating default admin account/Criando conta administrativa base/gi' \
    -e 's/Configuring NGINX/Configurando Nginx/gi' \
    -e 's/Updating Cloudflare IP Ranges for Nginx/Atualizando faixas de IP Cloudflare no Nginx/gi' \
    -e 's/Configuring Apache Web Server/Configurando servidor web Apache/gi' \
    -e 's/Installing PHP/Instalando PHP/gi' \
    -e 's/Configuring PHP-FPM/Configurando PHP-FPM/gi' \
    -e 's/Configuring PHP/Configurando PHP/gi' \
    -e 's/Configuring Vsftpd server/Configurando servidor FTP (Vsftpd)/gi' \
    -e 's/Configuring MariaDB database server/Configurando banco de dados MariaDB/gi' \
    -e 's/Installing phpMyAdmin/Instalando phpMyAdmin/gi' \
    -e 's/Configuring Exim mail server/Configurando servidor de e-mail Exim/gi' \
    -e 's/Configuring Dovecot/Configurando servidor IMAP\/POP3 Dovecot/gi' \
    -e 's/Configuring ClamAV/Configurando antivírus ClamAV/gi' \
    -e 's/Configuring Fail2ban/Configurando firewall e Fail2ban/gi' \
    -e 's/Installing Roundcube/Instalando webmail base/gi'
}

echo "$S1"
export DEBIAN_FRONTEND=noninteractive
export NEEDRESTART_MODE=a
apt-get update -qq
apt-get install -y -qq curl git ca-certificates gnupg sshpass unzip openssl rsyslog
touch /var/log/auth.log
chown syslog:adm /var/log/auth.log 2>/dev/null || true
systemctl enable --now rsyslog 2>/dev/null || true

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | tr -d 'v' | cut -d. -f1)" -lt 22 ]]; then
  echo "$S2"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1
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
  echo "$S3_SUB"
  echo "============================================================"
  echo "  Componentes: Nginx · Apache2 · PHP-FPM · MariaDB · Exim4"
  echo "               Dovecot + Sieve · ClamAV · Vsftpd · Fail2ban"
  echo "$S3_LOG"
  echo "============================================================"
  echo ""
  echo "$S3"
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
    RAW_STEP="$(grep -E '^\[ \* \] ' "$ENGINE_LOG" 2>/dev/null | tail -n 1 || true)"
    if [[ -n "$RAW_STEP" && "$RAW_STEP" != "$LAST_STEP" ]]; then
      CUR_STEP="$(translate_engine_step "$RAW_STEP")"
      printf "\r\033[K  %s\n" "$CUR_STEP"
      LAST_STEP="$RAW_STEP"
    fi
    printf "\r%s (%02dm %02ds) " "$S3_RUN" "$MINS" "$SECS"
    sleep 2
  done
  printf "\r\033[K"
  if ! wait "$ENG_PID"; then
    echo "${S3_ERR} ($ENGINE_LOG):" >&2
    tail -n 25 "$ENGINE_LOG" | sed -E 's/Hestia(CP| Control Panel)?/MHost Engine/gi; s/www\.hestiacp\.com/github.com\/rmacari\/MHost/gi' >&2
    rm -f /tmp/mhost-engine-setup.sh
    exit 1
  fi
  rm -f /tmp/mhost-engine-setup.sh
  touch /var/log/auth.log
  chown syslog:adm /var/log/auth.log 2>/dev/null || true
  systemctl enable --now rsyslog 2>/dev/null || true
  systemctl enable --now fail2ban 2>/dev/null || systemctl restart fail2ban 2>/dev/null || true
  echo "$S3_OK"
fi

# Rebrand system notifications from HestiaCP to MHost
if [[ -f /usr/local/hestia/conf/hestia.conf ]]; then
  if grep -q "^APP_NAME=" /usr/local/hestia/conf/hestia.conf; then
    sed -i "s/^APP_NAME=.*/APP_NAME='MHost'/" /usr/local/hestia/conf/hestia.conf
  else
    echo "APP_NAME='MHost'" >> /usr/local/hestia/conf/hestia.conf
  fi
fi

echo "$S4"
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

echo "$S5"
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

echo "$S6"
cat > /usr/local/hestia/data/templates/web/nginx/mhost-proxy.tpl <<'EOF'
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;
    location ^~ /.well-known/acme-challenge/ {
        root /home/%user%/web/%domain%/public_html;
        allow all;
    }
    location / {
        return 301 https://$host$request_uri;
    }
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

# Install MHost branded default landing page for new domains
if [[ -f "$APP_DIR/config/skel/index.html" && -d /usr/local/hestia/data/templates/web/skel/document_root ]]; then
  cp -f "$APP_DIR/config/skel/index.html" /usr/local/hestia/data/templates/web/skel/document_root/index.html
  chmod 0644 /usr/local/hestia/data/templates/web/skel/document_root/index.html
fi

/usr/local/hestia/bin/v-add-web-domain mhostadmin "$MHOST_HOSTNAME" >/dev/null 2>&1 || true
/usr/local/hestia/bin/v-add-letsencrypt-domain mhostadmin "$MHOST_HOSTNAME" 2>/dev/null || true
/usr/local/hestia/bin/v-change-web-domain-proxy-tpl mhostadmin "$MHOST_HOSTNAME" mhost-proxy yes 2>/dev/null || true
nginx -t && systemctl reload nginx

bash "$APP_DIR/scripts/setup-sso.sh" || true

# Install & configure Rspamd + Redis Bayes + Exim4 integration
if ! command -v rspamd >/dev/null 2>&1; then
  apt-get install -y -qq redis-server rspamd >/dev/null 2>&1 || true
fi
if [[ -d /etc/rspamd/local.d ]]; then
  cat > /etc/rspamd/local.d/redis.conf <<'EOF'
servers = "127.0.0.1";
EOF
  cat > /etc/rspamd/local.d/classifier-bayes.conf <<'EOF'
backend = "redis";
autolearn = true;
EOF
  if [[ ! -f /etc/rspamd/local.d/actions.conf ]]; then
    cat > /etc/rspamd/local.d/actions.conf <<'EOF'
reject = 15;
add_header = 6;
greylist = 4;
EOF
  fi
  touch /etc/rspamd/local.d/mhost_blacklist.map /etc/rspamd/local.d/mhost_whitelist.map
  if [[ ! -s /etc/rspamd/local.d/mhost_blacklist.map && -f "$APP_DIR/config/rspamd/mhost_blacklist.seed.map" ]]; then
    cp "$APP_DIR/config/rspamd/mhost_blacklist.seed.map" /etc/rspamd/local.d/mhost_blacklist.map
    node -e 'const fs=require("fs"),lines=fs.readFileSync("/etc/rspamd/local.d/mhost_blacklist.map","utf8").split(/\r?\n/).map(s=>s.trim()).filter(Boolean),now=new Date().toISOString();fs.writeFileSync("/etc/rspamd/local.d/mhost-rules.json",JSON.stringify(lines.map(t=>({type:"block",target:t,createdAt:now})),null,2));' 2>/dev/null || true
  fi
  if [[ -d "$APP_DIR/config/rspamd/rules" ]]; then
    mkdir -p /etc/rspamd/local.d/sa-migrated
    for cf in "$APP_DIR"/config/rspamd/rules/*.cf; do
      [[ -f "$cf" ]] || continue
      base="$(basename "$cf")"
      [[ -f "/etc/rspamd/local.d/sa-migrated/$base" ]] || cp "$cf" "/etc/rspamd/local.d/sa-migrated/$base"
    done
    printf 'ruleset = "/etc/rspamd/local.d/sa-migrated/*.cf";\nalpha = 0.5;\n' > /etc/rspamd/local.d/spamassassin.conf
  fi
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
  if [[ -f /etc/exim4/exim4.conf.template ]] && ! grep -q "variant=rspamd" /etc/exim4/exim4.conf.template; then
    sed -i 's|^#*\s*SPAMASSASSIN\s*=.*|SPAMASSASSIN = yes|' /etc/exim4/exim4.conf.template 2>/dev/null || true
    sed -i 's|^spamd_address\s*=.*|spamd_address = 127.0.0.1 11333 variant=rspamd|' /etc/exim4/exim4.conf.template 2>/dev/null || true
    grep -q "variant=rspamd" /etc/exim4/exim4.conf.template || sed -i '1i spamd_address = 127.0.0.1 11333 variant=rspamd' /etc/exim4/exim4.conf.template
    systemctl reload exim4 2>/dev/null || true
  fi
  systemctl enable --now redis-server rspamd 2>/dev/null || true
  systemctl reload rspamd 2>/dev/null || true
fi

# Send official MHost welcome email (replacing legacy HestiaCP email)
SENDMAIL_BIN="$(command -v sendmail || echo /usr/sbin/sendmail)"
if [[ -x "$SENDMAIL_BIN" ]] && [[ -n "${MHOST_EMAIL:-}" && "$MHOST_EMAIL" != "noreply@${MHOST_HOSTNAME}" ]]; then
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
    "$MHOST_HOSTNAME" "$MHOST_EMAIL" "$WELCOME_SUBJ" "$WELCOME_BODY" | "$SENDMAIL_BIN" -t || true
fi

cat >/etc/cron.daily/mhost-mail-cleanup <<'CRONEOF'
#!/usr/bin/env bash
set -euo pipefail
cd /opt/mhost && node /opt/mhost/scripts/mail-cleanup.mjs >/dev/null 2>&1 || true
CRONEOF
chmod +x /etc/cron.daily/mhost-mail-cleanup

cat >/etc/cron.daily/mhost-ssl-renew <<'SSLCRON'
#!/usr/bin/env bash
export PATH="$PATH:/usr/local/hestia/bin"
DISABLED="/etc/mhost-ssl-autorenew-disabled.txt"
for u in $(v-list-users plain 2>/dev/null | awk '{print $1}'); do
  for d in $(v-list-web-domains "$u" plain 2>/dev/null | awk '{print $1}'); do
    grep -qxF "$d" "$DISABLED" 2>/dev/null && continue
    CRT="/home/$u/conf/web/$d/ssl/$d.crt"
    [ -s "$CRT" ] || continue
    if ! openssl x509 -in "$CRT" -noout -checkend 172800 >/dev/null 2>&1; then
      (getent ahostsv4 "www.$d" >/dev/null 2>&1 || v-delete-web-domain-alias "$u" "$d" "www.$d" >/dev/null 2>&1 || true)
      v-add-letsencrypt-domain "$u" "$d" >/dev/null 2>&1 || true
    fi
  done
done
SSLCRON
chmod +x /etc/cron.daily/mhost-ssl-renew

echo ""
echo "=========================================================="
echo "$FIN_TITLE"
echo "  URL:     https://${MHOST_HOSTNAME}"
echo "${FIN_USER}${MHOST_USER}"
echo "$FIN_PASS"
echo "=========================================================="
