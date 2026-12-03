"use client";
import type { ReactNode } from "react";
import { Camera, LoaderCircle } from "lucide-react";

/**
 * The design's photo picker: the preview under a camera badge, beside its label. A chosen file goes
 * to `onFile`, and the form stores it and saves it. While `pending`, a spinner replaces the camera.
 */
export function PhotoPicker({
  label,
  pending,
  disabled,
  onFile,
  children,
}: {
  label: string;
  pending: boolean;
  disabled: boolean;
  onFile: (photo: File) => void;
  children: ReactNode;
}) {
  return (
    <label className="photo-picker" aria-busy={pending || undefined}>
      <input
        type="file"
        name="photo"
        accept="image/*"
        className="sr-only"
        aria-label={label}
        disabled={pending || disabled}
        onChange={(event) => {
          const photo = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (photo) onFile(photo);
        }}
      />
      <span className="photo-preview">
        {children}
        <span className="photo-camera">
          {pending ? <LoaderCircle className="pending-spinner" aria-hidden="true" /> : <Camera aria-hidden="true" />}
        </span>
      </span>
      <span>{label}</span>
    </label>
  );
}
