import { describe, expect, it } from "vitest";
import { clientMessageSchema, MAX_CHAT_LENGTH } from "./messages";
import { parseRoomCode } from "./room-code";

const ok = (m: unknown) => clientMessageSchema.safeParse(m).success;

describe("clientMessageSchema", () => {
  it("accepts each valid message type", () => {
    expect(ok({ type: "hello", name: "Asha" })).toBe(true);
    expect(ok({ type: "hello", name: "Asha", token: "abc" })).toBe(true);
    expect(ok({ type: "start", gameId: "tictactoe" })).toBe(true);
    expect(ok({ type: "action", action: { type: "place", cell: 4 } })).toBe(true);
    expect(ok({ type: "chat", text: "hi" })).toBe(true);
    expect(ok({ type: "rematch" })).toBe(true);
    expect(ok({ type: "sit" })).toBe(true);
    expect(ok({ type: "hello", name: "Asha", spectate: true })).toBe(true);
    expect(ok({ type: "hello", name: "Asha", spectate: "yes" })).toBe(false);
    expect(ok({ type: "skip" })).toBe(true);
    expect(ok({ type: "addBot" })).toBe(true);
    expect(ok({ type: "removeBot", playerId: "b1" })).toBe(true);
    expect(ok({ type: "removeBot" })).toBe(false);
    expect(ok({ type: "setBotLevel", level: "hard" })).toBe(true);
    expect(ok({ type: "setBotLevel", level: "genius" })).toBe(false);
    expect(ok({ type: "setPace", fast: true })).toBe(true);
    expect(ok({ type: "setPace" })).toBe(false);
    expect(ok({ type: "hurry" })).toBe(true);
  });

  it("trims names and rejects blank or overlong ones", () => {
    const r = clientMessageSchema.parse({ type: "hello", name: "  Ravi " });
    expect(r).toEqual({ type: "hello", name: "Ravi" });
    expect(ok({ type: "hello", name: "   " })).toBe(false);
    expect(ok({ type: "hello", name: "x".repeat(100) })).toBe(false);
  });

  it("caps chat length", () => {
    expect(ok({ type: "chat", text: "x".repeat(MAX_CHAT_LENGTH) })).toBe(true);
    expect(ok({ type: "chat", text: "x".repeat(MAX_CHAT_LENGTH + 1) })).toBe(false);
  });

  it("rejects unknown types and junk", () => {
    expect(ok({ type: "nope" })).toBe(false);
    expect(ok({})).toBe(false);
    expect(ok(null)).toBe(false);
    expect(ok("hello")).toBe(false);
    expect(ok({ type: "start" })).toBe(false);
  });
});

describe("parseRoomCode", () => {
  it("normalizes case and whitespace", () => {
    expect(parseRoomCode(" abcd ")).toBe("ABCD");
  });

  it("rejects ambiguous letters, digits and wrong lengths", () => {
    expect(parseRoomCode("ABCI")).toBeNull();
    expect(parseRoomCode("ABC0")).toBeNull();
    expect(parseRoomCode("ABC")).toBeNull();
    expect(parseRoomCode("ABCDE")).toBeNull();
  });
});
