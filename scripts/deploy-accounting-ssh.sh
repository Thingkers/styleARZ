#!/usr/bin/env bash
# Deploy the standalone Accounting app (accountings.stylearz.com).
# Touches ONLY /home/<user>/stylearz-accounting — never the live StyleARZ app or its database.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CREDS="$ROOT/credentials.json"
APP_DIR_NAME="stylearz-accounting"

if [[ ! -f "$CREDS" ]]; then
  echo "Missing credentials.json — copy from credentials.example.json and fill it in."
  exit 1
fi

HOST="$(node -e "console.log(require('$CREDS').ssh.host)")"
PORT="$(node -e "console.log(require('$CREDS').ssh.port || 21098)")"
USER="$(node -e "console.log(require('$CREDS').ssh.username)")"
KEY="$(node -e "const p=require('$CREDS').ssh.privateKeyPath||''; console.log(p.replace(/^~/, require('os').homedir()))")"
REMOTE="/home/$USER/$APP_DIR_NAME"
VENV_NM="/home/$USER/nodevenv/$APP_DIR_NAME/18/lib/node_modules"

SSH_OPTS=(-p "$PORT" -o StrictHostKeyChecking=accept-new)
if [[ -n "$KEY" && -f "$KEY" ]]; then
  SSH_OPTS+=(-i "$KEY")
fi

echo "==> Building accounting frontend"
cd "$ROOT"
npx vite build --config accounting/vite.config.mjs

echo "==> Ensuring remote directory $REMOTE"
ssh "${SSH_OPTS[@]}" "$USER@$HOST" "mkdir -p '$REMOTE/uploads/expenses' '$REMOTE/tmp'"

echo "==> Syncing accounting app"
rsync -az --delete \
  --filter 'P node_modules' --filter 'P node_modules/**' \
  --filter 'P uploads' --filter 'P uploads/**' \
  --exclude '.env' \
  --exclude 'credentials.json' \
  --exclude 'node_modules' \
  --exclude 'client' \
  --exclude 'vite.config.mjs' \
  --exclude 'tmp' \
  --exclude '.DS_Store' \
  -e "ssh ${SSH_OPTS[*]}" \
  "$ROOT/accounting/" "$USER@$HOST:$REMOTE/"

echo "==> Checking node_modules link (CloudLinux requirement)"
ssh "${SSH_OPTS[@]}" "$USER@$HOST" "cd '$REMOTE' && if [ -d node_modules ] && [ ! -L node_modules ]; then rm -rf node_modules; echo removed_real_node_modules; fi && if [ ! -e node_modules ] && [ -d '$VENV_NM' ]; then ln -sfn '$VENV_NM' node_modules; echo linked_node_modules; elif [ -L node_modules ]; then echo symlink_ok; else echo no_node_modules_run_npm_install_in_cpanel; fi && test -f public/index.html && echo public_ok || echo public_MISSING"

echo "Done. Files are at $REMOTE"
echo "Next in cPanel → Setup Node.js App → stylearz-accounting:"
echo "  Run NPM Install (only if package.json changed), then Restart."
