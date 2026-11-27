"use client";

import Link from "next/link";
import { PrinterTile } from "./identity";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore, type ComponentProps } from "react";
import { associatedPrinters, initialData, type ReviewData } from "@/lib/prototype/data";
import { people, reviewScenarios, type PersonId } from "@/lib/prototype/fixtures";

const original = initialData();
let current = original;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function updateReview(change: (data: ReviewData) => ReviewData) {
  current = change(current);
  for (const listener of listeners) listener();
}
export function useReview() {
  const query = useSearchParams();
  const data = useSyncExternalStore(
    subscribe,
    () => current,
    () => original,
  );
  const value = query.get("viewer") ?? "alex";
  const viewer: PersonId = Object.hasOwn(people, value) ? (value as PersonId) : "alex";
  const scenario = query.get("scenario") ?? "normal";
  const mode = query.get("mode") ?? process.env.NEXT_PUBLIC_PRINTSWARM_DEFAULT_MODE ?? "full";
  const owned = associatedPrinters(data.printers, viewer, scenario);
  return {
    data,
    viewer,
    scenario,
    mode,
    owned,
    query,
    name: data.profiles[viewer]?.name ?? people[viewer],
  };
}
export function reviewHref(path: string, query: URLSearchParams, changes?: Record<string, string>) {
  const url = new URL(path, "https://prototype.invalid");
  for (const key of ["viewer", "mode", "scenario"]) {
    const value = query.get(key);
    if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  for (const [key, value] of Object.entries(changes ?? {})) url.searchParams.set(key, value);
  return url.pathname + url.search + url.hash;
}
export function ReviewLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return <Link {...props} href={reviewHref(href, useSearchParams())} />;
}
export { people, reviewScenarios };

export function PaperPrinter({ printerId }: { printerId: string }) {
  const { data } = useReview();
  const printer = data.printers.find((item) => item.id === printerId);
  return printer ? <PrinterTile printer={printer} size={20} /> : null;
}
