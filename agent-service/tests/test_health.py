from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_healthz():
    assert client.get("/healthz").json()["status"] == "ok"

def test_runs_requires_token():
    r = client.post("/runs", json={"run_id": "r", "workspace_id": "w", "goal": "restock please"})
    assert r.status_code == 401
