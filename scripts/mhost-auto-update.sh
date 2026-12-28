#!/usr/bin/env bash
set -euo pipefail

# MHost — Verificação Diária & Auto-Update Seguro (GPL-3.0)
MHOST_DIR="/opt/mhost"
STATE_FILE="${MHOST_DIR}/data/auto-update-state.json"
LOCK_FILE="/tmp/mhost-auto-update.lock"
SELF_STATUS_FILE="/tmp/mhost-self-update.status"
SELF_LOG_FILE="/tmp/mhost-self-update.log"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

if [[ ! -d "${MHOST_DIR}/.git" ]]; then
  exit 0
fi

cd "$MHOST_DIR"
mkdir -p "${MHOST_DIR}/data"

# Lê configuração atual (enabled / hour)
ENABLED="false"
HOUR="4"
if [[ -f "$STATE_FILE" ]]; then
  ENABLED="$(node -e 'try{const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(d.enabled?"true":"false")}catch{console.log("false")}' "$STATE_FILE")"
  HOUR="$(node -e 'try{const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(Number.isInteger(d.hour)?d.hour:4)}catch{console.log(4)}' "$STATE_FILE")"
fi

# Busca atualizações no GitHub
git fetch origin main --tags >/dev/null 2>&1 || exit 0
LOCAL_SHA="$(git rev-parse HEAD 2>/dev/null || echo "")"
REMOTE_SHA="$(git rev-parse origin/main 2>/dev/null || echo "")"
LOCAL_SHORT="$(git rev-parse --short HEAD 2>/dev/null || echo "local")"
REMOTE_SHORT="$(git rev-parse --short origin/main 2>/dev/null || echo "local")"
NOW_ISO="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

write_state() {
  local avail="$1"
  local result="$2"
  local cur_short="$3"
  node -e '
    const fs = require("fs");
    const out = {
      enabled: process.argv[2] === "true",
      hour: Number(process.argv[3]) || 4,
      lastCheckAt: process.argv[4],
      updateAvailable: process.argv[5] === "true",
      localCommit: process.argv[6],
      remoteCommit: process.argv[7],
      lastResult: process.argv[8],
    };
    fs.writeFileSync(process.argv[1], JSON.stringify(out, null, 2));
  ' "$STATE_FILE" "$ENABLED" "$HOUR" "$NOW_ISO" "$avail" "$cur_short" "$REMOTE_SHORT" "$result"
  chmod 600 "$STATE_FILE"
}

if [[ -z "$LOCAL_SHA" || -z "$REMOTE_SHA" || "$LOCAL_SHA" == "$REMOTE_SHA" ]]; then
  write_state "false" "up-to-date" "$LOCAL_SHORT"
  exit 0
fi

# Há nova versão disponível
if [[ "$ENABLED" != "true" ]]; then
  write_state "true" "update-available" "$LOCAL_SHORT"
  exit 0
fi

# Auto-Update ativo: aplica com segurança
if [[ "$(cat "$SELF_STATUS_FILE" 2>/dev/null || echo idle)" == "running" ]]; then
  exit 0
fi

echo "running" > "$SELF_STATUS_FILE"
{
  echo ">>> [Auto-Update $(date '+%Y-%m-%d %H:%M:%S')] Nova versão detectada (${LOCAL_SHORT} -> ${REMOTE_SHORT})"
  echo ">>> [1/4] Baixando código do GitHub..."
  git pull --ff-only origin main
  echo ">>> [2/4] Atualizando dependências..."
  (pnpm install --no-frozen-lockfile --ignore-scripts || true)
  echo ">>> [3/4] Compilando nova versão do MHost (Next.js)..."
  ./node_modules/.bin/next build
  echo ">>> [4/4] Reiniciando serviço mhost.service..."
  echo "restarting" > "$SELF_STATUS_FILE"
  sleep 1
  echo "done" > "$SELF_STATUS_FILE"
  NEW_SHORT="$(git rev-parse --short HEAD 2>/dev/null || echo "$REMOTE_SHORT")"
  write_state "false" "updated-to-${NEW_SHORT}" "$NEW_SHORT"
  systemctl restart mhost.service
} > "$SELF_LOG_FILE" 2>&1 || {
  echo ">>> [Auto-Update] Falhou — serviço atual preservado sem reinício." >> "$SELF_LOG_FILE"
  echo "error" > "$SELF_STATUS_FILE"
  write_state "true" "error" "$LOCAL_SHORT"
  exit 1
}
