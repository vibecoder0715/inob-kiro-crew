// @inob/scan public API (Node).
export { scanGlb, scanDocument, readGltfDocument } from "./scan-glb.js";
export { scanVrm, scanVrma, vrmInfo, VRM0_TO_VRM1 } from "./scan-vrm.js";
export { scanSpriteJson, UNSUPPORTED_SPRITE, type SpriteScan } from "./sprite-core.js";
export { readGlbJson, animationDurations, type GltfJson } from "./glb-json.js";
export { addProcedural, PROCEDURAL_ACTIONS } from "./procedural.js";
export { buildManifest, serializeManifest, SCANNER_VERSION, type ModelScan, type FolderExtras } from "./manifest-core.js";
export { sha256 } from "./hash.js";
export { sha256Hex } from "./hash-web.js";
export {
  scanFolder, scanObjectsDir, findObjectFolders, listFiles, modelTypeOf, ScanError, RESERVED_OBJECT_DIRS,
  type ScanResult, type ScanFolderOptions, type ScannedObject, type ObjectsDirScan, type ScanObjectsDirOptions,
} from "./scan-folder.js";
export { resolveInside, isSafeRelPath, isInside, toPosix } from "./paths.js";
export { runChecks, escapesFolder, isTextFilePath, type FileEntry } from "./checks.js";
export { validateFolder, validateTree, type ValidateOptions } from "./validate.js";
export { CODES, formatLine, sortFindings, type Finding, type Severity } from "./findings.js";
