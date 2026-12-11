"use client";

import { useCallback, useSyncExternalStore } from "react";
import { HOW_IT_WORKS_STORAGE_KEY } from "@/lib/mission-control/constants";

const TOGGLE_EVENT = "procureflow:how-it-works-change";

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(TOGGLE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(TOGGLE_EVENT, callback);
  };
}

function getSnapshot(): boolean {
  return window.sessionStorage.getItem(HOW_IT_WORKS_STORAGE_KEY) === "true";
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * Persists the "How it works" technical panel visibility in `sessionStorage`
 * via `useSyncExternalStore`, avoiding `setState` inside `useEffect`.
 */
export function useHowItWorks(): [boolean, () => void] {
  const showHowItWorks = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  const toggleHowItWorks = useCallback(() => {
    const next = !getSnapshot();
    window.sessionStorage.setItem(HOW_IT_WORKS_STORAGE_KEY, String(next));
    window.dispatchEvent(new Event(TOGGLE_EVENT));
  }, []);

  return [showHowItWorks, toggleHowItWorks];
}
