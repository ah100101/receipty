"use client";
import { Camera } from "lucide-react";
import { useState, type ReactNode } from "react";
import { readImage } from "./image-file";

export function PhotoPicker({
  label,
  children,
  onPhoto,
  onReadingChange,
}: {
  label: string;
  children: ReactNode;
  onPhoto: (image: string) => void;
  onReadingChange: (reading: boolean) => void;
}) {
  const [error, setError] = useState("");
  return (
    <div>
      <label className="photo-picker">
        <input
          type="file"
          name="photo"
          accept="image/*"
          className="sr-only"
          aria-label={label}
          onChange={async (event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            input.value = "";
            if (!file) return;
            input.disabled = true;
            onReadingChange(true);
            setError("");
            try {
              onPhoto(await readImage(file));
            } catch (reason) {
              setError(String(reason));
            } finally {
              input.disabled = false;
              onReadingChange(false);
            }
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
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
