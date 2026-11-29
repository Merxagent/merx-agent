# Deploy

Merx Agent runs as one Docker container behind a Traefik proxy (here, the one Coolify ships). The image is built on the server from a copy of `web/`.

| Path on the server | What |
| --- | --- |
| `/opt/agent-market/src` | copy of `web/`; the image is built from it |
| `/opt/agent-market/compose.yml` | this folder's `compose.yml`: container, Traefik routing, build args |
| `/opt/agent-market/.env` | runtime settings and secrets (see `web/README.md`); never committed |
| `/opt/agent-market/data` | the JSON data store, mounted at `/data`; back it up |
| `/etc/cron.d/agent-market` | `cron.d-agent-market`: the health job every 10 minutes and the daily backup |
| `/opt/agent-market/backups` | `backup-data.sh`: a snapshot of `data/` every day at 03:17 UTC, kept 30 days |

## Redeploy

From `web/`, copy the source to the server and rebuild. The Docker build runs the test suite and stops if a test fails.

```bash
tar --exclude=node_modules --exclude=.next --exclude='.env*' -czf - . \
  | ssh root@YOUR-SERVER 'rm -rf /opt/agent-market/src && mkdir /opt/agent-market/src && tar -xzf - -C /opt/agent-market/src && cd /opt/agent-market && docker compose up -d --build'
```

## Secrets

Keys are entered on the server, never passed through a chat or a commit. Each script asks for the value without echoing it, writes it to `.env` and restarts the container:

```bash
ssh -t root@YOUR-SERVER /opt/agent-market/set-anthropic-key.sh   # ANTHROPIC_API_KEY and the Claude model
```

## Evaluation run

`POST /api/cron/eval` scores Warden and Pulse on the published case set and stores the report shown on `/methodology`. It costs a few dollars of model calls, so it only runs on request:

```bash
docker exec agent-market node -e 'fetch("http://127.0.0.1:3000/api/cron/eval",{method:"POST",headers:{authorization:"Bearer "+process.env.CRON_SECRET}}).then(r=>r.text()).then(console.log)'
```
