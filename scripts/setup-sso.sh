#!/usr/bin/env bash
set -euo pipefail

echo ">>> [MHost SSO] Configurando diretórios efêmeros (/run/mhost-sso)..."
cat << 'EOF' > /etc/tmpfiles.d/mhost-sso.conf
d /run/mhost-sso 0770 root hestiamail -
d /run/mhost-sso/pma 0770 root hestiamail -
d /run/mhost-sso/rc 0770 root hestiamail -
EOF
systemd-tmpfiles --create /etc/tmpfiles.d/mhost-sso.conf || true
mkdir -p /run/mhost-sso/pma /run/mhost-sso/rc
chgrp -R hestiamail /run/mhost-sso
chmod 0770 /run/mhost-sso /run/mhost-sso/pma /run/mhost-sso/rc

echo ">>> [MHost SSO] Corrigindo PATH_INFO do Roundcube (/webmail/static.php/...) no Nginx..."
patch_nginx_webmail() {
  local f="$1"
  [ -f "$f" ] || return 0
  if grep -q 'rc_php>.*\.php)\$' "$f"; then
    python3 - "$f" << 'PY'
import sys, re
p = sys.argv[1]
s = open(p).read()
new_block = """        location ~ ^/webmail/(?<rc_php>.+?\\.php)(?<rc_path>/.*)?$ {
            include       /etc/nginx/fastcgi_params;
            fastcgi_index index.php;
            fastcgi_param SCRIPT_FILENAME /var/lib/roundcube/public_html/$rc_php;
            fastcgi_param PATH_INFO $rc_path;
            fastcgi_pass  unix:/run/php/www.sock;
        }"""
s = re.sub(
    r'[ \t]*location ~ \^/webmail/\(\?<rc_php>\.\*\\\.php\)\$ \{[^}]*\}',
    new_block,
    s,
    flags=re.S
)
open(p, 'w').write(s)
PY
    echo "   - Atualizado: $f"
  fi
}

patch_nginx_webmail "/usr/local/hestia/data/templates/web/nginx/php-fpm/mhost-proxy.stpl"
for conf in /home/mhostadmin/conf/web/*/nginx.ssl.conf; do
  patch_nginx_webmail "$conf"
done
nginx -t && systemctl reload nginx

echo ">>> [MHost SSO] Configurando phpMyAdmin Signon SSO..."
mkdir -p /etc/phpmyadmin/conf.d
cat << 'EOF' > /etc/phpmyadmin/conf.d/mhost-sso.php
<?php
// MHost 1-Click Signon Server (isolated per client)
if (!isset($i)) {
    $i = 1;
}
$i++;
$cfg['Servers'][$i]['auth_type'] = 'signon';
$cfg['Servers'][$i]['SignonSession'] = 'MHostPmaSignon';
$cfg['Servers'][$i]['SignonURL'] = '/phpmyadmin/mhost-sso.php';
$cfg['Servers'][$i]['host'] = 'localhost';
$cfg['Servers'][$i]['compress'] = false;
$cfg['Servers'][$i]['AllowNoPassword'] = false;
EOF

cat << 'EOF' > /usr/share/phpmyadmin/mhost-sso.php
<?php
declare(strict_types=1);

$token = $_GET['token'] ?? '';
if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
    http_response_code(400);
    echo 'Token SSO inválido.';
    exit;
}

$file = '/run/mhost-sso/pma/' . $token . '.json';
if (!is_file($file)) {
    http_response_code(410);
    echo 'Sessão SSO expirada ou já utilizada. Clique novamente em "Abrir phpMyAdmin" no MHost.';
    exit;
}

$raw = @file_get_contents($file);
@unlink($file);

$data = is_string($raw) ? json_decode($raw, true) : null;
if (!is_array($data) || empty($data['user']) || empty($data['password']) || (int)($data['exp'] ?? 0) < time()) {
    http_response_code(410);
    echo 'Sessão SSO expirada. Clique novamente em "Abrir phpMyAdmin" no MHost.';
    exit;
}

session_name('MHostPmaSignon');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/phpmyadmin/',
    'secure' => true,
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();
$_SESSION['PMA_single_signon_user'] = (string)$data['user'];
$_SESSION['PMA_single_signon_password'] = (string)$data['password'];
$_SESSION['PMA_single_signon_host'] = 'localhost';
$_SESSION['PMA_single_signon_HMAC_secret'] = hash('sha1', uniqid((string)random_int(0, PHP_INT_MAX), true));
session_write_close();

$dest = '/phpmyadmin/index.php?server=2';
if (!empty($data['db']) && preg_match('/^[a-zA-Z0-9_]+$/', (string)$data['db'])) {
    $dest .= '&route=/database/structure&db=' . rawurlencode((string)$data['db']);
}
header('Location: ' . $dest, true, 302);
exit;
EOF
chmod 0644 /etc/phpmyadmin/conf.d/mhost-sso.php /usr/share/phpmyadmin/mhost-sso.php

echo ">>> [MHost SSO] Configurando Dovecot Master User..."
mkdir -p /etc/mhost
if [ ! -s /etc/mhost/webmail-master.secret ]; then
  openssl rand -hex 24 > /etc/mhost/webmail-master.secret
fi
chmod 0600 /etc/mhost/webmail-master.secret
MASTER_SECRET="$(cat /etc/mhost/webmail-master.secret)"
MASTER_HASH="$(doveadm pw -s SHA512-CRYPT -p "$MASTER_SECRET")"
printf 'mhost_master:%s\n' "$MASTER_HASH" > /etc/dovecot/master-users
chown root:dovecot /etc/dovecot/master-users
chmod 0640 /etc/dovecot/master-users

cat << 'EOF' > /etc/dovecot/conf.d/10-mhost-master.conf
auth_master_user_separator = *

passdb {
  driver = passwd-file
  args = /etc/dovecot/master-users
  master = yes
  pass = yes
}
EOF
doveconf -n >/dev/null
systemctl reload dovecot

echo ">>> [MHost SSO] Instalando plugin Roundcube mhost_sso..."
mkdir -p /var/lib/roundcube/plugins/mhost_sso
cat << 'EOF' > /var/lib/roundcube/plugins/mhost_sso/mhost_sso.php
<?php
class mhost_sso extends rcube_plugin
{
    public $task = 'login|mail|settings|addressbook';

    public function init()
    {
        $this->add_hook('startup', [$this, 'startup']);
        $this->add_hook('authenticate', [$this, 'authenticate']);
        $this->add_hook('storage_connect', [$this, 'storage_connect']);
        $this->add_hook('smtp_connect', [$this, 'smtp_connect']);
    }

    public function startup($args)
    {
        $token = $_GET['_mhost_sso'] ?? '';
        if (is_string($token) && preg_match('/^[a-f0-9]{64}$/', $token)) {
            $rcmail = rcmail::get_instance();
            if (!empty($_SESSION['user_id'])) {
                $rcmail->kill_session();
            }
            $args['task'] = 'login';
            $args['action'] = 'login';
        }
        return $args;
    }

    public function authenticate($args)
    {
        $token = $_GET['_mhost_sso'] ?? '';
        if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
            return $args;
        }

        $file = '/run/mhost-sso/rc/' . $token . '.json';
        if (!is_file($file)) {
            return $args;
        }

        $raw = @file_get_contents($file);
        @unlink($file);

        $data = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($data) || empty($data['email']) || empty($data['secret']) || (int)($data['exp'] ?? 0) < time()) {
            return $args;
        }

        $args['user'] = (string)$data['email'];
        $args['pass'] = 'MHOST_SSO:' . (string)$data['secret'];
        $args['host'] = 'localhost';
        $args['cookiecheck'] = false;
        $args['valid'] = true;
        return $args;
    }

    public function storage_connect($args)
    {
        if (!empty($args['pass']) && str_starts_with((string)$args['pass'], 'MHOST_SSO:')) {
            $args['user'] = $args['user'] . '*mhost_master';
            $args['pass'] = substr((string)$args['pass'], 10);
        }
        return $args;
    }

    public function smtp_connect($args)
    {
        if (!empty($args['smtp_pass']) && str_starts_with((string)$args['smtp_pass'], 'MHOST_SSO:')) {
            $args['smtp_user'] = ($args['smtp_user'] ?: '%u') . '*mhost_master';
            $args['smtp_pass'] = substr((string)$args['smtp_pass'], 10);
        }
        return $args;
    }
}
EOF
chown -R hestiamail:www-data /var/lib/roundcube/plugins/mhost_sso

if ! grep -q '"mhost_sso"' /etc/roundcube/config.inc.php; then
  sed -i 's/\(\$config\["plugins"\] = \[\)/\1"mhost_sso", /' /etc/roundcube/config.inc.php
fi

echo ">>> [MHost SSO] Concluído com sucesso!"
