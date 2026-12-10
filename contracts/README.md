# contracts

Single source of truth shared by all four members. Changing anything here needs a PR approved by M1, M2 and M3.
- `core.openapi.yaml`, `agent.openapi.yaml`, `sim.openapi.yaml` — REST contracts (Prism mocks: `npx @stoplight/prism-cli mock contracts/core.openapi.yaml -p 4010`)
- `events.schema.json` — SignalR event payloads (JSON Schema 2020-12)
- `hash-test-vectors.json` — canonical-JSON + SHA-256 vectors every language must pass
- `fixtures/golden-run.events.jsonl` — recorded run (55 events, includes reject -> replan); each line `{delay_ms, event}`; the frontend MockTransport replays it
- Validate: `python scripts/validate_contracts.py`; regenerate fixtures: `python scripts/gen_fixtures.py`
