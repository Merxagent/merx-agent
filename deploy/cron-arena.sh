#!/bin/sh
# Runs Merx Arena once from inside the container, so the secret never leaves it. Takes several minutes of model calls.
exec docker exec agent-market node -e 'fetch("http://127.0.0.1:3000/api/cron/arena",{method:"POST",headers:{authorization:"Bearer "+process.env.CRON_SECRET},signal:AbortSignal.timeout(900000)}).then(async r=>{console.log(new Date().toISOString(),r.status,(await r.text()).slice(0,600));process.exit(r.ok?0:1)}).catch(e=>{console.error(new Date().toISOString(),e);process.exit(1)})'
