# Playwright E2E (owner: Member 4)

Golden path against a deployed URL: create workspace -> start run -> approval card appears -> edit quantity (hash changes) -> reject with comment -> replan -> approve -> POs listed.
Run: `BASE_URL=https://<vercel-url> npx playwright test`. `db_smoke.sql` checks the database-level HITL guarantees.
