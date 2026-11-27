// MediaPipe loads its matching WASM runtime by URL when the user chooses Silly.
import { cp } from "node:fs/promises";

const runtime = new URL(
  "./",
  import.meta.resolve("@mediapipe/tasks-vision/vision_wasm_internal.js"),
);
await cp(runtime, new URL("../public/booth/runtime/", import.meta.url), { recursive: true });
