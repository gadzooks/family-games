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

export const UNDO_MS = 3500;
/** Undo time choices for Settings. */
export const UNDO_CHOICES = [
  { ms: 0, label: "Off" },
  { ms: 2000, label: "Short" },
  { ms: UNDO_MS, label: "Normal" },
  { ms: 6000, label: "Long" },
] as const;
export const saveUndoDelayMs = (ms: number) => set("fg:undo-ms", String(ms));

const FAST_KEY = "fg:fast-bots";
/**
 * "Fast computers": ask the server to hurry computer players. Only takes effect when
 * everyone seated has it on (in practice: playing alone against computers).
 */
export const fastComputers = () => get(FAST_KEY) === "1";
export const saveFastComputers = (on: boolean) => set(FAST_KEY, on ? "1" : "0");
/**
 * How long a move waits on this phone (with an Undo bar) before it's sent. `fg:undo-ms`
 * overrides it; automated browsers (navigator.webdriver) default to 0 so tests stay fast.
 */
export function undoDelayMs(): number {
  const override = Number(get("fg:undo-ms"));
  if (get("fg:undo-ms") !== null && Number.isFinite(override)) return Math.max(0, override);
  return typeof navigator !== "undefined" && navigator.webdriver ? 0 : UNDO_MS;
}

// House rules last chosen for each game (sent with "start"; the server checks them).
const optionsKey = (gameId: string) => `fg:options:${gameId}`;
export function savedOptions(gameId: string): Record<string, boolean> | null {
  try {
    const raw = get(optionsKey(gameId));
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : null;
  } catch {
    return null;
  }
}
export const saveOptions = (gameId: string, options: Record<string, boolean>) =>
  set(optionsKey(gameId), JSON.stringify(options));
