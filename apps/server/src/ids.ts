import type { GameCtx } from "@fg/engine";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@fg/protocol";

/** Random index in [0, n) from the platform's CSPRNG (Web Crypto, available in Workers). */
function randomIndex(n: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] ?? 0) % n; // modulo bias is negligible for n ≪ 2^32
}

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++)
    code += ROOM_CODE_ALPHABET[randomIndex(ROOM_CODE_ALPHABET.length)];
  return code;
}

/** Public player id (shown to everyone) + secret seat token (only sent to its owner). */
export function newIdentity(): { id: string; token: string } {
  return { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID() };
}

/** The ctx real games get: crypto-backed randomness and the current time. */
export function serverCtx(): GameCtx {
  return {
    random: () => {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return (buf[0] ?? 0) / 2 ** 32;
    },
    now: Date.now(),
  };
}
