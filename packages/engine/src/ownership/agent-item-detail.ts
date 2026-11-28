import type { AgentState } from "../automation/agent";
import { readOwnedAgentSlotNumber } from "./agent-slot-query";

/** Read-only app identity: empty = 0; unavailable/busy/stale = undefined, never a repaired empty.
 * Metadata does not change identity, but the whole original cargo must remain valid and unchanged. */
export function readOwnedAgentItemDetail(agent: AgentState, slot: number, lifecycleValid: () => boolean = () => true): number | undefined {
  return readOwnedAgentSlotNumber(agent, slot, "detail", lifecycleValid);
}
