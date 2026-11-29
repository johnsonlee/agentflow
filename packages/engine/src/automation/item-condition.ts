import { BLOCKS } from "../catalog/blocks";
import { ITEMS, baseStackId, isKnownId } from "../catalog/items";

/** App catalogue identities only: zero is the explicit empty-slot policy, not a native ID mapping. */
export function isAgentItemDetailId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 &&
    (value === 0 || isKnownId(value) && baseStackId(value) === value);
}

/** Named UI choices share the validator's canonical domain; cargo metadata never enters this list. */
export const CODE_ITEM_CHOICES = Object.freeze([...BLOCKS.map(def => ({ ...def, kind: "block" as const })), ...ITEMS.map(def => ({ ...def, kind: "item" as const }))]
  .filter(({ id }) => id !== 0 && isAgentItemDetailId(id))
  .map(({ id, name, displayName, kind }) => Object.freeze({ id, name, displayName, kind })));
