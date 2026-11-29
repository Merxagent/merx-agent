#!/bin/sh
# Calls the site's health job from inside the container, so the secret never leaves it.
exec docker exec agent-market node -e 'fetch("http://127.0.0.1:3000/api/cron/health",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}}).then(async r=>{console.log(new Date().toISOString(),r.status,(await r.text()).slice(0,300));process.exit(r.ok?0:1)}).catch(e=>{console.error(e);process.exit(1)})'
