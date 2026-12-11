import { RunLifecycleStatus } from "@/lib/transport";

export type TopNavTab = "Purchasing" | "Inventory" | "Suppliers" | "Orders";

export type ActorRole = "AI" | "Code" | "Supplier" | "You";

export interface PhaseDefinition {
  number: number;
  title: string;
  stepIds: string[];
  idleText: string;
  defaultDoneText: string;
}

export const DEMO_RUN_ID = "22222222-2222-4222-8222-222222222222";
export const DEMO_WORKSPACE_ID = "11111111-1111-4111-8111-111111111111";
export const HOW_IT_WORKS_STORAGE_KEY = "procureflow.showHowItWorks";

export const TOP_NAV_TABS: readonly TopNavTab[] = [
  "Purchasing",
  "Inventory",
  "Suppliers",
  "Orders",
];

/** Ordered 6-phase user-facing progress timeline mapped to DAG step IDs. */
export const PHASES: readonly PhaseDefinition[] = [
  {
    number: 1,
    title: "Understood your request",
    stepIds: ["parse_goal"],
    idleText: "Reading your budget and delivery rules",
    defaultDoneText: "Budget, delivery time and supplier limit set",
  },
  {
    number: 2,
    title: "Checked orders and stock",
    stepIds: ["load_context"],
    idleText: "Checking open orders and current warehouse stock",
    defaultDoneText: "12 open orders · short on rice, oil and sugar",
  },
  {
    number: 3,
    title: "Got supplier prices",
    stepIds: ["request_quotes", "await_quotes"],
    idleText: "Requesting prices from active suppliers",
    defaultDoneText: "All 3 suppliers replied (one with partial stock)",
  },
  {
    number: 4,
    title: "Compared options",
    stepIds: ["optimize", "policy_check"],
    idleText: "Comparing prices, speed and supplier rules",
    defaultDoneText: "3 plans ready · 1 thing to double-check",
  },
  {
    number: 5,
    title: "Your approval",
    stepIds: ["approval_gate"],
    idleText: "Waiting for plan comparison",
    defaultDoneText: "Approved by you",
  },
  {
    number: 6,
    title: "Place orders",
    stepIds: ["commit_pos", "send_pos", "summarize"],
    idleText: "Orders go out only after you approve",
    defaultDoneText: "Purchase orders sent and acknowledged",
  },
];

export const REQUEST_STATUS_PILL: Record<
  RunLifecycleStatus,
  { label: string; className: string }
> = {
  queued: {
    label: "Working on it",
    className: "bg-[#E8F1FB] text-[#1E5699] border-[#C8DDF6]",
  },
  running: {
    label: "Working on it",
    className: "bg-[#E8F1FB] text-[#1E5699] border-[#C8DDF6]",
  },
  awaiting_approval: {
    label: "Needs your approval",
    className: "bg-[#FFF3D4] text-[#8A5A00] border-[#F3D899]",
  },
  committing: {
    label: "Placing orders",
    className: "bg-[#E6F4EF] text-[#1D6B57] border-[#C5E5DA]",
  },
  completed: {
    label: "Orders placed",
    className: "bg-[#E6F4EF] text-[#1D6B57] border-[#C5E5DA]",
  },
  failed: {
    label: "Something went wrong",
    className: "bg-rose-100 text-rose-900 border-rose-300",
  },
  cancelled: {
    label: "Something went wrong",
    className: "bg-slate-200 text-slate-800 border-slate-300",
  },
};

export const PLAN_DISPLAY_NAMES: Record<string, string> = {
  cheapest: "Cheapest",
  fastest: "Fastest",
  balanced: "Recommended",
};

/** Human-readable labels for backend tool names across progress & action logs. */
export const FRIENDLY_ACTION_NAMES: Record<string, string> = {
  get_open_orders: "Checked open orders",
  get_inventory: "Checked warehouse stock",
  compute_shortfalls: "Calculated shortfalls",
  get_supplier_catalog: "Checked supplier catalog",
  request_quotes: "Asked suppliers for prices",
  get_quotes: "Checked replies",
  poll_quotes: "Checked replies",
  optimize: "Compared options",
  policy_check: "Double-checked the plan",
  create_gate: "Prepared approval request",
  commit_purchase_orders: "Placed orders",
  send_purchase_orders: "Sent orders to suppliers",
};

export const QUICK_CHANGE_CHIPS = [
  { label: "Faster delivery", prompt: "No supplier slower than 2 days" },
  { label: "Lower cost", prompt: "Keep total cost as low as possible" },
  { label: "Fewer suppliers", prompt: "Use at most 2 suppliers" },
] as const;

export const STAGE_COLUMNS = [
  "1 UNDERSTAND",
  "2 STOCK",
  "3 PRICES",
  "4 COMPARE",
  "5 APPROVAL",
  "6 ORDER",
] as const;

/** Fixed grid coordinates and actor attribution for known DAG nodes. */
export const NODE_LAYOUT_META: Record<
  string,
  { col: number; row: number; shortLabel: string; actor: ActorRole }
> = {
  parse_goal: { col: 0, row: 0, shortLabel: "Understand request", actor: "AI" },
  load_context: { col: 1, row: 0, shortLabel: "Load orders & stock", actor: "Code" },
  request_quotes: { col: 2, row: 0, shortLabel: "Ask for prices", actor: "Code" },
  await_quotes: { col: 2, row: 1, shortLabel: "Wait for replies", actor: "Supplier" },
  optimize: { col: 3, row: 0, shortLabel: "Compare options", actor: "Code" },
  policy_check: { col: 3, row: 1, shortLabel: "Double-check plan", actor: "Code" },
  approval_gate: { col: 4, row: 0, shortLabel: "Your approval", actor: "You" },
  commit_pos: { col: 5, row: 0, shortLabel: "Place orders", actor: "Code" },
  send_pos: { col: 5, row: 1, shortLabel: "Send to suppliers", actor: "Code" },
  summarize: { col: 5, row: 2, shortLabel: "Write summary", actor: "AI" },
};

export const ACTOR_BADGE_STYLES: Record<ActorRole, string> = {
  AI: "bg-[#EFEAFF] text-[#4C3D99] border-[#DCD2FF]",
  Code: "bg-[#E6F4EF] text-[#1D6B57] border-[#C5E5DA]",
  Supplier: "bg-[#E8F1FB] text-[#1E5699] border-[#C8DDF6]",
  You: "bg-[#FFF3D4] text-[#8A5A00] border-[#F3D899]",
};
