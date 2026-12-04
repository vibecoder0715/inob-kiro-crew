import { z } from "zod";
import { ObjectSchema } from "./object-schema.js";

/** JSON Schema for object.yaml, for editor completion (Requirement 12.7). */
export function objectJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(ObjectSchema) as Record<string, unknown>;
}
