// Everything this device remembers, in localStorage under "fg:*" keys. Every key is
// listed once in KEYS below, with a codec that turns its stored text into a typed value
// and back, so a value is never read or written in two different ways.
//
// localStorage can throw (some private-browsing modes): reads then give null and writes
// do nothing. Not fatal: the player just won't be remembered.

import type { OfflineResult } from "@fg/protocol";
import { NO_STREAK, type Streak } from "./streak";

interface Codec<T> {
  /** null when the stored text can't be read as a T. */
  read(raw: string): T | null;
  write(value: T): string;
}

const text: Codec<string> = { read: (s) => s, write: (s) => s };
const flag: Codec<boolean> = { read: (s) => s === "1", write: (on) => (on ? "1" : "0") };
const num: Codec<number> = {
  read: (s) => (s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null),
  write: String,
};
function json<T>(): Codec<T> {
  return {
    read: (s) => {
      try {
        return JSON.parse(s) as T;
      } catch {
        return null;
      }
    },
    write: (v) => JSON.stringify(v),
  };
}

interface Entry<T> {
  get(): T | null;
  set(value: T): void;
  remove(): void;
}

function entry<T>(key: string, codec: Codec<T>): Entry<T> {
  return {
    get() {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? null : codec.read(raw);
      } catch {
        return null;
      }
    },
    set(value) {
      try {
        localStorage.setItem(key, codec.write(value));
      } catch {
        // Not remembered.
      }
    },
    remove() {
      try {
        localStorage.removeItem(key);
      } catch {
        // Nothing stored.
      }
    },
  };
}

/** Every key at once, so it's easy to iterate through them all. */
function allKeys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "");
  } catch {
    return [];
  }
}

interface Me {
  id: string;
  name: string;
}
/** A room's seat token and when it was last saved (`at` is missing in older saves). */
interface SeatToken {
  token: string;
  at?: number;
}
const TOKEN_PREFIX = "fg:token:";
const seatToken: Codec<SeatToken> = {
  read: (s) => {
    // Before M39 a token was stored as plain text.
    if (!s.startsWith("{")) return { token: s };
    const v = json<Partial<SeatToken>>().read(s);
    return typeof v?.token === "string" ? { token: v.token, at: v.at } : null;
  },
  write: (v) => JSON.stringify(v),
};

export type Theme = "light" | "dark";
const theme: Codec<Theme> = {
  read: (s) => (s === "light" || s === "dark" ? s : null),
  write: (s) => s,
};

const KEYS = {
  name: entry("fg:name", text),
  /** The signed-in family profile's session, sent with `hello` and as a Bearer token. */
  session: entry("fg:session", text),
  me: entry("fg:me", json<Me>()),
  token: (code: string) => entry(`${TOKEN_PREFIX}${code}`, seatToken),
  rulesSeen: (gameId: string) => entry(`fg:rules-seen:${gameId}`, flag),
  lastRoom: entry("fg:last-room", text),
  lastGame: entry("fg:last-game", text),
  undoMs: entry("fg:undo-ms", num),
  fastBots: entry("fg:fast-bots", flag),
  botLevel: entry("fg:bot-level", text),
  intros: entry("fg:intros", flag),
  /** Dev only: a game intro's id that then plays every time. */
  introPreview: entry("fg:intro-preview", text),
  showScale: entry("fg:show-scale", num),
  quickPlay: entry("fg:quick-play", flag),
  /** "light" or "dark". index.html and public/welcome.html read it too, before first paint. */
  theme: entry("fg:theme", theme),
  options: (gameId: string) => entry(`fg:options:${gameId}`, json<Record<string, boolean>>()),
  /** The solo room played on this phone (net/local-room.ts): a whole saved RoomState. */
  localRoom: entry("fg:local-room", json<unknown>()),
  /** Solo games finished on this phone, waiting to be sent to the leaderboard. */
  pendingResults: entry("fg:pending-results", json<PendingResult[]>()),
  /** Wins in a row by the person on this phone, and their best run (streak.ts). */
  streak: entry("fg:streak", json<Streak>()),
} as const;

/** Under automated browsers (tests) some waits default to near zero. */
const automated = () => typeof navigator !== "undefined" && Boolean(navigator.webdriver);

// ---------------------------------------------------------------------------
// Who this is
// ---------------------------------------------------------------------------

export const savedName = () => KEYS.name.get() ?? "";
export const saveName = (name: string) => KEYS.name.set(name.trim());
/** The signed-in family profile's session (sent with `hello` and as a Bearer token), or null. */
export const savedSession = () => KEYS.session.get();
/** Who's signed in on this device, as last seen (shown at once; /api/me refreshes it). */
export const savedMe = () => KEYS.me.get();
/** Sign this device in as a profile: rooms then seat you under the profile's name. */
export function saveSignIn(session: string, me: Me): void {
  KEYS.session.set(session);
  KEYS.me.set({ id: me.id, name: me.name });
  saveName(me.name);
}
export function forgetSignIn(): void {
  KEYS.session.remove();
  KEYS.me.remove();
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

/**
 * A seat token not saved (by a welcome, i.e. any join or reconnect) for this long is
 * forgotten. Rooms are deleted after a day with nobody in them; a month away from a room
 * that others kept going is long enough to come back to a fresh seat.
 */
export const TOKEN_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const expired = (t: SeatToken, now: number) => t.at !== undefined && now - t.at > TOKEN_KEEP_MS;

/** Seat token for a room: lets a refreshed tab reclaim the same seat. */
export function savedToken(code: string, now = Date.now()): string | undefined {
  const saved = KEYS.token(code).get();
  return saved && !expired(saved, now) ? saved.token : undefined;
}
/**
 * The seat tokens this device still holds, newest first (at most 200, as the server takes):
 * sent when making a profile, so the games played as a guest in those seats join it.
 */
export function savedSeatTokens(now = Date.now()): string[] {
  return allKeys()
    .flatMap((key) => {
      if (!key.startsWith(TOKEN_PREFIX)) return [];
      const saved = KEYS.token(key.slice(TOKEN_PREFIX.length)).get();
      const ok = saved && !expired(saved, now) && saved.token.length >= 8;
      return ok && saved.token.length <= 64 ? [saved] : [];
    })
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(0, 200)
    .map((t) => t.token);
}

/** Remembers a room's seat token, and drops expired or unreadable ones. */
export function saveToken(code: string, token: string, now = Date.now()): void {
  KEYS.token(code).set({ token, at: now });
  for (const key of allKeys()) {
    if (!key.startsWith(TOKEN_PREFIX)) continue;
    const saved = KEYS.token(key.slice(TOKEN_PREFIX.length));
    const value = saved.get();
    if (!value || expired(value, now)) saved.remove();
    // Undated (saved before M39) or dated in the future (the clock was wrong): date it now.
    else if (value.at === undefined || value.at > now) saved.set({ ...value, at: now });
  }
}

/** The win streak on this phone (streak.ts); none yet reads as zero. */
export function savedStreak(): Streak {
  const s = KEYS.streak.get();
  return typeof s?.count === "number" && typeof s.best === "number" ? s : NO_STREAK;
}
export const saveStreak = (s: Streak) => KEYS.streak.set(s);

/** The room this device was last in, so home can offer a way back (seat token kept). */
export const savedLastRoom = () => KEYS.lastRoom.get();
/** The solo game kept on this phone (played without the server), as last saved. */
export const savedLocalRoom = () => KEYS.localRoom.get();
export const saveLocalRoom = (room: unknown) => KEYS.localRoom.set(room);
/** Start the next solo game on this phone afresh. */
export const forgetLocalRoom = () => KEYS.localRoom.remove();
/**
 * A solo game finished on this phone (net/local-room.ts), not yet on the leaderboard. Sent
 * only while that same profile is signed in here (net/accounts.ts). A guest's (`profileId`
 * null) waits for them to make a profile on this phone.
 */
export interface PendingResult extends OfflineResult {
  profileId: string | null;
}
/**
 * At most this many wait: a phone offline for months keeps its latest games. Guests' games
 * have their own, smaller limit, so they never push out a signed-in person's.
 */
const MAX_PENDING = 50;
const MAX_PENDING_GUEST = 20;
export const savedPendingResults = (): PendingResult[] => {
  const list = KEYS.pendingResults.get();
  return Array.isArray(list) ? list : [];
};
export function addPendingResult(r: PendingResult): void {
  const all = [...savedPendingResults(), r];
  const mine = all.filter((p) => p.profileId !== null).slice(-MAX_PENDING);
  const guests = all.filter((p) => p.profileId === null).slice(-MAX_PENDING_GUEST);
  KEYS.pendingResults.set(all.filter((p) => mine.includes(p) || guests.includes(p)));
}
/** Whether this phone has guest play a new profile could take over (the sign-up box). */
export const hasGuestHistory = () =>
  savedSeatTokens().length > 0 || savedPendingResults().some((r) => r.profileId === null);
/** A new profile takes over the guest games played on this phone. */
export function adoptPendingResults(profileId: string): void {
  const list = savedPendingResults();
  if (list.some((r) => r.profileId === null)) {
    KEYS.pendingResults.set(list.map((r) => (r.profileId === null ? { ...r, profileId } : r)));
  }
}
export function dropPendingResult(clientId: string): void {
  const rest = savedPendingResults().filter((r) => r.clientId !== clientId);
  if (rest.length > 0) KEYS.pendingResults.set(rest);
  else KEYS.pendingResults.remove();
}

/** The game that room was on, so the way back can say "Back to Qwixx". */
export const savedLastGame = () => KEYS.lastGame.get();
export function saveLastRoom(code: string, gameId?: string): void {
  // A different room with no game chosen yet shouldn't keep the old room's game name.
  if (KEYS.lastRoom.get() !== code || gameId) KEYS.lastGame.set(gameId ?? "");
  KEYS.lastRoom.set(code);
}

/** "Reset" on the home page: sign out, forget the name, the last room and every seat token. */
export function forgetEverything(): void {
  for (const e of [
    KEYS.name,
    KEYS.session,
    KEYS.me,
    KEYS.lastRoom,
    KEYS.lastGame,
    KEYS.localRoom,
    KEYS.streak,
  ])
    e.remove();
  for (const key of allKeys()) {
    if (key.startsWith(TOKEN_PREFIX)) KEYS.token(key.slice(TOKEN_PREFIX.length)).remove();
  }
}

// ---------------------------------------------------------------------------
// Per game
// ---------------------------------------------------------------------------

/** Has this device already seen (or skipped) the "How to play" walkthrough for a game? */
export const hasSeenRules = (gameId: string) => KEYS.rulesSeen(gameId).get() !== null;
export const markRulesSeen = (gameId: string) => KEYS.rulesSeen(gameId).set(true);

/** House rules last chosen for each game (sent with "start"; the server checks them). */
export const savedOptions = (gameId: string) => KEYS.options(gameId).get();
export const saveOptions = (gameId: string, options: Record<string, boolean>) =>
  KEYS.options(gameId).set(options);

/** Dev only: the game intro to play every time (`fg:intro-preview`), or null. */
export const introPreview = () => KEYS.introPreview.get();

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const UNDO_MS = 3500;
/** Undo time choices for Settings. */
export const UNDO_CHOICES = [
  { ms: 0, label: "Off" },
  { ms: 2000, label: "Short" },
  { ms: UNDO_MS, label: "Normal" },
  { ms: 6000, label: "Long" },
] as const;
export const saveUndoDelayMs = (ms: number) => KEYS.undoMs.set(ms);
/**
 * How long a move waits on this phone (with an Undo bar) before it's sent. `fg:undo-ms`
 * overrides it; automated browsers (navigator.webdriver) default to 0 so tests stay fast.
 */
export function undoDelayMs(): number {
  const saved = KEYS.undoMs.get();
  if (saved !== null) return Math.max(0, saved);
  return automated() ? 0 : UNDO_MS;
}

/** Light or dark: dark unless this phone chose light. */
export const savedTheme = (): Theme => KEYS.theme.get() ?? "dark";
export const saveTheme = (t: Theme) => KEYS.theme.set(t);

/**
 * "Fast computers": ask the server to hurry computer players. Only takes effect when
 * everyone seated has it on (in practice: playing alone against computers).
 */
export const fastComputers = () => KEYS.fastBots.get() === true;
export const saveFastComputers = (on: boolean) => KEYS.fastBots.set(on);
/** The computer level last picked for a solo game (null until one is picked). */
export const savedBotLevel = () => KEYS.botLevel.get();
export const saveBotLevel = (level: string) => KEYS.botLevel.set(level);

/**
 * "Game intros": a short show (cards shuffling, dice rolling…) when a new game starts. On
 * by default, except in automated browsers (navigator.webdriver), where tests opt in with
 * `fg:intros` = "1", so the other tests' screens and timings stay as they were.
 */
export const gameIntros = () => KEYS.intros.get() ?? !automated();
export const saveGameIntros = (on: boolean) => KEYS.intros.set(on);

/**
 * Scale for client-side holds that make a player wait (e.g. 5-3-2's last trick staying on
 * the felt before the score card). `fg:show-scale` overrides it; automated browsers
 * (navigator.webdriver) default to 0.1 so tests don't sit through them.
 */
export function showScale(): number {
  const saved = KEYS.showScale.get();
  if (saved !== null) return Math.max(0, saved);
  return automated() ? 0.1 : 1;
}

/**
 * "Quick play": one tap plays (no Confirm), dice roll themselves, and a pass that's the
 * only thing left to do is made for you. Read through hooks/use-quick-play.ts.
 */
export const quickPlay = () => KEYS.quickPlay.get() === true;
export const saveQuickPlay = (on: boolean) => KEYS.quickPlay.set(on);
