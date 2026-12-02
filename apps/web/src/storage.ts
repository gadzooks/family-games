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
