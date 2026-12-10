# Deployment: one monorepo, split hosting

```
Browser ──https──► Vercel (frontend/, Next.js)
   │
   └──https + wss──► api.<domain>  ──► core-api ──► agent-service (internal)
                                   │            └─► supplier-sim  (internal; optional public /status at sim.<domain>)
                                   └──► postgres, redis (internal only)
```
The browser talks to **Core only**. The agent, Postgres and Redis are never exposed to the internet.

## 1. Frontend on Vercel (Root Directory = `frontend`)
1. Vercel -> *Add New Project* -> import the GitHub repo.
2. **Root Directory:** `frontend` · Framework: Next.js (auto) · Build/Install commands: defaults.
3. Environment variables (Production **and** Preview):
   * `NEXT_PUBLIC_API_URL=https://api.<domain>`  (REST base; SignalR hub is `${NEXT_PUBLIC_API_URL}/hubs/events`)
   * `NEXT_PUBLIC_USE_MOCK_EVENTS=false`
4. Every push to a branch gets a Preview URL; `main` is Production. In *Settings -> Git* leave "Skip deployments when there are no changes to the Root Directory" enabled so backend-only commits do not rebuild the site.
5. Backend-free preview (before Core exists): set `NEXT_PUBLIC_USE_MOCK_EVENTS=true`; the UI replays `contracts/fixtures/golden-run.events.jsonl`.

## 2. Backend, Option A: single Ubuntu VPS (Docker Compose + Caddy)
Recommended for the competition: one machine, always on, no cold starts, ~2 vCPU / 4 GB RAM is enough.

```bash
# on a fresh Ubuntu 22.04/24.04 VPS (point api.<domain> and sim.<domain> A-records at its IP first)
curl -fsSL https://get.docker.com | sh
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw allow 443/udp && sudo ufw --force enable
git clone https://github.com/<org>/procureflow.git && cd procureflow
cp .env.example .env
#   edit .env: DOMAIN=<domain>, ASPNETCORE_ENVIRONMENT=Production, real secrets (openssl rand -hex 32),
#   CORS_ORIGINS=https://<project>.vercel.app,https://<custom-domain>, LLM keys
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
CORE_DB_PASSWORD=... AGENT_DB_PASSWORD=... SIM_DB_PASSWORD=... ./scripts/set-db-passwords.sh   # then update the 3 *_DB_PASSWORD vars in .env and `docker compose up -d`
./scripts/smoke.sh https://api.<domain>
```
`Caddyfile` (5 lines, automatic Let's Encrypt, WebSocket upgrade handled natively):
```
api.{$DOMAIN} {
	reverse_proxy core-api:8080
}
sim.{$DOMAIN} {
	reverse_proxy supplier-sim:8081
}
```
All app containers publish ports on `127.0.0.1` only; Caddy (80/443) is the sole public entry.
Redeploy: `git pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`.
Backups: `docker compose exec postgres pg_dump -U postgres procureflow > backup.sql`.

## 3. Backend, Option B: PaaS (Railway or Render), same repo, several services
Create one service per folder from the **same GitHub repo**:

| Service | Root Directory | Build | Public? | Health check |
|---|---|---|---|---|
| `core-api` | `core-api` | Dockerfile | **yes** (custom domain `api.<domain>`) | `/healthz` |
| `agent-service` | `agent-service` | Dockerfile | no (private networking) | `/healthz` |
| `supplier-sim` | `supplier-sim` | Dockerfile | optional | `/healthz` |
| Postgres | managed add-on | – | no | – |
| Redis | managed add-on | – | no | – |

* After provisioning Postgres, run `schema.sql` once: `psql "$DATABASE_URL" -f schema.sql` (superuser connection), then set the three role passwords (`ALTER ROLE ... PASSWORD`).
* Service-to-service URLs use the platform's **private network names** (Railway: `http://core-api.railway.internal:8080`; Render: the service's internal hostname). Put them in `AGENT_BASE_URL`, `SIM_BASE_URL`, `CORE_BASE_URL`, `CORE_PUBLIC_URL`.
* Use **always-on paid instances** for `core-api` and `agent-service` (free tiers sleep and add 30–60 s cold starts in front of a judge).
* Railway watch paths / Render `rootDir` keep builds scoped to the changed folder.

## 4. Cross-origin wiring (where things usually break)

| Concern | Setting |
|---|---|
| **CORS** | Core allows exact origins from `CORS_ORIGINS` (comma separated) **plus** `CORS_ORIGIN_REGEX` for Vercel preview URLs. Use `.SetIsOriginAllowed(...)`, `.AllowAnyHeader().AllowAnyMethod().AllowCredentials()`. `AllowCredentials` requires explicit origins (never `*`); SignalR's negotiate request needs it. Required allowed headers include `authorization`, `content-type`, `x-signalr-user-agent`, `x-requested-with`. |
| **HTTPS everywhere** | Vercel serves HTTPS, so the API must be HTTPS and the hub must be `wss://` (mixed content is blocked). Caddy provides certificates. |
| **SignalR URL** | `wss://api.<domain>/hubs/events?access_token=<JWT>`; client: `new HubConnectionBuilder().withUrl(url, { accessTokenFactory: () => token, transport: WebSockets }).withAutomaticReconnect()`. The JWT is read from the query string only on `/hubs/*` paths (`JwtBearerEvents.OnMessageReceived`). |
| **Proxy** | Caddy upgrades WebSockets automatically. Behind another proxy (Cloudflare, Nginx) enable WebSocket support and disable response buffering for `/hubs/`. |
| **Browser -> API auth** | `Authorization: Bearer <JWT>` (HS256, `JWT_SECRET`) minted by `POST /api/workspaces`; no cookies, so no SameSite problems between `*.vercel.app` and `api.<domain>`. |
| **Service-to-service auth** | `X-Service-Token: $SERVICE_TOKEN` on Core <-> Agent and Core -> Simulator, plus `X-Workspace-Id` from the agent. Constant-time comparison. Same value in all three services. Agent and Simulator ports are not public. |
| **Webhook callbacks** | Core tells the simulator where to call back: `callback_url = ${CORE_PUBLIC_URL}/webhooks/simulator/quotes` (and `/po-ack`). Same compose network: `http://core-api:8080`. Simulator on a different host: use Core's public `https://api.<domain>`. Signed with `SIM_WEBHOOK_SECRET` (HMAC-SHA256 over `timestamp.body`), 5-minute replay window, deduped by `X-Sim-Delivery-Id`. |
| **Public simulator page** (`sim.<domain>`) | Only `GET /status?workspace_id=` is unauthenticated (read-only demo panel); everything else needs `X-Service-Token`. |
| **LLM keys** | Only `agent-service` has them. Never in the frontend or in `NEXT_PUBLIC_*`. |

## 5. Pre-submission checklist
- [ ] `./scripts/smoke.sh https://api.<domain>` passes
- [ ] Playwright golden path passes against the **production** Vercel URL
- [ ] Two browsers, two workspaces, simultaneous runs do not interfere; "Reset demo" works
- [ ] Kill `agent-service` mid-run, restart, run resumes from the checkpoint
- [ ] `LLM_CACHE_MODE=replay_only` demo run works with the network cut
- [ ] `.env` is not in git; secrets rotated from dev defaults; DB role passwords changed
- [ ] README setup steps verified on a clean machine (`docker compose up --build`)
