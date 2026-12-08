// Small wrappers around localStorage (which can throw in some private-browsing modes).

const NAME_KEY = "fg:name";
const tokenKey = (code: string) => `fg:token:${code}`;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not fatal: the player just won't be remembered.
  }
}

export const savedName = () => get(NAME_KEY) ?? "";
export const saveName = (name: string) => set(NAME_KEY, name.trim());
/** Seat token for a room: lets a refreshed tab reclaim the same seat. */
export const savedToken = (code: string) => get(tokenKey(code)) ?? undefined;
export const saveToken = (code: string, token: string) => set(tokenKey(code), token);

const rulesKey = (gameId: string) => `fg:rules-seen:${gameId}`;
/** Has this device already seen (or skipped) the "How to play" walkthrough for a game? */
export const hasSeenRules = (gameId: string) => get(rulesKey(gameId)) !== null;
export const markRulesSeen = (gameId: string) => set(rulesKey(gameId), "1");

const LAST_ROOM_KEY = "fg:last-room";
/** The room this device was last in, so home can offer a way back (seat token kept). */
export const savedLastRoom = () => get(LAST_ROOM_KEY);
export const saveLastRoom = (code: string) => set(LAST_ROOM_KEY, code);

/** "Reset" on the home page: forget the name, the last room and every room's seat token. */
export function forgetEverything(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys) {
      if (key === NAME_KEY || key === LAST_ROOM_KEY || key?.startsWith("fg:token:")) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Nothing stored to forget.
  }
}

const UNDO_MS = 3500;
/**
 * How long a move waits on this phone (with an Undo bar) before it's sent. `fg:undo-ms`
 * overrides it; automated browsers (navigator.webdriver) default to 0 so tests stay fast.
 */
export function undoDelayMs(): number {
  const override = Number(get("fg:undo-ms"));
  if (get("fg:undo-ms") !== null && Number.isFinite(override)) return Math.max(0, override);
  return typeof navigator !== "undefined" && navigator.webdriver ? 0 : UNDO_MS;
}
