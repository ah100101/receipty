import type { FaceLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";

export const props = [
  { id: "sunglasses", name: "Movie star" },
  { id: "party", name: "Party people" },
  { id: "tophat", name: "Very important" },
  { id: "crown", name: "Royal company" },
  { id: "aviators", name: "Cleared for takeoff" },
  { id: "hearts", name: "Love at first sight" },
  { id: "stars", name: "Seeing stars" },
  { id: "fedora", name: "On the case" },
  { id: "cowboy", name: "Howdy, partner" },
  { id: "pirate", name: "Aye, captain" },
  { id: "bunny", name: "Some bunny" },
  { id: "cat", name: "Cat person" },
] as const;
export type HeadProp = (typeof props)[number]["id"];

export async function createHeadTracker(): Promise<FaceLandmarker> {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  return FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks("/booth/runtime"), {
    baseOptions: { modelAssetPath: "/booth/face_landmarker.task" },
    runningMode: "VIDEO",
    // Bound work per frame on phones.
    numFaces: 12,
    minFaceDetectionConfidence: 0.45,
    minFacePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
}

// Dimensioned props follow eye roll, face width, and yaw from the actual 3D mesh.
// Both the preview and the frozen photograph use this same renderer.
export function drawHeadProps(
  context: CanvasRenderingContext2D,
  faces: NormalizedLandmark[][],
  prop: HeadProp,
) {
  const width = context.canvas.width,
    height = context.canvas.height;
  for (const landmarks of faces) {
    const left = landmarks[33],
      right = landmarks[263],
      forehead = landmarks[10];
    if (!left || !right || !forehead) continue;
    const eyeDistance = Math.hypot((right.x - left.x) * width, (right.y - left.y) * height);
    if (eyeDistance < 8) continue;
    const yaw = Math.max(
      -0.65,
      Math.min(0.65, (right.z - left.z) / Math.max(0.01, Math.abs(right.x - left.x))),
    );
    context.save();
    context.translate(((left.x + right.x) * width) / 2, ((left.y + right.y) * height) / 2);
    const roll = Math.atan2((right.y - left.y) * height, (right.x - left.x) * width);
    context.rotate(roll);
    context.scale(eyeDistance, eyeDistance);
    context.lineJoin = "round";
    context.lineCap = "round";
    context.lineWidth = 0.035;
    context.strokeStyle = "#242229";
    if (prop === "sunglasses") {
      context.fillStyle = "#201e29";
      for (const side of [-1, 1]) {
        const lensWidth = 0.55 * (1 - side * yaw * 0.3);
        context.beginPath();
        context.roundRect(side * 0.29 - lensWidth / 2, -0.17, lensWidth, 0.39, 0.1);
        context.fill();
        context.stroke();
        const shine = context.createLinearGradient(-0.7, -0.2, 0.6, 0.3);
        shine.addColorStop(0, "#b8d8e2");
        shine.addColorStop(0.45, "#50566e");
        shine.addColorStop(1, "#171824");
        context.fillStyle = shine;
        context.beginPath();
        context.roundRect(
          side * 0.29 - lensWidth / 2 + 0.045,
          -0.125,
          lensWidth - 0.09,
          0.29,
          0.065,
        );
        context.fill();
        context.fillStyle = "#201e29";
      }
      context.beginPath();
      context.moveTo(-0.09, -0.035);
      context.quadraticCurveTo(0, -0.09, 0.09, -0.035);
      context.stroke();
      context.beginPath();
      context.moveTo(-0.59, -0.1);
      context.lineTo(-0.73, -0.18 + yaw * 0.15);
      context.moveTo(0.59, -0.1);
      context.lineTo(0.73, -0.18 - yaw * 0.15);
      context.stroke();
    } else if (prop === "aviators" || prop === "hearts" || prop === "stars") {
      const lens = context.createLinearGradient(-0.6, -0.2, 0.6, 0.3);
      lens.addColorStop(0, "#b8d9d9");
      lens.addColorStop(0.4, "#646a79");
      lens.addColorStop(1, "#25242e");
      context.fillStyle = lens;
      context.strokeStyle = prop === "aviators" ? "#b99043" : "#372832";
      context.lineWidth = prop === "aviators" ? 0.035 : 0.065;
      for (const side of [-1, 1]) {
        context.save();
        context.translate(side * 0.34, 0);
        context.scale(1 - side * yaw * 0.3, 1);
        context.beginPath();
        if (prop === "aviators") {
          context.moveTo(-0.26, -0.15);
          context.quadraticCurveTo(0, -0.23, 0.26, -0.13);
          context.bezierCurveTo(0.3, 0.08, 0.12, 0.3, -0.03, 0.26);
          context.bezierCurveTo(-0.25, 0.22, -0.29, 0.02, -0.26, -0.15);
        } else if (prop === "hearts") {
          context.moveTo(0, 0.3);
          context.bezierCurveTo(-0.58, -0.02, -0.25, -0.43, 0, -0.16);
          context.bezierCurveTo(0.25, -0.43, 0.58, -0.02, 0, 0.3);
        } else {
          for (let point = 0; point < 10; point++) {
            const angle = -Math.PI / 2 + (point * Math.PI) / 5,
              radius = point % 2 ? 0.15 : 0.33;
            if (point === 0) context.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
            else context.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
          }
          context.closePath();
        }
        context.fill();
        context.stroke();
        context.strokeStyle = "#e8edf0";
        context.lineWidth = 0.025;
        context.beginPath();
        context.moveTo(-0.12, -0.08);
        context.lineTo(0.01, -0.15);
        context.stroke();
        context.restore();
      }
      context.beginPath();
      context.moveTo(-0.09, -0.06);
      context.quadraticCurveTo(0, -0.12, 0.09, -0.06);
      context.moveTo(-0.63, -0.1);
      context.lineTo(-0.76, -0.18);
      context.moveTo(0.63, -0.1);
      context.lineTo(0.76, -0.18);
      context.stroke();
      if (prop === "aviators") {
        context.beginPath();
        context.moveTo(-0.19, -0.2);
        context.lineTo(0.19, -0.2);
        context.stroke();
      }
    } else {
      const foreheadDeltaX = (forehead.x - (left.x + right.x) / 2) * width;
      const foreheadDeltaY = (forehead.y - (left.y + right.y) / 2) * height;
      const foreheadLocalX =
        (foreheadDeltaX * Math.cos(roll) + foreheadDeltaY * Math.sin(roll)) / eyeDistance;
      const foreheadLocalY =
        (-foreheadDeltaX * Math.sin(roll) + foreheadDeltaY * Math.cos(roll)) / eyeDistance;
      context.translate(foreheadLocalX, foreheadLocalY - 0.09);
      const gradient = context.createLinearGradient(-0.6, 0, 0.6, -0.4);
      if (prop === "bunny" || prop === "cat") {
        context.fillStyle = prop === "bunny" ? "#eee9da" : "#39323d";
        context.beginPath();
        context.ellipse(0, 0.03, 0.59, 0.11, 0, Math.PI, Math.PI * 2);
        context.fill();
        context.stroke();
        for (const side of [-1, 1]) {
          context.save();
          context.translate(side * 0.43, -0.05);
          context.rotate(side * 0.2 + yaw * 0.1);
          context.fillStyle = prop === "bunny" ? "#eee9da" : "#39323d";
          context.beginPath();
          if (prop === "bunny") context.ellipse(0, -0.6, 0.18, 0.65, 0, 0, Math.PI * 2);
          else {
            context.moveTo(-0.24, 0);
            context.lineTo(-side * 0.09, -0.63);
            context.quadraticCurveTo(0.24, -0.42, 0.25, 0);
            context.closePath();
          }
          context.fill();
          context.stroke();
          context.fillStyle = "#c98d91";
          context.beginPath();
          if (prop === "bunny") context.ellipse(0, -0.59, 0.075, 0.44, 0, 0, Math.PI * 2);
          else {
            context.moveTo(-0.12, -0.09);
            context.lineTo(-side * 0.06, -0.44);
            context.lineTo(0.14, -0.09);
            context.closePath();
          }
          context.fill();
          context.restore();
        }
      } else if (prop === "fedora" || prop === "cowboy" || prop === "pirate") {
        gradient.addColorStop(0, prop === "pirate" ? "#24232c" : "#79513a");
        gradient.addColorStop(0.45, prop === "pirate" ? "#595260" : "#d2ac72");
        gradient.addColorStop(1, prop === "pirate" ? "#24232c" : "#8c603e");
        context.fillStyle = gradient;
        if (prop === "pirate") {
          context.beginPath();
          context.moveTo(-0.98, -0.05);
          context.quadraticCurveTo(-0.71, -0.87, -0.25, -0.46);
          context.quadraticCurveTo(0, -1.0, 0.25, -0.46);
          context.quadraticCurveTo(0.71, -0.87, 0.98, -0.05);
          context.quadraticCurveTo(0, 0.22, -0.98, -0.05);
          context.fill();
          context.stroke();
          context.strokeStyle = "#dfbd73";
          context.lineWidth = 0.045;
          context.beginPath();
          context.moveTo(-0.83, -0.09);
          context.quadraticCurveTo(0, 0.09, 0.83, -0.09);
          context.stroke();
          context.fillStyle = "#fff4d9";
          context.beginPath();
          context.ellipse(0, -0.36, 0.12, 0.14, 0, 0, Math.PI * 2);
          context.fill();
          context.fillRect(-0.07, -0.26, 0.14, 0.08);
          context.fillStyle = "#27232b";
          for (const x of [-0.045, 0.045]) {
            context.beginPath();
            context.arc(x, -0.38, 0.035, 0, Math.PI * 2);
            context.fill();
          }
        } else {
          context.beginPath();
          if (prop === "cowboy") {
            context.moveTo(-1.02, -0.29);
            context.quadraticCurveTo(-0.75, 0.24, 0, 0.08);
            context.quadraticCurveTo(0.75, 0.24, 1.02, -0.29);
            context.quadraticCurveTo(0.72, -0.04, 0.4, -0.14);
            context.lineTo(-0.4, -0.14);
            context.quadraticCurveTo(-0.72, -0.04, -1.02, -0.29);
          } else context.ellipse(0, 0, 0.85, 0.14, -0.04, 0, Math.PI * 2);
          context.fill();
          context.stroke();
          context.beginPath();
          context.moveTo(-0.51, -0.04);
          context.lineTo(-0.4, -0.65);
          context.quadraticCurveTo(-0.2, -0.78, 0, -0.6);
          context.quadraticCurveTo(0.2, -0.78, 0.4, -0.65);
          context.lineTo(0.51, -0.04);
          context.quadraticCurveTo(0, 0.06, -0.51, -0.04);
          context.fill();
          context.stroke();
          context.fillStyle = "#42312b";
          context.fillRect(-0.46, -0.2, 0.92, 0.12);
          if (prop === "cowboy") {
            context.fillStyle = "#f8dfa1";
            context.beginPath();
            for (let index = 0; index < 10; index++) {
              const angle = -Math.PI / 2 + (index * Math.PI) / 5,
                radius = index % 2 ? 0.06 : 0.12;
              const x = Math.cos(angle) * radius,
                y = -0.14 + Math.sin(angle) * radius;
              if (index === 0) context.moveTo(x, y);
              else context.lineTo(x, y);
            }
            context.closePath();
            context.fill();
          }
        }
      } else if (prop === "tophat") {
        gradient.addColorStop(0, "#171924");
        gradient.addColorStop(0.45, "#666574");
        gradient.addColorStop(1, "#222431");
        context.fillStyle = gradient;
        context.beginPath();
        context.ellipse(0, 0, 0.83, 0.18, 0, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.beginPath();
        context.roundRect(-0.51, -0.85, 1.02, 0.85, 0.08);
        context.fill();
        context.stroke();
        context.fillStyle = "#cf7567";
        context.fillRect(-0.5, -0.24, 1, 0.13);
        context.fillStyle = "#555361";
        context.beginPath();
        context.ellipse(0, -0.83, 0.5, 0.1, 0, 0, Math.PI * 2);
        context.fill();
        context.stroke();
      } else if (prop === "party") {
        gradient.addColorStop(0, "#984c69");
        gradient.addColorStop(0.5, "#f4a7a0");
        gradient.addColorStop(1, "#b8627a");
        context.fillStyle = gradient;
        context.beginPath();
        context.moveTo(-0.52, 0);
        context.quadraticCurveTo(0, 0.14, 0.52, 0);
        context.lineTo(yaw * 0.2, -1.2);
        context.closePath();
        context.fill();
        context.stroke();
        context.fillStyle = "#f8df84";
        for (const [x, y] of [
          [-0.2, -0.2],
          [0.19, -0.37],
          [-0.08, -0.65],
          [0.04, -0.91],
        ]) {
          context.beginPath();
          context.arc(x, y, 0.065, 0, Math.PI * 2);
          context.fill();
        }
        context.fillStyle = "#fff0c5";
        context.beginPath();
        context.arc(yaw * 0.2, -1.21, 0.11, 0, Math.PI * 2);
        context.fill();
      } else {
        gradient.addColorStop(0, "#ba812a");
        gradient.addColorStop(0.45, "#ffe69b");
        gradient.addColorStop(1, "#d69d34");
        context.fillStyle = gradient;
        context.beginPath();
        context.moveTo(-0.6, 0);
        context.lineTo(-0.7, -0.66);
        context.lineTo(-0.32, -0.37);
        context.lineTo(0, -0.85);
        context.lineTo(0.32, -0.37);
        context.lineTo(0.7, -0.66);
        context.lineTo(0.6, 0);
        context.quadraticCurveTo(0, 0.17, -0.6, 0);
        context.fill();
        context.stroke();
        context.fillStyle = "#b75668";
        for (const x of [-0.38, 0, 0.38]) {
          context.beginPath();
          context.ellipse(x, -0.15, 0.065, 0.09, 0, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
    context.restore();
  }
}
