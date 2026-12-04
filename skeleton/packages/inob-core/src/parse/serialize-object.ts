import { stringify } from "yaml";
import type { ObjectConfig } from "../schema/object-schema.js";

/** Deterministic serialize: sorted keys, no anchors, 2-space indent (Requirement 12.5). */
export function serializeObjectConfig(cfg: ObjectConfig): string {
  return stringify(cfg, {
    indent: 2,
    lineWidth: 0,
    sortMapEntries: true,
    aliasDuplicateObjects: false,
    defaultStringType: "PLAIN",
    defaultKeyType: "PLAIN",
  });
}
