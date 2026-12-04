# Models: Blender GLB, VRM, and sprites

The server scans each model when it starts and whenever the folder changes, and stores the result
in `manifest.json` next to `object.yaml`. That manifest is what the AI may use and what `obj.play()`
accepts. Run `npm run validate:assets` any time to see what was found.

## GLB from Blender

| In Blender | Becomes | Used for |
|---|---|---|
| Actions (NLA strips) | actions | `obj.play("Wave")`, `[action:Wave]` |
| Named mesh objects | parts | clicks, `obj.highlight()`, `obj.detach()` |
| Shape keys | expressions | `obj.setFace("happy")`, `[face:happy]` |
| Shape keys `aa`, `ih`, `ou` | mouth | lip sync |

Export with File > Export > glTF 2.0, format **glTF Binary (.glb)**, with animations (all
actions) and shape keys included, and scale applied. Headless:

```python
# blender --background scene.blend --python export.py -- objects/my-char/model.glb
import bpy, sys
out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=True,
    export_morph=True, export_apply=True, export_yup=True)
```

A model with no clips still moves: it gets `hop`, `spin`, `shake`, `lunge`, `squash`, and
`idle-bob`. Name a clip `Idle` (or set `idle_action`) for the resting loop.

## VRM

VRM 0.x and 1.0 both work (VRoid Studio, the VRM Add-on for Blender, UniVRM). Expressions, humanoid
bones, and mouth shapes come from the VRM itself. Blinking is automatic, and the eyes follow the
camera.

- Put `.vrma` clips in `animations/`. Each file is one action named after the file
  (`animations/Wave.vrma` -> `obj.play("Wave")`).
- Without any clip, the arms rest at the sides instead of a T-pose.
- Skinned parts cannot be detached.

The VRM renderer was tested with the VRM 1.0 sample model "Seed-san" (VirtualCast, VRM Public
License 1.0) and pixiv's `test.vrma` clip.

## 2D sprites

Aseprite JSON (frame tags become actions) and TexturePacker JSON (`walk_01.png`, `walk_02.png`
become `walk`) are supported. Point `model:` at the `.json`; the image named in `meta.image` must be
in the same folder. A `mouth_open` (or `talk`) tag drives lip sync, and a tag named like an
expression (`happy`) becomes that face. 2D objects draw over 3D ones and get clicks first.

Drawings made in the browser can become sprite objects at runtime with `scanSpriteSheet()` from
`@inob/scan/browser`.

## Sizes

Files over 25 MB get a warning (slow to load), files over 95 MB an error.
