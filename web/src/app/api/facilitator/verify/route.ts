import { getRuntime } from "@/lib/live/runtime";
import { json, preflight, readFacilitatorRequest } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const OPTIONS = preflight;

export async function POST(request: Request) {
  const parsed = await readFacilitatorRequest(request);
  if (!parsed) return json(400, { isValid: false, invalidReason: "invalid_payment_requirements" });
  return json(200, await getRuntime().facilitator.verify(parsed.payload, parsed.requirements));
}
