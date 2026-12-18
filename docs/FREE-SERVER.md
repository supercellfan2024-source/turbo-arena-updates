# Free always-on server (Render free + GitHub backup)

Render's free plan sleeps after 15 min without traffic and has no permanent disk, so:
1. The database is copied (encrypted) to a PRIVATE GitHub repo every 5 min and on shutdown, and restored at boot.
2. A free pinger keeps it awake.

Steps
1. GitHub: create a PRIVATE repo (e.g. `turbo-backup`) with a README so `main` exists.
2. GitHub > Settings > Developer settings > Fine-grained tokens: access ONLY that repo, permission Contents = Read and write.
3. Render > New > Web Service > this repo, branch `server`, Docker, plan Free. Env vars: BACKUP_REPO=you/turbo-backup, BACKUP_TOKEN=..., BACKUP_KEY=(long random), TURBO_ADMINS=FluxIsTheGoat.
4. Pinger: uptimerobot.com (free), HTTP monitor on https://YOUR-APP.onrender.com/health every 5 min.
5. Put the URL in client/server.json as {"url":"https://YOUR-APP.onrender.com"} and publish an update.
6. Register FluxIsTheGoat FIRST (first one with that name is admin).

Limits: up to ~5 min of recent data can be lost if Render restarts abruptly; free instances have 750 h/month (enough for one service).
