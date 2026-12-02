"use client";
import type { ReactNode } from "react";
import { Camera } from "lucide-react";

/**
 * The design's photo picker: the preview under a camera badge, beside its label. A chosen file goes
 * to `onFile`, and the form stores it and saves it.
 */
export function PhotoPicker({
  label,
  disabled,
  onFile,
  children,
}: {
  label: string;
  disabled: boolean;
  onFile: (photo: File) => void;
  children: ReactNode;
}) {
  return (
    <label className="photo-picker">
      <input
        type="file"
        name="photo"
        accept="image/*"
        className="sr-only"
        aria-label={label}
        disabled={disabled}
        onChange={(event) => {
          const photo = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (photo) onFile(photo);
        }}
      />
      <span className="photo-preview">
        {children}
        <span className="photo-camera">
          <Camera aria-hidden="true" />
        </span>
      </span>
      <span>{label}</span>
    </label>
  );
}
