import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { props, type HeadProp } from "./head-props";

export function shuffledProps(): HeadProp[] {
  const order: HeadProp[] = props.map((prop) => prop.id);
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

type FacePosition = { x: number; y: number; size: number };
type FaceSlot = FacePosition & { slot: number; lastSeen: number };
export type AssignedFace = {
  slot: number;
  headProp: HeadProp;
  landmarks: NormalizedLandmark[];
};

// Anonymous, short-lived geometry only. Never recognizes a person or stores a face.
export class FacePropAssignments {
  readonly order: HeadProp[];
  private slots: FaceSlot[] = [];
  constructor(order: HeadProp[]) {
    this.order = order;
  }

  update(faces: NormalizedLandmark[][], now: number, cycleProp: HeadProp): AssignedFace[] {
    this.slots = this.slots.filter((slot) => now - slot.lastSeen < 2000);
    const positions = faces.map((landmarks) => {
      const left = landmarks[33],
        right = landmarks[263];
      if (!left || !right) throw new Error("Face landmarks are incomplete.");
      return {
        x: (left.x + right.x) / 2,
        y: (left.y + right.y) / 2,
        size: Math.hypot(right.x - left.x, right.y - left.y),
      };
    });
    const matches = new Map<number, FaceSlot>();
    const usedSlots = new Set<number>();
    // Closest compatible pair wins globally, independently of detector array order.
    const candidates = positions
      .flatMap((position, faceIndex) =>
        this.slots.flatMap((slot) => {
          const distance = Math.hypot(position.x - slot.x, position.y - slot.y);
          const sizeRatio = position.size / Math.max(0.001, slot.size);
          const reach = Math.max(0.08, Math.min(0.25, slot.size * 1.4));
          return distance < reach && sizeRatio > 0.5 && sizeRatio < 2
            ? [{ faceIndex, slot, cost: distance / reach + Math.abs(Math.log(sizeRatio)) * 0.25 }]
            : [];
        }),
      )
      .sort((left, right) => left.cost - right.cost);
    for (const candidate of candidates) {
      if (matches.has(candidate.faceIndex) || usedSlots.has(candidate.slot.slot)) continue;
      matches.set(candidate.faceIndex, candidate.slot);
      usedSlots.add(candidate.slot.slot);
    }
    // Allocate left-to-right only for new heads. Retain absent heads briefly for occlusion.
    const newFaces = positions
      .map((position, faceIndex) => ({ position, faceIndex }))
      .filter(({ faceIndex }) => !matches.has(faceIndex))
      .sort((left, right) => left.position.x - right.position.x);
    for (const { position, faceIndex } of newFaces) {
      let slotNumber = this.order.findIndex(
        (_, index) => !this.slots.some((slot) => slot.slot === index),
      );
      if (slotNumber < 0) {
        const absent = this.slots
          .filter((slot) => !usedSlots.has(slot.slot))
          .sort((a, b) => a.lastSeen - b.lastSeen)[0];
        if (!absent) throw new Error("Too many heads for live props.");
        slotNumber = absent.slot;
        this.slots = this.slots.filter((slot) => slot !== absent);
      }
      const slot = { ...position, slot: slotNumber, lastSeen: now };
      this.slots.push(slot);
      matches.set(faceIndex, slot);
      usedSlots.add(slotNumber);
    }
    const cycleIndex = this.order.indexOf(cycleProp);
    if (cycleIndex < 0) throw new Error("The selected prop is unavailable.");
    return faces.map((landmarks, faceIndex) => {
      const slot = matches.get(faceIndex)!;
      Object.assign(slot, positions[faceIndex], { lastSeen: now });
      return {
        slot: slot.slot,
        headProp: this.order[(slot.slot + cycleIndex) % this.order.length],
        landmarks,
      };
    });
  }
}
