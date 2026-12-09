import { useSyncExternalStore } from "react";
import { quickPlay, saveQuickPlay } from "../storage";

// The Quick play switch lives in localStorage; this keeps every open board in step with
// it, so flipping it in Settings takes effect without a reload.
const listeners = new Set<() => void>();

export function setQuickPlay(on: boolean): void {
  saveQuickPlay(on);
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useQuickPlay = () => useSyncExternalStore(subscribe, quickPlay);
