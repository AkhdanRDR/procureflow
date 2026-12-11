from typing import TypedDict, Any

class AgentState(TypedDict, total=False):
    # Perintah owner
    owner_command: str

    # Hasil parsing LLM
    goal: dict[str, Any]

    # Data warehouse
    warehouse_context: dict[str, Any]

    # Penawaran supplier
    supplier_quotes: list[dict[str, Any]]

    # Hasil optimasi
    procurement_plan: dict[str, Any]

    # Hasil pemeriksaan kebijakan
    policy_check: dict[str, Any]

    # Persetujuan owner
    approval_status: str
    approval_feedback: str

    # Informasi proses
    errors: list[str]
