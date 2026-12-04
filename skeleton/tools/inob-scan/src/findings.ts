export type Severity = "error" | "warning";
export interface Finding {
  severity: Severity;
  file: string;
  line: number;
  column: number;
  path: string;
  code: string;
  message: string;
}
export const CODES = {
  BAD_MODEL_EXT: "E_MODEL_EXT",
  FILE_MISSING: "E_FILE_MISSING",
  OUTSIDE_FOLDER: "E_PATH_ESCAPE",
  MISSING_ACTION: "E_ACTION_REF",
  BAD_ALIAS: "E_ALIAS_REF",
  MISSING_FACE: "E_FACE_REF",
  MISSING_PART: "E_PART_REF",
  TOO_BIG: "E_FILE_TOO_BIG",
  MANIFEST: "E_MANIFEST",
  SCHEMA: "E_SCHEMA",
  DUPLICATE_ID: "E_DUPLICATE_ID",
  BIG_FILE: "W_FILE_BIG",
  NO_KEY: "W_NO_KEY",
  VOICE_REF: "W_VOICE_REF",
  VOICE_KEY: "W_VOICE_KEY",
} as const;
/** `<severity> <file>:<line>:<column> <field path> <message>`. */
export function formatLine(f: Finding): string {
  return `${f.severity} ${f.file}:${f.line}:${f.column} ${f.path || "-"} ${f.message}`;
}
export function sortFindings(f: Finding[]): Finding[] {
  return [...f].sort((a, b) =>
    a.file.localeCompare(b.file) || a.line - b.line || a.path.localeCompare(b.path) || a.code.localeCompare(b.code));
}
