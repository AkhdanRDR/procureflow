"""Agent Service walking skeleton (Day 1). Members 3 & 4 replace the stubs with the LangGraph graph.
Contract: contracts/agent.openapi.yaml"""
import os
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="ProcureFlow Agent Service", version="0.1.0")
SERVICE_TOKEN = os.getenv("SERVICE_TOKEN", "dev-service-token-change-me")


def require_service_token(x_service_token: str = Header(default="")):
    if x_service_token != SERVICE_TOKEN:  # TODO: hmac.compare_digest
        raise HTTPException(status_code=401, detail={"error": {"code": "UNAUTHENTICATED", "message": "bad service token"}})


class StartRun(BaseModel):
    run_id: str
    workspace_id: str
    goal: str = Field(min_length=5, max_length=500)
    replay_fixture: str | None = None


class Resume(BaseModel):
    gate_id: str
    decision: str = Field(pattern="^(approved|rejected)$")
    comment: str | None = Field(default=None, max_length=500)
    payload_hash: str | None = None
    idempotency_key: str


@app.get("/healthz")
def healthz():
    return {"status": "ok", "llm": "stub", "checkpointer": "stub"}


@app.post("/runs", status_code=202, dependencies=[Depends(require_service_token)])
def start_run(body: StartRun):
    # TODO(M3): build graph, run in background task, publish events to Core /internal/events
    return {"run_id": body.run_id, "status": "accepted"}


@app.post("/runs/{run_id}/resume", status_code=202, dependencies=[Depends(require_service_token)])
def resume_run(run_id: str, body: Resume):
    # TODO(M3): graph.invoke(Command(resume=...), config={"configurable": {"thread_id": run_id}})
    return {"run_id": run_id, "status": "resumed"}


@app.get("/runs/{run_id}", dependencies=[Depends(require_service_token)])
def get_run(run_id: str):
    raise HTTPException(status_code=404, detail={"error": {"code": "NOT_FOUND", "message": "unknown run"}})
