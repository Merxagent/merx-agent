import { ROBINHOOD } from "@merxagent/sdk/seller";
import { getRuntime } from "@/lib/live/runtime";
import { json, preflight } from "../shared";

export const dynamic = "force-dynamic";

export const OPTIONS = preflight;

export function GET() {
  const { facilitator } = getRuntime();
  return json(
    200,
    facilitator.supported([ROBINHOOD.caip2], {
      [ROBINHOOD.caip2]: { address: ROBINHOOD.usdg.address, name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version },
    }),
  );
}
