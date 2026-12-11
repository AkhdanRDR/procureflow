
from langgraph.graph import StateGraph, START, END

from app.state import AgentState
from app.nodes import (
    parse_goal,
    load_context,
    request_quotes,
    await_quotes,
    optimize,
    policy_check,
    approval_gate,
    commit_pos,
    send_pos,
    summarize,
)


def route_after_approval(state: AgentState):
    """Menentukan langkah berdasarkan keputusan owner."""

    if state.get("approval_status") == "approved":
        return "commit_pos"

    if state.get("approval_status") == "rejected":
        return "optimize"

    return END


def create_agent_graph():
    graph = StateGraph(AgentState)

    # Register nodes
    graph.add_node("parse_goal", parse_goal)
    graph.add_node("load_context", load_context)
    graph.add_node("request_quotes", request_quotes)
    graph.add_node("await_quotes", await_quotes)
    graph.add_node("optimize", optimize)
    graph.add_node("policy_check", policy_check)
    graph.add_node("approval_gate", approval_gate)
    graph.add_node("commit_pos", commit_pos)
    graph.add_node("send_pos", send_pos)
    graph.add_node("summarize", summarize)

    # Normal execution flow
    graph.add_edge(START, "parse_goal")
    graph.add_edge("parse_goal", "load_context")
    graph.add_edge("load_context", "request_quotes")
    graph.add_edge("request_quotes", "await_quotes")
    graph.add_edge("await_quotes", "optimize")
    graph.add_edge("optimize", "policy_check")
    graph.add_edge("policy_check", "approval_gate")

    # Approval routing
    graph.add_conditional_edges(
        "approval_gate",
        route_after_approval,
        {
            "commit_pos": "commit_pos",
            "optimize": "optimize",
            END: END,
        },
    )

    # After approval
    graph.add_edge("commit_pos", "send_pos")
    graph.add_edge("send_pos", "summarize")
    graph.add_edge("summarize", END)

    return graph.compile()
