import { getRuntime } from "@/lib/live/runtime";
import { json, preflight, readFacilitatorRequest } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const OPTIONS = preflight;

/** Settles only payments made to Merx Agent's own payee, so the settlement route cannot be used for others. */
export async function POST(request: Request) {
  const parsed = await readFacilitatorRequest(request);
  if (!parsed) return json(400, { success: false, errorReason: "invalid_payment_requirements", transaction: "", network: "" });
  const { facilitator, status } = getRuntime();
  if (!status.enabled || !status.payTo || parsed.requirements.payTo.toLowerCase() !== status.payTo.toLowerCase()) {
    return json(403, { success: false, errorReason: "payee_not_served", transaction: "", network: parsed.requirements.network });
  }
  return json(200, await facilitator.settle(parsed.payload, parsed.requirements));
}
