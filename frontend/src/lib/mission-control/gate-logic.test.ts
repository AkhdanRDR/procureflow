import { describe, expect, it } from "vitest";
import { PHASES } from "./constants";
import {
  ApprovalGateData,
  areAllFlagsAcknowledged,
  computeGateLineItems,
  computeGateTotal,
  derivePhaseState,
  groupItemsBySupplier,
} from "./gate-logic";

const SAMPLE_GATE: ApprovalGateData = {
  gate_id: "gate-1",
  sequence_no: 1,
  revision: 1,
  payload_hash: "sha256:abcdef1234567890",
  selected_plan_id: "balanced",
  budget: 50_000_000,
  total: 35_000_000,
  plans: [
    {
      plan_id: "balanced",
      total_cost: 35_000_000,
      lead_time_days: 2,
      supplier_count: 2,
      savings_vs_baseline: 4_000_000,
      uncovered_qty: 0,
      duplicate_of: null,
    },
    {
      plan_id: "fastest",
      total_cost: 39_000_000,
      lead_time_days: 1,
      supplier_count: 2,
      savings_vs_baseline: 1_500_000,
      uncovered_qty: 0,
      duplicate_of: null,
    },
  ],
  items: [
    {
      supplier_id: "sup-a",
      supplier_name: "PT Beras Jaya",
      product_id: "prod-1",
      sku: "RICE-5KG",
      quantity: 100,
      unit_price: 200_000,
      lead_time_days: 2,
      line_total: 20_000_000,
    },
    {
      supplier_id: "sup-b",
      supplier_name: "CV Minyak Kita",
      product_id: "prod-2",
      sku: "OIL-2L",
      quantity: 100,
      unit_price: 150_000,
      lead_time_days: 1,
      line_total: 15_000_000,
    },
  ],
  flags: [
    {
      code: "NEW_SUPPLIER",
      severity: "warn",
      message: "PT Beras Jaya is a new supplier.",
      evidence: { supplier_id: "sup-a" },
    },
  ],
};

describe("gate-logic", () => {
  it("recalculates line items and total when quantities are edited", () => {
    const items = computeGateLineItems(SAMPLE_GATE, { "sup-a:RICE-5KG": 120 });
    expect(items[0].line_total).toBe(24_000_000);

    const total = computeGateTotal(
      SAMPLE_GATE,
      "balanced",
      null,
      { "sup-a:RICE-5KG": 120 },
      items
    );
    expect(total).toBe(39_000_000);
  });

  it("uses alternate plan quoted total when switching plans without edits", () => {
    const items = computeGateLineItems(SAMPLE_GATE, {});
    const total = computeGateTotal(SAMPLE_GATE, "fastest", "fastest", {}, items);
    expect(total).toBe(39_000_000);
  });

  it("groups items by supplier and marks NEW_SUPPLIER flags", () => {
    const items = computeGateLineItems(SAMPLE_GATE, {});
    const groups = groupItemsBySupplier(SAMPLE_GATE, items);
    expect(groups).toHaveLength(2);
    expect(groups[0].isNew).toBe(true);
    expect(groups[1].isNew).toBe(false);
  });

  it("requires all policy flags to be acknowledged", () => {
    expect(areAllFlagsAcknowledged(SAMPLE_GATE, {})).toBe(false);
    expect(
      areAllFlagsAcknowledged(SAMPLE_GATE, { "NEW_SUPPLIER-0": true })
    ).toBe(true);
  });

  it("derives phase completion from nodeStates", () => {
    const phase1 = derivePhaseState(
      PHASES[0],
      { parse_goal: { status: "ok", replanCount: 0, rationale: "Done" } },
      []
    );
    expect(phase1.isDone).toBe(true);
    expect(phase1.lastRationale).toBe("Done");
  });
});
