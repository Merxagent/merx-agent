import type { PaletteSkill } from "@/components/studio-builder";
import { skillByKey } from "@/lib/data";
import { STUDIO_SKILLS } from "@/lib/studio-server";

/** The skills Studio can use, in catalog order, with what the builder needs to show and connect them. */
export function studioPalette(): PaletteSkill[] {
  return Object.keys(STUDIO_SKILLS).map((key) => {
    const s = skillByKey[key];
    return { key, agentId: s.agentId, agentName: s.agentName, name: s.name, summary: s.summary, price: s.price.amount, input: s.input, output: s.output };
  });
}
