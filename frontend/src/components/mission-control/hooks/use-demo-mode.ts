"use client";

import { useSyncExternalStore } from "react";

function subscribe(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

function getSnapshot(): boolean {
  return new URLSearchParams(window.location.search).get("demo") === "1";
}

function getServerSnapshot(): boolean {
  return false;
}

/** Reads `?demo=1` from the URL without triggering `setState` inside `useEffect`. */
export function useDemoMode(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
