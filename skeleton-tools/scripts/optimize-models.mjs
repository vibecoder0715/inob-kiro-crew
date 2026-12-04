// Shrinks the Blender exports for the browser, in place:
//   - textures -> WebP: color / normal / emissive atlases at most 2048 px, roughness / metal 1024 px
//   - geometry and animation -> EXT_meshopt_compression (quantized, reordered, filtered)
//   - dedup, prune, and resample redundant animation keys
// .vrm files keep their VRMC_vrm extension: it is copied over and its node indices are remapped
// by node name (gltf-transform does not know VRM and would drop it).
//
//   node tools/optimize-models.mjs <model.glb|model.vrm> [...more]
//   node tools/optimize-models.mjs --all        (every model in dr-bonez/ and slash-it-out/)
// three.js loads the result through GLTFLoader.setMeshoptDecoder (see @inob/adapters/render).
import { readFileSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAX_MAIN = 2048;
const MAX_DATA = 1024;

// ---- GLB container helpers ----
function readGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a GLB");
  let off = 12, json = null, bin = null;
  while (off < bytes.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const chunk = bytes.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  return { json, bin };
}
function writeGlb(json, bin) {
  const pad = (n) => (4 - (n % 4)) % 4;
  let jb = new TextEncoder().encode(JSON.stringify(json));
  const jp = pad(jb.length);
  const jsonChunk = new Uint8Array(jb.length + jp).fill(0x20);
  jsonChunk.set(jb);
  const binLen = bin ? bin.length + pad(bin.length) : 0;
  const total = 12 + 8 + jsonChunk.length + (bin ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonChunk.length, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonChunk, 20);
  if (bin) {
    const o = 20 + jsonChunk.length;
    dv.setUint32(o, binLen, true); dv.setUint32(o + 4, 0x004e4942, true);
    out.set(bin, o + 8);
  }
  return out;
}

/** Copy VRMC_vrm from the source JSON into the optimized JSON, remapping node indices by name. */
function carryVrm(src, out) {
  const vrm = src.extensions?.VRMC_vrm;
  if (!vrm) return;
  // nodes can share a name (a bone and a part mesh): match name + "has a mesh"
  const key = (n) => `${n.name ?? ""}|${n.mesh !== undefined ? "m" : "j"}`;
  const index = new Map();
  out.nodes.forEach((n, i) => { if (!index.has(key(n))) index.set(key(n), i); });
  const remap = (i) => {
    const k = key(src.nodes[i]);
    const j = index.get(k);
    if (j === undefined) throw new Error(`VRM node "${src.nodes[i].name}" was lost in optimization`);
    return j;
  };
  const copy = structuredClone(vrm);
  for (const b of Object.values(copy.humanoid?.humanBones ?? {})) b.node = remap(b.node);
  for (const group of [copy.expressions?.preset, copy.expressions?.custom]) {
    for (const e of Object.values(group ?? {})) for (const m of e.morphTargetBinds ?? []) m.node = remap(m.node);
  }
  for (const fp of copy.firstPerson?.meshAnnotations ?? []) fp.node = remap(fp.node);
  out.extensions = { ...(out.extensions ?? {}), VRMC_vrm: copy };
  out.extensionsUsed = [...new Set([...(out.extensionsUsed ?? []), "VRMC_vrm"])];
}

const MB = (n) => `${(n / 1048576).toFixed(1)} MB`;

async function optimize(path) {
  const before = statSync(path).size;
  const srcBytes = new Uint8Array(readFileSync(path));
  const src = readGlb(srcBytes).json;
  if (src.extensionsUsed?.includes("EXT_meshopt_compression")) { console.log(`${path}: already optimized (${MB(before)})`); return; }
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
  const doc = await io.readBinary(srcBytes);
  await doc.transform(
    dedup(),
    prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true }),
    resample({ tolerance: 1e-4 }),
  );
  // textures -> WebP (data maps such as roughness / metal at 1024, color / normal / emissive at 2048)
  doc.createExtension(EXTTextureWebP).setRequired(true);
  for (const tex of doc.getRoot().listTextures()) {
    const img = tex.getImage();
    if (!img || tex.getMimeType() === "image/webp") continue;
    const data = /_(rough|metal)/i.test(tex.getName() || tex.getURI());
    const max = data ? MAX_DATA : MAX_MAIN;
    const webp = await sharp(img).resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
      .webp({ quality: data ? 80 : 86, effort: 5 }).toBuffer();
    tex.setImage(new Uint8Array(webp)).setMimeType("image/webp");
    if (tex.getURI()) tex.setURI(tex.getURI().replace(/\.(png|jpe?g)$/i, ".webp"));
  }
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  let bytes = await io.writeBinary(doc);
  if (src.extensions?.VRMC_vrm) {
    const { json, bin } = readGlb(bytes);
    carryVrm(src, json);
    bytes = writeGlb(json, bin);
  }
  writeFileSync(path, bytes);
  console.log(`${relative(ROOT, path)}: ${MB(before)} -> ${MB(bytes.length)}`);
}

let files = process.argv.slice(2);
if (files.includes("--all")) {
  files = [];
  for (const app of ["dr-bonez", "slash-it-out"]) {
    const dir = join(ROOT, app, "objects");
    for (const id of readdirSync(dir)) for (const f of ["model.glb", "model.vrm"]) {
      try { statSync(join(dir, id, f)); files.push(join(dir, id, f)); } catch { /* none */ }
    }
  }
}
for (const f of files) await optimize(resolve(f));
