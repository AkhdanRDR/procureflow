# ProcureFlow

![Next.js](https://img.shields.io/badge/Next.js-000?logo=nextdotjs&logoColor=white)
![ASP.NET Core](https://img.shields.io/badge/ASP.NET%20Core-512BD4?logo=dotnet&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![OR-Tools](https://img.shields.io/badge/OR--Tools-4285F4?logo=google&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
[![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml)

**An agentic procurement desk for small and medium businesses.** Tell it *"Restock for next week's orders, budget Rp 50M, prefer suppliers under 3 days"*. The agent finds the shortfalls, requests supplier quotes, solves a constrained optimisation, and proposes three purchase plans. **It stops at an approval gate.** You edit, approve, or reject with feedback (it replans). Only then are purchase orders created, and the backend refuses to commit anything that does not match, byte for byte, what you approved.

- **Live demo:** _<Vercel URL>_ (every visitor gets an isolated, pre-seeded workspace; *Reset demo* restores it)
- **Architecture and contracts:** [DESIGN.md](DESIGN.md) · **Data model:** [docs/ERD.md](docs/ERD.md) · **Deploying:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · **Team workflow:** [CONTRIBUTING.md](CONTRIBUTING.md)

## How it meets the agent criteria
| Criterion | Where |
|---|---|
| Beyond text generation | Real DB mutations, async webhooks, OR-Tools solver run by the agent's tools |
| Tool calling and action execution | 12 typed tool endpoints ([DESIGN.md §7](DESIGN.md)), full audit log, live tool-call timeline in the UI |
| Reasoning and task decomposition | 10-node LangGraph plan, visible live; replans from human feedback |
| Human-in-the-loop | Approval gate with SHA-256 payload hash + HMAC signature + DB triggers ([DESIGN.md §10](DESIGN.md)) |

## Quick start (backend, one command)
```bash
cp .env.example .env          # add ANTHROPIC_API_KEY (or OPENAI_API_KEY) for live LLM calls
docker compose up --build     # postgres, redis, core-api :8080, agent-service :8000, supplier-sim :8081
cd frontend && npm install && npm run dev      # http://localhost:3000
```
Without the backend: `NEXT_PUBLIC_USE_MOCK_EVENTS=true npm run dev` replays a recorded run.

## Repository layout
```
.
├── README.md  DESIGN.md  CONTRIBUTING.md  schema.sql  docker-compose.yml  docker-compose.prod.yml  Caddyfile  .env.example
├── frontend/        Next.js App Router: Mission Control, plan graph, Approval Card
├── core-api/        ASP.NET Core: domain API, approval gate, OR-Tools optimiser, SignalR hub
├── supplier-sim/    ASP.NET Core: simulated suppliers, signed webhooks, chaos knobs
├── agent-service/   FastAPI + LangGraph (app/) and Jupyter prototypes (notebooks/)
├── contracts/       OpenAPI (core, agent, sim), events JSON Schema, hash test vectors, recorded run fixture
├── seed/            Demo data loaded into each workspace
├── tests/           Playwright golden path, db_smoke.sql
├── docs/            ERD, deployment guide
├── scripts/         validate_contracts.py, gen_fixtures.py, smoke.sh, set-db-passwords.sh
└── .github/         CI (path-filtered), CODEOWNERS, PR template
```

## Verify the contracts locally
```bash
pip install jsonschema openapi-spec-validator pyyaml && python scripts/validate_contracts.py
npx @stoplight/prism-cli mock contracts/core.openapi.yaml -p 4010      # mock Core for frontend / agent work
```
