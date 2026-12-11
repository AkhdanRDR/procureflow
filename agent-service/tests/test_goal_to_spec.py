import os

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
HEADERS = {"x-service-token": os.getenv("SERVICE_TOKEN", "dev-service-token-change-me")}

CASES = [
    pytest.param(
        "Penuhi kekurangan stok beras 400 sak 5kg", 30_000_000, {"RICE-5KG"}, id="beras"
    ),
    pytest.param(
        "Beli minyak goreng 2L sebanyak 120 pouch", 6_000_000, {"OIL-2L"}, id="minyak"
    ),
    pytest.param("Butuh gula pasir 1kg 200 kg", 5_000_000, {"SUGAR-1KG"}, id="gula"),
    pytest.param(
        "Penuhi shortfall beras, minyak, dan gula",
        50_000_000,
        {"RICE-5KG", "OIL-2L", "SUGAR-1KG"},
        id="shortfall-3-sku",
    ),
    pytest.param(
        "Stok mi instan 10 dus dan kopi 50 pcs",
        3_000_000,
        {"NOODLE-BOX", "COFFEE-200G"},
        id="mi-kopi",
    ),
    pytest.param(
        "Kebutuhan dapur: telur 20kg, tepung 30kg, garam 40 pcs",
        3_000_000,
        {"EGG-1KG", "FLOUR-1KG", "SALT-500G"},
        id="dapur",
    ),
    pytest.param(
        "Perlengkapan kebersihan: deterjen 50 pcs, sabun 100 pcs",
        2_000_000,
        {"DETERGENT-800G", "SOAP-BAR-80G"},
        id="kebersihan",
    ),
    pytest.param(
        "Stok kaleng: sarden 100 pcs dan kornet 50 pcs",
        3_000_000,
        {"SARDINE-155G", "CORNED-BEEF-198G"},
        id="kaleng",
    ),
]


@pytest.mark.parametrize("goal,budget,expected_skus", CASES)
def test_goal_accepted(goal, budget, expected_skus):
    """Kontrak POST /runs: goal valid -> 202 dan run_id dikembalikan."""
    body = {"run_id": "run-test-1", "workspace_id": "ws-test", "goal": goal}
    res = client.post("/runs", json=body, headers=HEADERS)

    assert res.status_code == 202
    assert res.json() == {"run_id": "run-test-1", "status": "accepted"}


@pytest.mark.skip(reason="M3: graf LangGraph belum ada, spec belum dihasilkan")
@pytest.mark.parametrize("goal,budget,expected_skus", CASES)
def test_goal_to_spec(goal, budget, expected_skus):
    """Aktifkan setelah M3: ambil spec dari event/replay, lalu cek isinya."""
    spec = ...  # TODO: ambil spec hasil run (event ke Core atau replay_fixture)
    skus = {item["sku_id"] for item in spec["items"]}

    assert spec["total_idr"] <= budget
    assert expected_skus <= skus
    assert all(item["qty"] > 0 for item in spec["items"])


def test_goal_too_short_rejected():
    body = {"run_id": "r", "workspace_id": "w", "goal": "abc"}  # min_length=5
    assert client.post("/runs", json=body, headers=HEADERS).status_code == 422


def test_missing_token_rejected():
    body = {"run_id": "r", "workspace_id": "w", "goal": "beras 100 sak"}
    res = client.post("/runs", json=body)
    assert res.status_code == 401
    assert res.json()["detail"]["error"]["code"] == "UNAUTHENTICATED"


def test_resume_invalid_decision_rejected():
    body = {
        "gate_id": "g1",
        "decision": "maybe",
        "idempotency_key": "k1",
    }  # harus approved|rejected
    assert client.post("/runs/r1/resume", json=body, headers=HEADERS).status_code == 422


def test_unknown_run_404():
    res = client.get("/runs/tidak-ada", headers=HEADERS)
    assert res.status_code == 404
    assert res.json()["detail"]["error"]["code"] == "NOT_FOUND"
