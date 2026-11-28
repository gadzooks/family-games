import { createTestCtx } from "@fg/engine";
import { describe, expect, it } from "vitest";
import {
  act,
  createRoom,
  isError,
  join,
  MAX_ROOM_PLAYERS,
  type Outcome,
  type RoomState,
  setConnected,
  start,
  stateFor,
} from "./room";

const ctx = createTestCtx();
let n = 0;
const ident = () => {
  n++;
  return { id: `p${n}`, token: `t${n}` };
};

/** Unwrap a successful outcome's room, or fail the test with its error. */
function ok(out: Outcome): RoomState {
  if (isError(out)) throw new Error(`${out.error}: ${out.message}`);
  return out.room;
}

function roomWith(names: string[]): { room: RoomState; ids: string[]; tokens: string[] } {
  let room = createRoom("ABCD", 0);
  const ids: string[] = [];
  const tokens: string[] = [];
  for (const name of names) {
    const out = join(room, name, undefined, ident);
    if (isError(out)) throw new Error(out.message);
    room = out.room;
    ids.push(out.player.id);
    tokens.push(out.player.token);
  }
  return { room, ids, tokens };
}

describe("join", () => {
  it("seats players in order, first one is host, bumps seq each time", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    expect(room.players.map((p) => p.name)).toEqual(["Asha", "Ravi"]);
    expect(room.hostId).toBe(ids[0]);
    expect(room.seq).toBe(2);
  });

  it("reclaims a seat by token, even mid-game, and updates the name", () => {
    const { room, ids, tokens } = roomWith(["Asha", "Ravi"]);
    let r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    r = setConnected(r, ids[1] as string, false);
    const out = join(r, "Ravi K", tokens[1], ident);
    if (isError(out)) throw new Error(out.message);
    expect(out.player.id).toBe(ids[1]);
    expect(out.room.players[1]).toMatchObject({ name: "Ravi K", connected: true });
    expect(out.room.players).toHaveLength(2);
  });

  it("treats an unknown token as a new player", () => {
    const { room } = roomWith(["Asha"]);
    const out = join(room, "Ravi", "bogus", ident);
    expect(isError(out)).toBe(false);
    if (!isError(out)) expect(out.room.players).toHaveLength(2);
  });

  it("refuses new players once a game has started", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const out = join(r, "Kiran", undefined, ident);
    expect(isError(out) && out.error).toBe("GAME_IN_PROGRESS");
  });

  it("refuses players past the room cap", () => {
    const { room } = roomWith(Array.from({ length: MAX_ROOM_PLAYERS }, (_, i) => `P${i}`));
    const out = join(room, "One too many", undefined, ident);
    expect(isError(out) && out.error).toBe("ROOM_FULL");
  });

  it("does not mutate the input room", () => {
    const { room } = roomWith(["Asha"]);
    const before = structuredClone(room);
    join(room, "Ravi", undefined, ident);
    expect(room).toEqual(before);
  });
});

describe("setConnected", () => {
  it("returns the same object when nothing changes", () => {
    const { room, ids } = roomWith(["Asha"]);
    expect(setConnected(room, ids[0] as string, true)).toBe(room);
    expect(setConnected(room, "nobody", false)).toBe(room);
  });

  it("flips the flag and bumps seq", () => {
    const { room, ids } = roomWith(["Asha"]);
    const r = setConnected(room, ids[0] as string, false);
    expect(r.players[0]?.connected).toBe(false);
    expect(r.seq).toBe(room.seq + 1);
  });
});

describe("start", () => {
  it("only the host can start", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const out = start(room, ids[1] as string, "tictactoe", ctx);
    expect(isError(out) && out.error).toBe("NOT_HOST");
  });

  it("rejects unknown games and wrong player counts", () => {
    const one = roomWith(["Asha"]);
    expect(isError(start(one.room, one.ids[0] as string, "chess", ctx))).toBe(true);
    const out = start(one.room, one.ids[0] as string, "tictactoe", ctx);
    expect(isError(out) && out.error).toBe("WRONG_PLAYER_COUNT");
  });

  it("seats only connected players", () => {
    const { room, ids } = roomWith(["Asha", "Gone", "Ravi"]);
    const r = setConnected(room, ids[1] as string, false);
    const started = ok(start(r, ids[0] as string, "tictactoe", ctx));
    expect(started.status).toBe("playing");
    expect(started.game?.players).toEqual([ids[0], ids[2]]);
  });

  it("can't start while playing", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const out = start(r, ids[0] as string, "tictactoe", ctx);
    expect(isError(out) && out.error).toBe("GAME_IN_PROGRESS");
  });
});

describe("act", () => {
  it("rejects actions when no game is running", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const out = act(room, ids[0] as string, { type: "place", cell: 0 }, ctx);
    expect(isError(out) && out.error).toBe("NOT_PLAYING");
  });

  it("rejects malformed and illegal actions", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const bad = act(r, ids[0] as string, { type: "place", cell: 99 }, ctx);
    expect(isError(bad) && bad.error).toBe("BAD_MESSAGE");
    const wrongTurn = act(r, ids[1] as string, { type: "place", cell: 0 }, ctx);
    expect(isError(wrongTurn) && wrongTurn.error).toBe("ILLEGAL_ACTION");
  });

  it("plays to a win, sets status over, and allows a new start", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const [a, b] = ids as [string, string];
    let r = ok(start(room, a, "tictactoe", ctx));
    for (const [by, cell] of [
      [a, 0],
      [b, 3],
      [a, 1],
      [b, 4],
      [a, 2],
    ] as const) {
      r = ok(act(r, by, { type: "place", cell }, ctx));
    }
    expect(r.status).toBe("over");
    expect(stateFor(r, b).result).toEqual({ over: true, winners: [a] });
    expect(isError(start(r, a, "tictactoe", ctx))).toBe(false);
  });
});

describe("stateFor", () => {
  it("never leaks tokens", () => {
    const { room, ids, tokens } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const json = JSON.stringify(stateFor(r, ids[0] as string));
    for (const t of tokens) expect(json).not.toContain(`"${t}"`);
  });

  it("includes game fields only once a game exists", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    expect(stateFor(room, ids[0] as string).gameId).toBeUndefined();
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const s = stateFor(r, ids[0] as string);
    expect(s.gameId).toBe("tictactoe");
    expect(s.activePlayers).toEqual([ids[0]]);
    expect(s.gamePlayers).toEqual(ids);
  });
});
