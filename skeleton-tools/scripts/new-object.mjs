#!/usr/bin/env node
// Create skeleton/objects/<id>/object.yaml from the blueprint skeleton/objects/sample/sample.yaml.
//   npm run new:object -- <id> ["Display Name"]
// Then put your model (model.glb / model.vrm / sprite.json + sprite.png) in that folder.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
const [id, name] = process.argv.slice(2);
if (!id) {
  console.error('usage: npm run new:object -- <id> ["Display Name"]');
  process.exit(2);
}
if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || id === "sample") {
  console.error(`id "${id}" must match ^[a-z0-9][a-z0-9-]{0,63}$ (lowercase letters, digits, dashes) and not be "sample"`);
  process.exit(2);
}
const dest = path.resolve("skeleton/objects", id);
if (existsSync(dest)) {
  console.error(`${dest} already exists; pick another id`);
  process.exit(2);
}
const display = name ?? id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
const yaml = readFileSync(path.resolve("skeleton/objects/sample/sample.yaml"), "utf8")
  .replace(/^name: .*$/m, `name: ${JSON.stringify(display)}`)
  .replace(/^id: .*$/m, `id: ${id}`);
mkdirSync(dest, { recursive: true });
writeFileSync(path.join(dest, "object.yaml"), yaml);
console.log(`created skeleton/objects/${id}/object.yaml\nnext: add your model to skeleton/objects/${id}/ and set "model:" to its file name`);
