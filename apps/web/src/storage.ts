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
const SESSION_KEY = "fg:session";
const ME_KEY = "fg:me";
/** The signed-in family profile's session (sent with `hello` and as a Bearer token), or null. */
export const savedSession = () => get(SESSION_KEY);
/** Who's signed in on this device, as last seen (shown at once; /api/me refreshes it). */
export function savedMe(): { id: string; name: string } | null {
  try {
    const raw = get(ME_KEY);
    return raw ? (JSON.parse(raw) as { id: string; name: string }) : null;
  } catch {
    return null;
  }
}
/** Sign this device in as a profile: rooms then seat you under the profile's name. */
export function saveSignIn(session: string, me: { id: string; name: string }): void {
  set(SESSION_KEY, session);
  set(ME_KEY, JSON.stringify({ id: me.id, name: me.name }));
  saveName(me.name);
}
export function forgetSignIn(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(ME_KEY);
  } catch {
    // Nothing stored.
  }
}

/** Seat token for a room: lets a refreshed tab reclaim the same seat. */
export const savedToken = (code: string) => get(tokenKey(code)) ?? undefined;
export const saveToken = (code: string, token: string) => set(tokenKey(code), token);

const rulesKey = (gameId: string) => `fg:rules-seen:${gameId}`;
/** Has this device already seen (or skipped) the "How to play" walkthrough for a game? */
export const hasSeenRules = (gameId: string) => get(rulesKey(gameId)) !== null;
export const markRulesSeen = (gameId: string) => set(rulesKey(gameId), "1");

const LAST_ROOM_KEY = "fg:last-room";
const LAST_GAME_KEY = "fg:last-game";
/** The room this device was last in, so home can offer a way back (seat token kept). */
export const savedLastRoom = () => get(LAST_ROOM_KEY);
/** The game that room was on, so the way back can say "Back to Qwixx". */
export const savedLastGame = () => get(LAST_GAME_KEY);
export function saveLastRoom(code: string, gameId?: string): void {
  // A different room with no game chosen yet shouldn't keep the old room's game name.
  if (get(LAST_ROOM_KEY) !== code || gameId) set(LAST_GAME_KEY, gameId ?? "");
  set(LAST_ROOM_KEY, code);
}

/** "Reset" on the home page: sign out, forget the name, the last room and every seat token. */
export function forgetEverything(): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys) {
      if (
        key === NAME_KEY ||
        key === SESSION_KEY ||
        key === ME_KEY ||
        key === LAST_ROOM_KEY ||
        key === LAST_GAME_KEY ||
        key?.startsWith("fg:token:")
      ) {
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
const LEVEL_KEY = "fg:bot-level";
/** The computer level last picked for a solo game (null until one is picked). */
export const savedBotLevel = () => get(LEVEL_KEY);
export const saveBotLevel = (level: string) => set(LEVEL_KEY, level);

const INTROS_KEY = "fg:intros";
/**
 * "Game intros": a short show (cards shuffling, dice rolling…) when a new game starts. On
 * by default, except in automated browsers (navigator.webdriver), where tests opt in with
 * `fg:intros` = "1", so the other tests' screens and timings stay as they were.
 */
export function gameIntros(): boolean {
  const saved = get(INTROS_KEY);
  if (saved !== null) return saved === "1";
  return !(typeof navigator !== "undefined" && navigator.webdriver);
}
export const saveGameIntros = (on: boolean) => set(INTROS_KEY, on ? "1" : "0");

/**
 * Scale for client-side holds that make a player wait (e.g. 5-3-2's last trick staying on
 * the felt before the score card). `fg:show-scale` overrides it; automated browsers
 * (navigator.webdriver) default to 0.1 so tests don't sit through them.
 */
export function showScale(): number {
  const saved = get("fg:show-scale");
  const n = Number(saved);
  if (saved !== null && Number.isFinite(n)) return Math.max(0, n);
  return typeof navigator !== "undefined" && navigator.webdriver ? 0.1 : 1;
}

const QUICK_KEY = "fg:quick-play";
/**
 * "Quick play": one tap plays (no Confirm), dice roll themselves, and a pass that's the
 * only thing left to do is made for you. Read through hooks/use-quick-play.ts.
 */
export const quickPlay = () => get(QUICK_KEY) === "1";
export const saveQuickPlay = (on: boolean) => set(QUICK_KEY, on ? "1" : "0");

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
