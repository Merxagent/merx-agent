import { corsJson } from "@/lib/http";
import { stopWatch } from "@/lib/margin-watch";

// DELETE /api/margin/watch with { watchId, secret } stops a Margin watch at once. The secret is the one given when
// the watch was bought; no other credential is needed or accepted.
export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as { watchId?: unknown; secret?: unknown } | null;
  if (typeof body?.watchId !== "string" || typeof body.secret !== "string") return corsJson(400, { error: "invalid_request", detail: "Send JSON with watchId and secret." });
  try {
    if (!(await stopWatch(body.watchId, body.secret))) return corsJson(404, { error: "not_found", detail: "No watch with this id and secret." });
  } catch {
    return corsJson(503, { error: "unavailable", detail: "Try again in a moment." });
  }
  return corsJson(200, { stopped: true, watchId: body.watchId });
}
