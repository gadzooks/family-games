import { z } from "zod";

/** Uppercase letters minus the easily-confused I and O (digits are excluded entirely). */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 4;

/** Accepts any case and surrounding spaces from a typed code; outputs canonical uppercase. */
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine(
    (s) => s.length === ROOM_CODE_LENGTH && [...s].every((c) => ROOM_CODE_ALPHABET.includes(c)),
    "Not a valid room code",
  );

/** Normalize a typed room code, or null if it can't be one. */
export function parseRoomCode(input: string): string | null {
  const r = roomCodeSchema.safeParse(input);
  return r.success ? r.data : null;
}
