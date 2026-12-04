# Camera: hand motions as prompt context

The camera turns hand movements into plain-English lines that any text-only model understands:

```
[User motion: swiped fast left-to-right across Hu Tao; waved hand]
```

```ts
import { createCameraPipeline, createMediaPipeHands } from "@inob/tools/vision";

const camera = createCameraPipeline({
  stageEl,
  showPreview: true,                      // mirrored, faint camera image behind the stage
  vision: async () => createMediaPipeHands(() => import("@mediapipe/tasks-vision"), {
    wasmBase: "/mediapipe/wasm",          // served from your app's Vite plugin or CDN
    modelUrl: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  }),
  gate: () => !rt.isPaused(),
  onMotion: (m) => rt.reportMotion(m),    // hit-tests the objects, emits "motion", queues it for the next askAI
});
cameraButton.onclick = async () => {
  const r = await camera.startCamera();   // never throws
  if (!r.ok) showBanner(r.message);       // denied, no camera, busy, insecure page, tracker failed
};
```

- **Lazy.** `@mediapipe/tasks-vision` and the hand model load on the first `startCamera()`. With
  `features.camera: false` or no click, nothing is downloaded.
- **Smooth.** Detection runs at 15–20 FPS and drops to 15 when detection is slow, so rendering
  keeps its frame rate. Pass `fps` for a fixed rate.
- **Private.** Frames are processed in the browser and never sent anywhere.
- **Fallback.** Mouse/touch drags and arrow keys produce the same swipe motions without a camera.

## Gestures

| gesture | how it is detected |
|---|---|
| `swipe` | index fingertip moves fast; direction (`left`/`right`/`up`/`down`) and `slow`/`fast` |
| `wave` | open hand, wrist swings left and right 3 times within 1.5 s |
| `open_palm`, `point`, `pinch`, `fist`, `peace` | pose held still for 350 ms, reported once per hold |

The classifier (`classifyPose`, `MotionTracker`) is pure code over the 21 landmarks, so you can
test it with recorded landmark arrays.

## Batching and timing

```ts
const rt = createRuntime({
  stage,
  motion: {
    windowMs: 6000,        // keep motions this recent
    cooldownMs: 1500,      // the same gesture on the same object is ignored this long
    maxItems: 4,           // newest N per summary
    mode: "next_input",    // attach to the next askAI (default), or "immediate"
    batchMs: 800,          // "immediate": quiet time that closes a batch
  },
});
```

- **`next_input`:** motions wait, and the next `askAI()` to the object they hit (or any object, if
  they hit none) includes them. Pass `motionContext: false` to skip them, or your own string.
- **`immediate`:** react without speech. `rt.motions.onFlush((s) => rt.object(s.targetId ?? "hu-tao")?.askAI("", { motionContext: s.summary }))`.
- Your own wording: `motion: { describe: (m) => ... }`.

React in code without the AI too:

```ts
rt.on("motion", ({ objectId, gesture, motion }) => {
  if (gesture === "swipe" && motion.speedLabel === "fast" && objectId) rt.object(objectId)!.play("Hit");
});
```
