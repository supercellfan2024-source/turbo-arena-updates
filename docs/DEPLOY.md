# Playing over the internet

Nothing has been deployed for you. Pick one of these.

## A. Quick test with a tunnel (your PC stays the server)
Good for trying it with one friend. Your PC must stay on, and the latency depends on your upload.
1. Start the game (`TurboArena.exe` or `npm start`).
2. Install Cloudflare's `cloudflared` (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
3. Run `cloudflared tunnel --url http://localhost:3000` and send your friend the `https://….trycloudflare.com`
   address it prints. Open the same address yourself or keep using localhost.
   Set `TRUST_PROXY=1` before starting the server so login rate limits see real addresses.
The address changes every time, and anyone who has it can register.

## B. Dedicated server (recommended for real use)
The repository has a `Dockerfile`. You need: a host that supports WebSockets, HTTPS, a persistent disk
for `/data`, and a single instance (do not scale to several).

**Render** (`render.yaml` included): push the project to GitHub, then New → Blueprint and pick the repo.
The disk needs a paid instance; check current pricing.

**Any Linux VPS** near your players (for the Dominican Republic, a US East or Miami region):
```bash
docker build -t turbo-arena .
docker run -d --restart unless-stopped -p 127.0.0.1:3000:3000 -v turbo-data:/data --name turbo turbo-arena
# HTTPS with automatic certificates, using your domain pointed at the VPS:
sudo apt install caddy
sudo caddy reverse-proxy --from play.example.com --to 127.0.0.1:3000
```
Run Caddy as a service (put `play.example.com { reverse_proxy 127.0.0.1:3000 }` in `/etc/caddy/Caddyfile`).

## Settings
| Variable | Default | Meaning |
|---|---|---|
| PORT | 3000 | listen port |
| DB_FILE | data/turbo.db | database path |
| TRUST_PROXY | off | set to 1 only behind a reverse proxy or tunnel |
| SEASON_DAYS | 90 | ranked season length |

## Operating it
- Health check: `GET /health` returns players, matches, rooms and queue size.
- Back up the database file (stop the server, or use `sqlite3 turbo.db ".backup copy.db"`).
- Abandoned matches, empty rooms, stale parties and expired logins are removed automatically.

## Growing beyond one server
Auth, lobby/matchmaking and match simulation are separate modules (`auth.js`, `lobby.js`,
`matchserver.js`) but run in one process. To scale out you would move match sessions into their own
processes, put queues and presence in Redis, and move SQLite to PostgreSQL. That work is not done.
