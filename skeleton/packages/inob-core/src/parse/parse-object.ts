import { parseDocument, isAlias, isMap, isSeq, isPair, isScalar, isNode, type Document, type Node } from "yaml";
import { ObjectSchema, type ObjectConfig } from "../schema/object-schema.js";
import { ok, err, issue, type Result, type Issue } from "../util/result.js";
import { REMOVED_KEYS } from "../schema/reserved.js";

export const MAX_OBJECT_YAML_BYTES = 256 * 1024;

/** UTF-8 byte length without Buffer (core runs in the browser too). */
export function utf8ByteLength(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * Parse object.yaml text into a validated ObjectConfig.
 * Never throws: every problem comes back as an Issue with path, line, and column where known.
 */
export function parseObjectYaml(text: string): Result<ObjectConfig> {
  try {
    return parseInner(text);
  } catch (e) {
    return err([issue("E_YAML", `could not parse object.yaml: ${String(e)}`)]);
  }
}

function parseInner(text: string): Result<ObjectConfig> {
  if (utf8ByteLength(text) > MAX_OBJECT_YAML_BYTES) {
    return err([issue("E_SIZE", "object.yaml exceeds 256 KB")]);
  }

  const doc = parseDocument(text, { schema: "core", customTags: [], uniqueKeys: true, prettyErrors: false });

  const bad: Issue[] = [];
  for (const e of doc.errors) {
    const lp = e.linePos?.[0];
    bad.push(issue("E_YAML", e.message.split("\n")[0] ?? e.message, "", "error", lp ? { line: lp.line, column: lp.col } : undefined));
  }
  if (bad.length) return err(bad);

  // Requirement 12.3, 61.5: reject anchors, aliases, and non-core tags on every node, including keys.
  const locIssue = (code: string, msg: string, node: Node): Issue =>
    issue(code, msg, "", "error", node.range ? lineCol(text, node.range[0]) : undefined);

  const walk = (node: unknown): void => {
    if (!node) return;
    if (isPair(node)) { walk(node.key); walk(node.value); return; }
    if (!isNode(node)) return;
    if (isAlias(node)) { bad.push(locIssue("E_UNSUPPORTED", "YAML aliases are not supported", node)); return; }
    if ((node as { anchor?: string }).anchor) bad.push(locIssue("E_UNSUPPORTED", "YAML anchors are not supported", node));
    if (node.tag && !node.tag.startsWith("tag:yaml.org,2002:")) {
      bad.push(locIssue("E_UNSUPPORTED", `custom tag ${node.tag} is not supported`, node));
    }
    if (isMap(node) || isSeq(node)) for (const item of node.items) walk(item);
  };
  walk(doc.contents);
  if (bad.length) return err(bad);

  if (doc.contents === null || !isMap(doc.contents)) {
    return err([issue("E_SCHEMA", "object.yaml must be a mapping of fields (name, model, persona, ...)")]);
  }

  const js: unknown = doc.toJS({ mapAsMap: false });
  // Old rules-engine keys get a migration hint instead of a bare "unrecognized key".
  const removed = Object.keys(js as Record<string, unknown>).filter((k) => Object.prototype.hasOwnProperty.call(REMOVED_KEYS, k));
  if (removed.length) {
    return err(removed.map((k) => issue("E_REMOVED_KEY", `\`${k}\` is no longer part of object.yaml: ${REMOVED_KEYS[k]}`, k, "error", keyLoc(doc, k, text))));
  }
  const parsed = ObjectSchema.safeParse(js);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((zi) => {
      const segs = zi.path.map((seg) => (typeof seg === "symbol" ? String(seg) : seg));
      const path = segs.join(".");
      return issue("E_SCHEMA", zi.message, path, "error", locatePath(doc, segs, text));
    });
    return err(errors);
  }
  return ok(parsed.data);
}

/**
 * Line/column of a field path ("on.slash.0.play.action" or ["on","slash",0]) in object.yaml text.
 * Falls back to the deepest existing parent. Used by the Asset_Validator to place findings.
 */
export function locateYamlPath(text: string, path: string | (string | number)[]): { line: number; column: number } | undefined {
  try {
    const doc = parseDocument(text, { schema: "core", customTags: [] });
    const segs = typeof path === "string" ? (path ? path.split(".") : []) : path;
    return locatePath(doc, segs, text);
  } catch {
    return undefined;
  }
}

/** Map a schema path back to a line/column using the YAML document nodes. */
function locatePath(doc: Document, path: (string | number)[], text: string): { line: number; column: number } | undefined {
  let node: unknown = doc.contents;
  let lastFound: unknown = node;
  for (const seg of path) {
    let next: unknown;
    if (isMap(node)) {
      const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === String(seg));
      next = pair ? (pair.value ?? pair.key) : undefined;
    } else if (isSeq(node)) {
      next = node.items[Number(seg)];
    }
    if (next === undefined) break;
    node = next;
    lastFound = next;
  }
  const range = isNode(lastFound) ? lastFound.range : undefined;
  return range ? lineCol(text, range[0]) : undefined;
}

export function lineCol(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") { line++; column = 1; } else column++;
  }
  return { line, column };
}

/** Line/column of a top-level key itself (not its value). */
function keyLoc(doc: Document, key: string, text: string): { line: number; column: number } | undefined {
  if (!isMap(doc.contents)) return undefined;
  const pair = doc.contents.items.find((p) => isScalar(p.key) && String(p.key.value) === key);
  const range = pair && isNode(pair.key) ? pair.key.range : undefined;
  return range ? lineCol(text, range[0]) : undefined;
}