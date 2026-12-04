export interface Issue {
  path: string;        // field path, e.g. "when.1.if"
  line?: number;       // 1-based
  column?: number;     // 1-based
  code: string;        // stable machine code, e.g. "E_SCHEMA"
  message: string;     // plain-language
  severity: "error" | "warning";
}

export type Result<T> =
  | { ok: true; value: T; warnings: Issue[] }
  | { ok: false; errors: Issue[]; warnings: Issue[] };

export const ok = <T>(value: T, warnings: Issue[] = []): Result<T> => ({ ok: true, value, warnings });
export const err = (errors: Issue[], warnings: Issue[] = []): Result<never> => ({ ok: false, errors, warnings });

export function issue(
  code: string,
  message: string,
  path = "",
  severity: Issue["severity"] = "error",
  loc?: { line?: number | undefined; column?: number | undefined },
): Issue {
  const out: Issue = { code, message, path, severity };
  // exactOptionalPropertyTypes: omit line/column instead of writing undefined.
  if (loc?.line !== undefined) out.line = loc.line;
  if (loc?.column !== undefined) out.column = loc.column;
  return out;
}

export const warning = (code: string, message: string, path = ""): Issue => issue(code, message, path, "warning");
