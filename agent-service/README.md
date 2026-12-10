# agent-service (owners: Members 3 & 4)

FastAPI + LangGraph. Contract: `../contracts/agent.openapi.yaml`. `notebooks/` is for prototyping; **anything the app needs lives in `app/`**.
Notebook -> service rule: prototype a node as a typed pure function (Pydantic in/out) in a notebook; when it passes the evaluation scenarios, move it unchanged to `app/nodes/` and turn the notebook cell into a pytest.

Run: `pip install -r requirements-dev.txt && uvicorn app.main:app --reload --port 8000` · Tests: `pytest`
