import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Uses Node.js filesystem APIs (`node:fs/promises`), so Edge runtime is unsupported. */
export const runtime = "nodejs";

/** Always read the fixture dynamically from disk rather than caching at build time. */
export const dynamic = "force-dynamic";

/**
 * Fixture path relative to `frontend/` (Next.js `process.cwd()`).
 * Points to the shared monorepo contract fixture at `../contracts/fixtures/golden-run.events.jsonl`.
 */
const GOLDEN_RUN_FIXTURE_PATH = path.resolve(
  process.cwd(),
  "..",
  "contracts",
  "fixtures",
  "golden-run.events.jsonl"
);

/**
 * Serves the recorded golden-run NDJSON event stream for `MockTransport` replay.
 *
 * Each non-empty line in the response body is a JSON object matching
 * `RecordedFixtureLine` (`{ delay_ms, event }`).
 */
export async function GET() {
  try {
    const content = await readFile(GOLDEN_RUN_FIXTURE_PATH, "utf-8");

    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const isNotFound =
      error instanceof Error &&
      "code" in error &&
      (error as NodeJS.ErrnoException).code === "ENOENT";

    console.error("[mock-events] Failed to read golden-run fixture:", error);

    return NextResponse.json(
      {
        error: isNotFound
          ? "Mock fixture file not found"
          : "Failed to load mock event fixture",
      },
      { status: isNotFound ? 404 : 500 }
    );
  }
}
