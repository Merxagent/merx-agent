#!/bin/bash
# Asks for the Anthropic API key without showing it, stores it in .env and restarts the site.
# Run on the VPS:  /opt/agent-market/set-anthropic-key.sh
# Optional second step: pick the model (Enter keeps claude-opus-5-5).
set -e
cd /opt/agent-market
read -rsp "Anthropic API key (sk-ant-...): " KEY; echo
KEY=$(printf '%s' "$KEY" | tr -d '[:space:]')
[[ "$KEY" =~ ^sk-ant-[A-Za-z0-9_-]{20,}$ ]] || { echo "Format salah: key Anthropic diawali sk-ant-"; exit 1; }
read -rp "Model [claude-opus-5-5]: " MODEL
MODEL=$(printf '%s' "${MODEL:-claude-opus-5-5}" | tr -d '[:space:]')
[[ "$MODEL" =~ ^claude-[a-z0-9-]+$ ]] || { echo "Nama model tidak valid"; exit 1; }
cp .env ".env.bak-$(date +%s)"
grep -v -E '^(ANTHROPIC_API_KEY|MERX_AI_MODEL)=' .env > .env.new || true
printf 'ANTHROPIC_API_KEY=%s\nMERX_AI_MODEL=%s\n' "$KEY" "$MODEL" >> .env.new
chmod 600 .env.new && mv .env.new .env
unset KEY
docker compose up -d --force-recreate 2>&1 | tail -1
for i in $(seq 1 24); do s=$(docker inspect -f '{{.State.Health.Status}}' agent-market); [[ "$s" == healthy ]] && break; sleep 5; done
echo "health: $s"
docker exec agent-market node -e "fetch('http://127.0.0.1:3000/api/v1/live').then(r=>r.json()).then(d=>console.log('AI:', JSON.stringify(d.ai)))"
