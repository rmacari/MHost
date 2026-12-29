#!/usr/bin/env bash
set -euo pipefail

CYPHT_DIR="/var/lib/cypht"
CYPHT_DATA="/var/lib/cypht-data"
CYPHT_URL="https://github.com/cypht-org/cypht/releases/download/v2.15.0/cypht.tar.gz"

echo ">>> [MHost Cypht] Instalando Cypht v2.15.0 em ${CYPHT_DIR}..."
mkdir -p "$CYPHT_DIR" "$CYPHT_DATA/users" "$CYPHT_DATA/attachments" "$CYPHT_DATA/app_data"

if [ ! -f "$CYPHT_DIR/site/index.php" ]; then
  TMP_TAR="$(mktemp /tmp/cypht-XXXXXX.tar.gz)"
  curl -fsSL "$CYPHT_URL" -o "$TMP_TAR"
  tar -xzf "$TMP_TAR" -C "$CYPHT_DIR" --strip-components=1
  rm -f "$TMP_TAR"
fi

# Detect best PHP CLI (prefer 8.3 for Cypht 2.x)
PHP_BIN="$(command -v php8.3 || command -v php8.2 || command -v php)"
PHP_VER="$("$PHP_BIN" -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')"
echo ">>> [MHost Cypht] Usando PHP ${PHP_VER} (${PHP_BIN})..."

MAIL_HOST="$(hostname -f 2>/dev/null || hostname)"

# Provision dedicated MariaDB database for Cypht
mkdir -p /etc/mhost
if [ ! -s /etc/mhost/cypht-db.secret ]; then
  openssl rand -hex 20 > /etc/mhost/cypht-db.secret
fi
chmod 0600 /etc/mhost/cypht-db.secret
CYPHT_DB_PASS="$(cat /etc/mhost/cypht-db.secret)"

mysql -u root -e "CREATE DATABASE IF NOT EXISTS mhost_cypht CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS 'mhost_cypht'@'localhost' IDENTIFIED BY '${CYPHT_DB_PASS}'; ALTER USER 'mhost_cypht'@'localhost' IDENTIFIED BY '${CYPHT_DB_PASS}'; GRANT ALL PRIVILEGES ON mhost_cypht.* TO 'mhost_cypht'@'localhost'; FLUSH PRIVILEGES;"

# Generate .env configuration
cat << EOF > "$CYPHT_DIR/.env"
SESSION_TYPE=PHP
AUTH_TYPE=IMAP
IMAP_AUTH_NAME="MHost Mail"
IMAP_AUTH_SERVER=${MAIL_HOST}
IMAP_AUTH_PORT=993
IMAP_AUTH_TLS=true
IMAP_AUTH_SIEVE_CONF_HOST=
IMAP_AUTH_SIEVE_TLS_MODE=false
DEFAULT_SMTP_NAME="MHost SMTP"
DEFAULT_SMTP_SERVER=${MAIL_HOST}
DEFAULT_SMTP_PORT=465
DEFAULT_SMTP_TLS=true
DEFAULT_SMTP_NO_AUTH=false
DB_CONNECTION_TYPE=host
DB_DRIVER=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=mhost_cypht
DB_USER=mhost_cypht
DB_PASS=${CYPHT_DB_PASS}
USER_CONFIG_TYPE=DB
USER_SETTINGS_DIR=${CYPHT_DATA}/users
ATTACHMENT_DIR=${CYPHT_DATA}/attachments
APP_DATA_DIR=${CYPHT_DATA}/app_data
DISABLE_ORIGIN_CHECK=true
DISABLE_FINGERPRINT=true
ALLOW_LONG_SESSION=true
DEFAULT_SETTING_LANGUAGE=pt_BR
DEFAULT_SETTING_TIMEZONE=America/Sao_Paulo
DEFAULT_SETTING_DEFAULT_SORT_ORDER=arrival
CYPHT_MODULES=core,contacts,local_contacts,carddav_contacts,imap,smtp,account,idle_timer,calendar,themes,nux,history,saved_searches,advanced_search,highlights,profiles,inline_message,imap_folders,keyboard_shortcuts,tags,brute_force,desktop_notifications,scheduled_sends,sievefilters,pgp
EOF

if [ -f "$CYPHT_DIR/scripts/setup_database.php" ]; then
  (cd "$CYPHT_DIR" && "$PHP_BIN" scripts/setup_database.php >/dev/null 2>&1 || true)
fi

if [ -f "$CYPHT_DIR/hm3.sample.ini" ] && [ ! -f "$CYPHT_DIR/hm3.ini" ]; then
  cp "$CYPHT_DIR/hm3.sample.ini" "$CYPHT_DIR/hm3.ini"
fi

# Generate Cypht site/ build if config_gen exists
if [ -f "$CYPHT_DIR/scripts/config_gen.php" ]; then
  (cd "$CYPHT_DIR" && "$PHP_BIN" scripts/config_gen.php >/dev/null 2>&1 || true)
fi

echo ">>> [MHost Cypht] Instalando endpoint SSO 1-clique (/cypht/mhost-sso.php)..."
cat << 'EOF' > "$CYPHT_DIR/site/mhost-sso.php"
<?php
declare(strict_types=1);

$token = $_GET['token'] ?? '';
if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
    http_response_code(400);
    echo 'Token SSO inválido.';
    exit;
}

$file = '/var/lib/hestiamail/mhost-sso/rc/' . $token . '.json';
if (!is_file($file)) {
    http_response_code(410);
    echo 'Sessão SSO expirada ou já utilizada. Clique novamente em "Webmail" no MHost.';
    exit;
}

$raw = @file_get_contents($file);
@unlink($file);

$data = is_string($raw) ? json_decode($raw, true) : null;
if (!is_array($data) || empty($data['login']) || empty($data['secret']) || (int)($data['exp'] ?? 0) < time()) {
    http_response_code(410);
    echo 'Sessão SSO expirada. Clique novamente em "Webmail" no MHost.';
    exit;
}

// 2-step server-side login (GET hm_page_key + POST credentials) so secret never reaches the browser
$hostHeader = $_SERVER['HTTP_HOST'] ?? 'localhost';
$serverIp = $_SERVER['SERVER_ADDR'] ?? '127.0.0.1';
$resolveOpt = [$hostHeader . ':443:' . $serverIp];
$targetUrl = 'https://' . $hostHeader . '/cypht/';
$jar = tempnam('/tmp', 'mhost_cy_');

$cookies = [];
$collectCookie = static function ($curl, string $header) use (&$cookies): int {
    if (stripos($header, 'Set-Cookie:') === 0) {
        $rawCookie = trim(substr($header, 11));
        $name = strtok($rawCookie, '=');
        if ($name !== false) {
            $cookies[$name] = $rawCookie;
        }
    }
    return strlen($header);
};

$ua = $_SERVER['HTTP_USER_AGENT'] ?? 'Mozilla/5.0';
$ch1 = curl_init($targetUrl);
curl_setopt_array($ch1, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_SSL_VERIFYPEER => false,
    CURLOPT_SSL_VERIFYHOST => false,
    CURLOPT_RESOLVE => $resolveOpt,
    CURLOPT_USERAGENT => $ua,
    CURLOPT_COOKIEJAR => $jar,
    CURLOPT_COOKIEFILE => $jar,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_HEADERFUNCTION => $collectCookie,
]);
$html = (string)curl_exec($ch1);
curl_close($ch1);

$pageKey = '';
if (preg_match('/name="hm_page_key"\s+value="([^"]+)"/', $html, $m)) {
    $pageKey = $m[1];
}

$ch2 = curl_init($targetUrl);
curl_setopt_array($ch2, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query([
        'hm_page_key' => $pageKey,
        'username' => (string)$data['login'],
        'password' => (string)$data['secret'],
        'stay_logged_in' => '1',
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_SSL_VERIFYPEER => false,
    CURLOPT_SSL_VERIFYHOST => false,
    CURLOPT_RESOLVE => $resolveOpt,
    CURLOPT_USERAGENT => $ua,
    CURLOPT_COOKIEJAR => $jar,
    CURLOPT_COOKIEFILE => $jar,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_HEADERFUNCTION => $collectCookie,
]);
curl_exec($ch2);
curl_close($ch2);
@unlink($jar);

foreach ($cookies as $c) {
    header('Set-Cookie: ' . $c, false);
}
header('Location: /cypht/', true, 302);
exit;
EOF

chown -R hestiamail:www-data "$CYPHT_DIR" "$CYPHT_DATA"
chmod -R 0770 "$CYPHT_DATA"

echo ">>> [MHost Cypht] Configurando pool PHP-FPM dedicado (/run/php/php-cypht.sock)..."
POOL_FILE="/etc/php/${PHP_VER}/fpm/pool.d/mhost-cypht.conf"
cat << EOF > "$POOL_FILE"
[mhost-cypht]
user = hestiamail
group = hestiamail
listen = /run/php/php-cypht.sock
listen.owner = www-data
listen.group = www-data
listen.mode = 0660
pm = ondemand
pm.max_children = 10
pm.process_idle_timeout = 30s
pm.max_requests = 500
php_admin_value[open_basedir] = ${CYPHT_DIR}/:${CYPHT_DATA}/:/var/lib/hestiamail/mhost-sso/:/tmp/:/etc/mime.types
php_admin_value[upload_max_filesize] = 25M
php_admin_value[post_max_size] = 30M
php_admin_value[memory_limit] = 192M
EOF

"php-fpm${PHP_VER}" -t && systemctl reload "php${PHP_VER}-fpm"

echo ">>> [MHost Cypht] Configurando rota /cypht/ no Nginx..."
patch_nginx_cypht() {
  local f="$1"
  [ -f "$f" ] || return 0
  python3 - "$f" << 'PY'
import sys, re
p = sys.argv[1]
s = open(p).read()
cypht_block = """    location = /cypht { return 301 /cypht/; }

    location = /cypht/ {
        include       /etc/nginx/fastcgi_params;
        fastcgi_param SCRIPT_FILENAME /var/lib/cypht/site/index.php;
        fastcgi_pass  unix:/run/php/php-cypht.sock;
    }

    location /cypht/ {
        alias /var/lib/cypht/site/;
        index index.php;
        location ~ ^/cypht/(?<cy_php>.+?\\.php)$ {
            include       /etc/nginx/fastcgi_params;
            fastcgi_index index.php;
            fastcgi_param SCRIPT_FILENAME /var/lib/cypht/site/$cy_php;
            fastcgi_pass  unix:/run/php/php-cypht.sock;
        }
    }"""
if "location = /cypht/ {" not in s:
    if "location = /cypht {" in s:
        s = re.sub(r'    location = /cypht \{.*?    location /webmail/ \{', cypht_block + '\n\n    location /webmail/ {', s, flags=re.S)
    elif "    location /webmail/ {" in s:
        s = s.replace("    location /webmail/ {", cypht_block + "\n\n    location /webmail/ {", 1)
    open(p, "w").write(s)
PY
  echo "   - Atualizado: $f"
}

patch_nginx_cypht "/usr/local/hestia/data/templates/web/nginx/php-fpm/mhost-proxy.stpl"
for conf in /home/mhostadmin/conf/web/*/nginx.ssl.conf; do
  patch_nginx_cypht "$conf"
done
nginx -t && systemctl reload nginx

echo ">>> [MHost Cypht] Concluído com sucesso!"
