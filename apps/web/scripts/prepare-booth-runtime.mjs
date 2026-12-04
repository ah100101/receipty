// MediaPipe loads its matching WASM runtime by URL when the user chooses Silly.
import { cp, rm } from "node:fs/promises";

const runtime = new URL(
  "./",
  import.meta.resolve("@mediapipe/tasks-vision/vision_wasm_internal.js"),
);
const target = new URL("../public/booth/runtime/", import.meta.url);
await rm(target, { recursive: true, force: true });
await cp(runtime, target, { recursive: true });
