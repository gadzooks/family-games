import { type AnyGameDefinition, createTestCtx } from "@fg/engine";
import { games } from "@fg/games";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  addBot,
  botStep,
  CHAT_HISTORY,
  canHurry,
  chat,
  createRoom,
  dueBots,
  effectiveHost,
  fastPace,
  finishedGame,
  handle,
  isError,
  join,
  loadRoom,
  MAX_ROOM_PLAYERS,
  MAX_SPECTATORS,
  type Outcome,
  ROOM_VERSION,
  type RoomState,
  rematch,
  removeBot,
  restartRound,
  setBotLevel,
  setConnected,
  setPace,
  sit,
  skip,
  start,
  stateFor,
} from "./room";

const ctx = createTestCtx();

/** X (first seat) wins tic-tac-toe on the top row. */
function playTopRowWin(r: RoomState, x: string, o: string): RoomState {
  for (const [by, cell] of [
    [x, 0],
    [o, 3],
    [x, 1],
    [o, 4],
    [x, 2],
  ] as const) {
    const out = act(r, by, { type: "place", cell }, ctx);
    if (isError(out)) throw new Error(out.message);
    r = out.room;
  }
  return r;
}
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

  it("lets new players join after a game is over", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    let r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    r = playTopRowWin(r, ids[0] as string, ids[1] as string);
    expect(isError(join(r, "Kiran", undefined, ident))).toBe(false);
  });

  it("makes new joiners spectators once a game has started", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const out = join(r, "Kiran", undefined, ident);
    if (isError(out)) throw new Error(out.message);
    expect(out.role).toBe("spectator");
    expect(out.room.players).toHaveLength(2);
    expect(out.room.spectators?.map((p) => p.name)).toEqual(["Kiran"]);
  });

  it("makes joiners past the seat cap spectators, and refuses past the spectator cap", () => {
    let { room } = roomWith(Array.from({ length: MAX_ROOM_PLAYERS }, (_, i) => `P${i}`));
    for (let i = 0; i < MAX_SPECTATORS; i++) {
      const out = join(room, `S${i}`, undefined, ident);
      if (isError(out)) throw new Error(out.message);
      expect(out.role).toBe("spectator");
      room = out.room;
    }
    const out = join(room, "One too many", undefined, ident);
    expect(isError(out) && out.error).toBe("ROOM_FULL");
  });

  it("spectates on request even in the lobby, and the first seated player is host", () => {
    const out = join(createRoom("ABCD", 0), "Watcher", undefined, ident, true);
    if (isError(out)) throw new Error(out.message);
    expect(out.role).toBe("spectator");
    expect(out.room.hostId).toBeNull();
    const seated = join(out.room, "Asha", undefined, ident);
    if (isError(seated)) throw new Error(seated.message);
    expect(seated.room.hostId).toBe(seated.player.id);
  });

  it("reconnects a spectator by token as a spectator", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const first = join(r, "Kiran", undefined, ident);
    if (isError(first)) throw new Error(first.message);
    const gone = setConnected(first.room, first.player.id, false);
    expect(gone.spectators?.[0]?.connected).toBe(false);
    const again = join(gone, "Kiran", first.player.token, ident);
    if (isError(again)) throw new Error(again.message);
    expect(again.role).toBe("spectator");
    expect(again.player.id).toBe(first.player.id);
    expect(again.room.spectators).toHaveLength(1);
    expect(again.room.spectators?.[0]?.connected).toBe(true);
  });

  it("does not mutate the input room", () => {
    const { room } = roomWith(["Asha"]);
    const before = structuredClone(room);
    join(room, "Ravi", undefined, ident);
    expect(room).toEqual(before);
  });
});

describe("spectators", () => {
  function withSpectator() {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const out = join(r, "Kiran", undefined, ident);
    if (isError(out)) throw new Error(out.message);
    return { room: out.room, ids: ids as [string, string], spec: out.player.id };
  }

  it("can't act, start, skip or rematch", () => {
    const { room, ids, spec } = withSpectator();
    const a = act(room, spec, { type: "place", cell: 0 }, ctx);
    expect(isError(a) && a.error).toBe("ILLEGAL_ACTION");
    const sk = skip(room, spec, ctx);
    expect(isError(sk) && sk.error).toBe("NOT_HOST");
    const over = playTopRowWin(room, ids[0], ids[1]);
    const s = start(over, spec, "tictactoe", ctx);
    expect(isError(s) && s.error).toBe("NOT_HOST");
    const re = rematch(over, spec, ctx);
    expect(isError(re) && re.error).toBe("NOT_HOST");
  });

  it("never become host, even when every player is offline", () => {
    const { room, ids, spec } = withSpectator();
    let r = setConnected(room, ids[0], false);
    r = setConnected(r, ids[1], false);
    expect(effectiveHost(r)).not.toBe(spec);
  });

  it("get the room and a game view in stateFor", () => {
    const { room, spec } = withSpectator();
    const msg = stateFor(room, spec);
    expect(msg.room.spectators.map((p) => p.id)).toEqual([spec]);
    expect(msg.view).toBeDefined();
    expect(msg.activePlayers).not.toContain(spec);
  });

  it("can take a seat between games, and rematch includes them", () => {
    const { room, ids, spec } = withSpectator();
    const midGame = sit(room, spec);
    expect(isError(midGame) && midGame.error).toBe("GAME_IN_PROGRESS");
    const over = playTopRowWin(room, ids[0], ids[1]);
    const seated = ok(sit(over, spec));
    expect(seated.players.map((p) => p.id)).toEqual([...ids, spec]);
    expect(seated.spectators).toEqual([]);
    expect(isError(sit(seated, spec))).toBe(true);
    // 3 online players: tic-tac-toe refuses, which proves the spectator is now counted.
    const re = rematch(seated, ids[0], ctx);
    expect(isError(re) && re.error).toBe("WRONG_PLAYER_COUNT");
  });

  describe("in a game that can't be watched (Badam Saat)", () => {
    function badamWithWatcher() {
      const watcher = join(createRoom("ABCD", 0), "Watcher", undefined, ident, true);
      if (isError(watcher)) throw new Error(watcher.message);
      let room = watcher.room;
      const ids: string[] = [];
      const tokens: string[] = [];
      for (const name of ["Asha", "Ravi", "Kiran"]) {
        const out = join(room, name, undefined, ident);
        if (isError(out)) throw new Error(out.message);
        room = out.room;
        ids.push(out.player.id);
        tokens.push(out.player.token);
      }
      room = ok(start(room, ids[0] as string, "badamsaat", ctx));
      return { room, ids, tokens, watcher: watcher.player };
    }

    it("refuses newcomers and would-be spectators mid-game", () => {
      const { room } = badamWithWatcher();
      const late = join(room, "Late", undefined, ident);
      expect(isError(late) && late.error).toBe("NO_SPECTATORS");
      const peek = join(room, "Peek", undefined, ident, true);
      expect(isError(peek) && peek.error).toBe("NO_SPECTATORS");
    });

    it("still lets players and existing spectators reconnect by token", () => {
      const { room, ids, tokens, watcher } = badamWithWatcher();
      const gone = setConnected(room, ids[1] as string, false);
      const back = join(gone, "Ravi", tokens[1], ident);
      expect(isError(back)).toBe(false);
      const w = join(room, "Watcher", watcher.token, ident);
      expect(!isError(w) && w.role).toBe("spectator");
    });

    it("sends unseated viewers no game view, but players their own", () => {
      const { room, ids, watcher } = badamWithWatcher();
      expect(stateFor(room, watcher.id).view).toBeUndefined();
      expect(stateFor(room, watcher.id).gameId).toBe("badamsaat");
      expect(stateFor(room, ids[0] as string).view).toMatchObject({ me: ids[0] });
    });
  });

  it("rematch leaves remaining spectators out", () => {
    const { room, ids, spec } = withSpectator();
    const over = playTopRowWin(room, ids[0], ids[1]);
    const r = ok(rematch(over, ids[0], ctx));
    expect(r.game?.players).not.toContain(spec);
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

  it("rejects a count outside a game's playerCounts", () => {
    const five = roomWith(["Asha", "Ravi", "Meera", "Dev", "Isha"]);
    const out = start(five.room, five.ids[0] as string, "connectfive", ctx);
    expect(isError(out) && out.error).toBe("WRONG_PLAYER_COUNT");
    expect(isError(out) && out.message).toBe("Connect 5 needs 2, 3, 4 or 6 players");
    const four = roomWith(["Asha", "Ravi", "Meera", "Dev"]);
    expect(isError(start(four.room, four.ids[0] as string, "connectfive", ctx))).toBe(false);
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

describe("host handover", () => {
  it("passes host controls to the first online player while the host is away", () => {
    const { room, ids } = roomWith(["Asha", "Ravi", "Kiran"]);
    const [a, b] = ids as [string, string, string];
    const away = setConnected(room, a, false);
    expect(effectiveHost(away)).toBe(b);
    expect(isError(start(away, a, "tictactoe", ctx))).toBe(true);
    // Ravi (stand-in host) can start with Ravi + Kiran online.
    expect(ok(start(away, b, "tictactoe", ctx)).game?.players).toEqual([b, ids[2]]);
    // The original host gets it back on return.
    expect(effectiveHost(setConnected(away, a, true))).toBe(a);
  });
});

describe("rematch", () => {
  it("restarts the same game with the next player going first", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const [a, b] = ids as [string, string];
    let r = ok(start(room, a, "tictactoe", ctx));
    expect(isError(rematch(r, a, ctx))).toBe(true); // not over yet
    r = playTopRowWin(r, a, b);
    expect(isError(rematch(r, b, ctx))).toBe(true); // not host
    const again = ok(rematch(r, a, ctx));
    expect(again.status).toBe("playing");
    expect(again.game?.players).toEqual([b, a]);
    expect(stateFor(again, a).activePlayers).toEqual([b]);
  });

  it("includes players who joined after the game and skips those offline", () => {
    const { room, ids } = roomWith(["Asha", "Ravi", "Kiran"]);
    const [a, b, k] = ids as [string, string, string];
    let r = ok(start(setConnected(room, k, false), a, "tictactoe", ctx));
    r = playTopRowWin(r, a, b);
    r = setConnected(setConnected(r, k, true), b, false);
    expect(ok(rematch(r, a, ctx)).game?.players).toEqual([k, a]);
  });
});

describe("skip", () => {
  it("acts for offline players the game is waiting on", () => {
    const { room, ids } = roomWith(["Asha", "Ravi", "Kiran"]);
    const [a, b, k] = ids as [string, string, string];
    let r = ok(start(room, a, "qwixx", ctx));
    r = ok(act(r, a, { type: "roll" }, ctx));
    r = ok(act(r, a, { type: "passWhite" }, ctx));
    expect(isError(skip(r, a, ctx))).toBe(true); // everyone online: nothing to skip
    r = setConnected(r, k, false);
    expect(isError(skip(r, b, ctx))).toBe(true); // not host
    r = ok(skip(r, a, ctx));
    expect(stateFor(r, a).activePlayers).toEqual([b]); // Kiran passed; still waiting on Ravi
  });

  it("is refused for games without skipAction", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = setConnected(
      ok(start(room, ids[0] as string, "tictactoe", ctx)),
      ids[1] as string,
      false,
    );
    const out = skip(r, ids[0] as string, ctx);
    expect(isError(out) && out.error).toBe("NOTHING_TO_SKIP");
  });
});

describe("chat", () => {
  it("keeps the most recent messages without bumping seq", () => {
    const { room, ids } = roomWith(["Asha"]);
    let r = room;
    for (let i = 0; i < CHAT_HISTORY + 5; i++) {
      const out = chat(r, ids[0] as string, `msg ${i}`, i);
      if (isError(out)) throw new Error(out.message);
      r = out.room;
    }
    expect(r.seq).toBe(room.seq);
    expect(r.chat).toHaveLength(CHAT_HISTORY);
    expect(r.chat?.at(-1)).toMatchObject({ from: ids[0], text: `msg ${CHAT_HISTORY + 4}` });
  });
});

describe("computer players", () => {
  afterEach(() => vi.restoreAllMocks());
  /** Asha (host) plus `n` bots. */
  function withBots(n: number) {
    const { room, ids } = roomWith(["Asha"]);
    const host = ids[0] as string;
    let r = room;
    const bots: string[] = [];
    for (let i = 0; i < n; i++) {
      const out = addBot(r, host, ident);
      if (isError(out)) throw new Error(out.message);
      r = out.room;
      bots.push(out.player.id);
    }
    return { room: r, host, bots };
  }

  it("host adds bots with distinct names; they show as bots and are always online", () => {
    const { room, bots } = withBots(2);
    const pub = stateFor(room, "p1").room;
    const shown = pub.players.filter((p) => bots.includes(p.id));
    expect(shown.map((p) => p.bot)).toEqual([true, true]);
    expect(new Set(shown.map((p) => p.name)).size).toBe(2);
    expect(shown.every((p) => p.connected)).toBe(true);
    expect(pub.botLevel).toBe("medium");
  });

  it("only the host can add, remove or change level, and only between games", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const [host, guest] = ids as [string, string];
    expect(addBot(room, guest, ident)).toMatchObject({ error: "NOT_HOST" });
    const out = addBot(room, host, ident);
    if (isError(out)) throw new Error(out.message);
    const bot = out.player.id;
    expect(removeBot(out.room, guest, bot)).toMatchObject({ error: "NOT_HOST" });
    expect(setBotLevel(out.room, guest, "hard")).toMatchObject({ error: "NOT_HOST" });
    expect(removeBot(out.room, host, guest)).toMatchObject({ error: "BAD_MESSAGE" });

    const playing = ok(start(out.room, host, "qwixx", ctx));
    expect(addBot(playing, host, ident)).toMatchObject({ error: "GAME_IN_PROGRESS" });
    expect(removeBot(playing, host, bot)).toMatchObject({ error: "GAME_IN_PROGRESS" });
    expect(setBotLevel(playing, host, "hard")).toMatchObject({ error: "GAME_IN_PROGRESS" });

    const lvl = ok(setBotLevel(out.room, host, "hard"));
    expect(stateFor(lvl, host).room.botLevel).toBe("hard");
    const gone = ok(removeBot(lvl, host, bot));
    expect(gone.players.map((p) => p.id)).toEqual([host, guest]);
  });

  it("a bot never becomes host, even when every human is offline", () => {
    const { room, host } = withBots(2);
    expect(effectiveHost(setConnected(room, host, false))).toBe(host);
  });

  it("tic-tac-toe can't start with bots seated", () => {
    const { room, host } = withBots(1);
    expect(start(room, host, "tictactoe", ctx)).toMatchObject({ error: "BOTS_UNSUPPORTED" });
  });

  it("bots play their Qwixx turns; humans' turns wait for the human", () => {
    const { room, host, bots } = withBots(2);
    let r = ok(start(room, host, "qwixx", ctx));
    expect(dueBots(r)).toEqual([]); // Asha must roll
    expect(botStep(r, ctx)).toBeNull();
    r = ok(act(r, host, { type: "roll" }, ctx));
    // White phase: both bots are due together and move in one step.
    expect(dueBots(r)).toEqual(bots);
    r = ok(botStep(r, ctx) as Outcome);
    expect(dueBots(r)).toEqual([]);
    const state = r.game?.state as { whiteSubmitted: string[] };
    expect(state.whiteSubmitted).toEqual(bots);
  });

  it("a computer whose move throws falls back to the game's skip action", () => {
    const { room, host, bots } = withBots(2);
    let r = ok(start(room, host, "qwixx", ctx));
    r = ok(act(r, host, { type: "roll" }, ctx));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(games.qwixx, "bot").mockImplementation(() => {
      throw new Error("bot bug");
    });
    r = ok(botStep(r, ctx) as Outcome);
    const state = r.game?.state as { whiteSubmitted: string[] };
    expect(state.whiteSubmitted).toEqual(bots); // they passed instead
  });

  it("bots don't move while no human is online", () => {
    const { room, host, bots } = withBots(1);
    let r = ok(start(room, host, "qwixx", ctx));
    r = ok(act(r, host, { type: "roll" }, ctx));
    expect(dueBots(r)).toEqual(bots);
    expect(dueBots(setConnected(r, host, false))).toEqual([]);
  });
});

/**
 * Every game with computer players, played start to finish through the room functions —
 * the same path the Durable Object takes, minus the network. Asha (the only person) moves
 * with the game's own bot; the other seats are computers moved by `botStep`. This is what
 * the browser tests used to do by tapping through whole games, in milliseconds.
 */
describe("every game plays to the end through the room", () => {
  const withBots = (Object.values(games) as AnyGameDefinition[]).filter((g) => g.bot);

  it.each(withBots.map((g) => [g.id, g] as const))("%s", (_id, def) => {
    const seats = Math.min(4, def.maxPlayers);
    const { room, ids } = roomWith(["Asha"]);
    const host = ids[0] as string;
    let r = room;
    for (let i = 1; i < seats; i++) r = ok(addBot(r, host, ident));
    const gameCtx = createTestCtx(7);
    r = ok(start(r, host, def.id, gameCtx));
    expect(r.game?.players).toHaveLength(seats);

    let seq = r.seq;
    let rounds = 0;
    for (let step = 0; r.status === "playing"; step++) {
      if (step > 20_000) throw new Error(`${def.id} did not end`);
      const moved = botStep(r, gameCtx);
      if (moved) {
        r = ok(moved);
      } else {
        // Nobody else to wait on: it must be Asha's move. She plays like an easy bot.
        const state = r.game?.state;
        expect(def.activePlayers(state)).toContain(host);
        const action = def.bot?.(state, host, "easy", gameCtx) ?? def.skipAction?.(state, host);
        if (!action) throw new Error(`${def.id}: no move for Asha`);
        // Round-based games (Badam Saat, 5-3-2, Mendicot) go on until a player calls it a
        // day: after two rounds, Asha finishes instead of readying for the next one.
        const isReady = (action as { type?: string }).type === "ready";
        if (isReady && ++rounds > 2) r = ok(act(r, host, { type: "finish" }, gameCtx));
        else r = ok(act(r, host, action, gameCtx));
      }
      expect(r.seq).toBeGreaterThan(seq); // every change bumps seq
      seq = r.seq;

      // Open games show every seat the same view; secret ones turn away outsiders.
      const msg = stateFor(r, host);
      if (def.openInformation) {
        expect(stateFor(r, r.game?.players[1] as string).view).toEqual(msg.view);
      } else if (r.status === "playing") {
        expect(stateFor(r, "outsider").view).toBeUndefined();
      }
    }

    expect(r.status).toBe("over");
    expect(stateFor(r, host).result?.over).toBe(true);
    // A rematch seats the same four again, starting with the next player.
    const again = ok(rematch(r, host, gameCtx));
    expect(again.status).toBe("playing");
    expect(again.game?.players).toHaveLength(seats);
    expect(again.game?.players[0]).not.toBe(r.game?.players[0]);
  });
});

describe("pace (fast computers, hurry)", () => {
  it("computers go fast only when every person seated asked for it", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const [asha, ravi] = ids as [string, string];
    expect(fastPace(room)).toBe(false);
    const one = ok(setPace(room, asha, true));
    expect(fastPace(one)).toBe(false); // Ravi didn't ask: nobody rushes him
    const both = ok(setPace(one, ravi, true));
    expect(fastPace(both)).toBe(true);
    // Ravi going offline leaves Asha alone, and she asked: fast.
    expect(fastPace(ok(setPace(one, ravi, false)))).toBe(false);
    expect(fastPace(setConnected(one, ravi, false))).toBe(true);
    expect(fastPace(ok(setPace(both, asha, false)))).toBe(false);
  });

  it("setting the same pace again changes nothing", () => {
    const { room, ids } = roomWith(["Asha"]);
    const r = ok(setPace(room, ids[0] as string, false));
    expect(r).toBe(room);
  });

  it("computers and strangers can't set a pace", () => {
    const { room, ids } = roomWith(["Asha"]);
    const r = ok(addBot(room, ids[0] as string, ident));
    const bot = r.players.find((p) => p.bot)?.id as string;
    expect(setPace(r, bot, true)).toMatchObject({ error: "NOT_A_PLAYER" });
    expect(setPace(r, "nobody", true)).toMatchObject({ error: "NOT_A_PLAYER" });
  });

  it("only the one person at a table of computers may hurry them", () => {
    const { room, ids } = roomWith(["Asha"]);
    const asha = ids[0] as string;
    const solo = ok(addBot(room, asha, ident));
    expect(canHurry(solo, asha)).toBe(true);
    const out = join(solo, "Ravi", undefined, ident);
    if (isError(out)) throw new Error(out.message);
    expect(canHurry(out.room, asha)).toBe(false);
    expect(canHurry(out.room, out.player.id)).toBe(false);
  });
});

describe("solo: difficulty and restart mid-game", () => {
  /** Asha alone with `n` computers, playing `gameId`. */
  function solo(gameId: string, n: number) {
    const { room, ids } = roomWith(["Asha"]);
    const asha = ids[0] as string;
    let r = room;
    for (let i = 0; i < n; i++) r = ok(addBot(r, asha, ident));
    return { room: ok(start(r, asha, gameId, ctx)), asha };
  }
  type Badam = { round: number; phase: string; log: unknown[]; hands: Record<string, string[]> };

  it("a solo player can change the computers' level mid-game", () => {
    const { room, asha } = solo("qwixx", 2);
    const r = ok(setBotLevel(room, asha, "hard"));
    expect(r.status).toBe("playing");
    expect(stateFor(r, asha).room.botLevel).toBe("hard");
  });

  it("restarting a Badam Saat round deals it again, same round, nothing played", () => {
    const { room, asha } = solo("badamsaat", 3);
    // Play until somebody has put a card down (bots, and Asha with her own bot move).
    let r = room;
    const def = games.badamsaat as AnyGameDefinition;
    while (((r.game?.state as Badam | undefined)?.log.length ?? 0) < 3) {
      const due = botStep(r, ctx);
      if (due && !isError(due)) r = due.room;
      else r = ok(act(r, asha, def.bot?.(r.game?.state, asha, "easy", ctx), ctx));
    }
    const before = r.game?.state as Badam;
    const after = ok(restartRound(r, asha, ctx));
    const s = after.game?.state as Badam;
    expect(after.status).toBe("playing");
    expect(after.seq).toBe(r.seq + 1);
    expect(after.game?.players).toEqual(r.game?.players);
    expect(s.round).toBe(before.round);
    expect(s.phase).toBe("play");
    expect(s.log).toEqual([]);
    expect(Object.values(s.hands).flat()).toHaveLength(52);
  });

  it("a game without rounds starts over with the same seats", () => {
    const { room, asha } = solo("qwixx", 2);
    const rolled = ok(act(room, asha, { type: "roll" }, ctx));
    const r = ok(restartRound(rolled, asha, ctx));
    expect(r.status).toBe("playing");
    expect(r.game?.players).toEqual(room.game?.players);
    expect((r.game?.state as { phase?: string } | undefined)?.phase).toBe("roll");
  });

  it("between rounds there's nothing to restart", () => {
    const { room, asha } = solo("badamsaat", 3);
    const game = room.game as NonNullable<RoomState["game"]>;
    const between = {
      ...room,
      game: { ...game, state: { ...(game.state as Badam), phase: "roundOver" } },
    };
    expect(restartRound(between, asha, ctx)).toMatchObject({ error: "CANT_RESTART" });
  });

  it("only works for a solo player, during a game", () => {
    const { room: lobby, ids } = roomWith(["Asha", "Ravi"]);
    const [asha, ravi] = ids as [string, string];
    expect(restartRound(lobby, asha, ctx)).toMatchObject({ error: "NOT_SOLO" });
    const playing = ok(start(ok(addBot(lobby, asha, ident)), asha, "badamsaat", ctx));
    expect(restartRound(playing, asha, ctx)).toMatchObject({ error: "NOT_SOLO" });
    expect(restartRound(playing, ravi, ctx)).toMatchObject({ error: "NOT_SOLO" });
    expect(setBotLevel(playing, asha, "hard")).toMatchObject({ error: "GAME_IN_PROGRESS" });
    const alone = roomWith(["Asha"]);
    expect(restartRound(alone.room, alone.ids[0] as string, ctx)).toMatchObject({
      error: "NOT_PLAYING",
    });
  });
});

describe("game options", () => {
  function twoPlayers() {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    return { room, host: ids[0] as string };
  }
  type Sari = { options: { quickStart: boolean; mustCapture: boolean; partners: boolean } };
  const sariOptions = (r: RoomState) => (r.game?.state as Sari | undefined)?.options;

  it("are parsed with the game's schema, defaults filled in, and kept with the game", () => {
    const { room, host } = twoPlayers();
    const r = ok(start(room, host, "saripat", ctx, { quickStart: true }));
    const opts = { quickStart: true, mustCapture: false, partners: false };
    expect(r.game?.options).toEqual(opts);
    expect(sariOptions(r)).toEqual(opts);
    // No options at all: every default.
    const plain = ok(start(room, host, "saripat", ctx));
    expect(sariOptions(plain)?.quickStart).toBe(false);
  });

  it("that don't fit the schema are refused", () => {
    const { room, host } = twoPlayers();
    expect(start(room, host, "saripat", ctx, { quickStart: "yes" })).toMatchObject({
      error: "BAD_OPTIONS",
    });
  });

  it("carry over to a rematch", () => {
    const { room, host } = twoPlayers();
    const r = ok(start(room, host, "saripat", ctx, { mustCapture: true }));
    const over = { ...r, status: "over" as const };
    const again = ok(rematch(over, host, ctx));
    expect(sariOptions(again)?.mustCapture).toBe(true);
  });

  it("are ignored by games without a schema", () => {
    const { room, host } = twoPlayers();
    const r = ok(start(room, host, "tictactoe", ctx, { anything: 1 }));
    expect(r.game?.options).toBeUndefined();
  });
});

describe("signed-in profiles and finished-game records", () => {
  /** Asha (signed in as profile "pa") vs Ravi (a guest), tic-tac-toe started. */
  function profileGame() {
    let r = createRoom("ABCD", 0);
    const asha = join(r, "Asha", undefined, ident, false, "pa");
    if (isError(asha)) throw new Error(asha.message);
    const ravi = join(asha.room, "Ravi", undefined, ident);
    if (isError(ravi)) throw new Error(ravi.message);
    r = ok(start(ravi.room, asha.player.id, "tictactoe", ctx));
    return { r, a: asha.player, b: ravi.player };
  }

  it("keeps the profile on the player, never in what's broadcast", () => {
    const { r, a } = profileGame();
    expect(r.players.find((p) => p.id === a.id)?.profileId).toBe("pa");
    expect(JSON.stringify(stateFor(r, a.id))).not.toContain("pa");
    // Only that they're signed in, so a guest's screen can offer "Save my scores".
    expect(stateFor(r, a.id).room.players.map((p) => p.signedIn)).toEqual([true, undefined]);
  });

  it("the same profile on another phone takes back its own seat, even mid-game", () => {
    const { r, a } = profileGame();
    const away = setConnected(r, a.id, false);
    const back = join(away, "Asha", undefined, ident, false, "pa");
    if (isError(back)) throw new Error(back.message);
    expect(back.role).toBe("player");
    expect(back.player.id).toBe(a.id);
    expect(back.room.players).toHaveLength(2);
  });

  it("a guest who signs up mid-game keeps their seat, and the game counts for them", () => {
    const { r, a, b } = profileGame();
    // Ravi (a guest) reconnects with his seat token and a new profile "pr".
    const up = join(r, "Ravi K", b.token, ident, false, "pr");
    if (isError(up)) throw new Error(up.message);
    expect(up.player.id).toBe(b.id);
    expect(up.role).toBe("player");
    expect(up.room.players.map((p) => p.name)).toEqual(["Asha", "Ravi K"]);
    const prev = playUpToLast(up.room, a.id, b.id);
    const over = ok(act(prev, a.id, { type: "place", cell: 2 }, ctx));
    expect(finishedGame(prev, over)).toMatchObject({
      players: [
        { profileId: "pa", won: true, score: null },
        { profileId: "pr", won: false, score: null },
      ],
      guests: [],
    });
  });

  it("signing in as someone already in the room keeps this seat a guest (no double record)", () => {
    const { r, b } = profileGame();
    const out = join(r, "Asha", b.token, ident, false, "pa");
    if (isError(out)) throw new Error(out.message);
    expect(out.player.id).toBe(b.id);
    expect(out.room.players.filter((p) => p.profileId === "pa")).toHaveLength(1);
  });

  it("signing out and reconnecting by token plays on as a guest", () => {
    const { r, a } = profileGame();
    const out = join(r, "Asha", a.token, ident);
    if (isError(out)) throw new Error(out.message);
    expect(out.player.profileId).toBeUndefined();
  });

  it("a win records everyone seated, once, when the game ends; guests by seat token", () => {
    const { r, a, b } = profileGame();
    expect(finishedGame(null, r)).toBeNull();
    // Asha is X (first seat). Moves before the win aren't records; the winning one is.
    const prev = playUpToLast(r, a.id, b.id);
    expect(finishedGame(r, ok(act(r, a.id, { type: "place", cell: 0 }, ctx)))).toBeNull();
    const lastMove = ok(act(prev, a.id, { type: "place", cell: 2 }, ctx));
    expect(lastMove.status).toBe("over");
    expect(finishedGame(prev, lastMove)).toEqual({
      gameId: "tictactoe",
      roomCode: "ABCD",
      seats: 2,
      bots: 0,
      botLevel: null,
      players: [{ profileId: "pa", won: true, score: null }],
      guests: [{ token: b.token, won: false, score: null }],
    });
    // Anything after (a rematch from "over") isn't another record.
    expect(finishedGame(lastMove, ok(rematch(lastMove, a.id, ctx)))).toBeNull();
  });

  it("a guests-only game is kept for the guests, so a profile made later can claim it", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const prev = playUpToLast(r, ids[0] as string, ids[1] as string);
    const over = ok(act(prev, ids[0] as string, { type: "place", cell: 2 }, ctx));
    expect(over.status).toBe("over");
    const tokens = over.players.map((p) => p.token);
    expect(finishedGame(prev, over)).toMatchObject({
      players: [],
      guests: [
        { token: tokens[0], won: true },
        { token: tokens[1], won: false },
      ],
    });
  });

  it("counts computers at the table and their level, without recording them", () => {
    const { r, a, b } = profileGame();
    const prev = playUpToLast(r, a.id, b.id);
    const over = ok(act(prev, a.id, { type: "place", cell: 2 }, ctx));
    // Pretend Ravi's seat was a computer (tic-tac-toe has none of its own).
    const withBot = (x: RoomState): RoomState => ({
      ...x,
      botLevel: "hard",
      players: x.players.map((p) => (p.id === b.id ? { ...p, bot: true as const } : p)),
    });
    expect(finishedGame(withBot(prev), withBot(over))).toMatchObject({
      seats: 2,
      bots: 1,
      botLevel: "hard",
      players: [{ profileId: "pa", won: true }],
    });
  });
});

/** Tic-tac-toe one move from X (first seat) winning on the top row. */
function playUpToLast(r: RoomState, x: string, o: string): RoomState {
  for (const [by, cell] of [
    [x, 0],
    [o, 3],
    [x, 1],
    [o, 4],
  ] as const) {
    r = ok(act(r, by, { type: "place", cell }, ctx));
  }
  return r;
}

describe("a game whose code throws", () => {
  afterEach(() => vi.restoreAllMocks());
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

  it("leaves the room as it was and answers INTERNAL (apply, validate, setup)", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const a = ids[0] as string;
    const r = ok(start(room, a, "tictactoe", ctx));
    const before = structuredClone(r);
    quiet();
    const boom = () => {
      throw new Error("game bug");
    };

    const applySpy = vi.spyOn(games.tictactoe, "apply").mockImplementation(boom);
    const out = act(r, a, { type: "place", cell: 0 }, ctx);
    expect(isError(out) && out.error).toBe("INTERNAL");
    applySpy.mockRestore();

    vi.spyOn(games.tictactoe, "validate").mockImplementation(boom);
    expect(isError(act(r, a, { type: "place", cell: 0 }, ctx))).toBe(true);

    vi.spyOn(games.qwixx, "setup").mockImplementation(boom);
    const lobby = roomWith(["Asha", "Ravi"]);
    const started = start(lobby.room, lobby.ids[0] as string, "qwixx", ctx);
    expect(isError(started) && started.error).toBe("INTERNAL");

    expect(r).toEqual(before);
  });

  it("a throwing skipAction skips nobody instead of crashing", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const [a, b] = ids as [string, string];
    let r = ok(start(room, a, "qwixx", ctx));
    r = ok(act(r, a, { type: "roll" }, ctx));
    r = setConnected(r, b, false);
    quiet();
    vi.spyOn(games.qwixx, "skipAction").mockImplementation(() => {
      throw new Error("skip bug");
    });
    const out = skip(r, a, ctx);
    expect(isError(out) && out.error).toBe("NOTHING_TO_SKIP");
  });
});

describe("handle (the DO's dispatch)", () => {
  const deps = { ctx: () => ctx, newIdentity: ident };

  it("routes each message to its room function", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const [a, b] = ids as [string, string];
    let r = ok(handle(room, a, { type: "addBot" }, deps));
    expect(r.players.filter((p) => p.bot)).toHaveLength(1);
    const bot = r.players.find((p) => p.bot)?.id as string;
    r = ok(handle(r, a, { type: "removeBot", playerId: bot }, deps));
    r = ok(handle(r, a, { type: "setBotLevel", level: "hard" }, deps));
    expect(r.botLevel).toBe("hard");
    r = ok(handle(r, b, { type: "setPace", fast: true }, deps));
    r = ok(handle(r, a, { type: "start", gameId: "tictactoe" }, deps));
    expect(r.status).toBe("playing");
    r = ok(handle(r, a, { type: "action", action: { type: "place", cell: 0 } }, deps));
    expect(stateFor(r, a).activePlayers).toEqual([b]);
  });

  it("returns the same room object when nothing changed", () => {
    const { room, ids } = roomWith(["Asha"]);
    const out = handle(room, ids[0] as string, { type: "setPace", fast: false }, deps);
    expect(!isError(out) && out.room).toBe(room);
  });

  it("passes errors through for the sender", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const out = handle(room, ids[1] as string, { type: "start", gameId: "tictactoe" }, deps);
    expect(isError(out) && out.error).toBe("NOT_HOST");
    const skipped = handle(room, ids[0] as string, { type: "skip" }, deps);
    expect(isError(skipped) && skipped.error).toBe("NOT_PLAYING");
  });
});

describe("loadRoom (rooms saved by an earlier deploy)", () => {
  it("returns null when nothing was saved", () => {
    expect(loadRoom(undefined)).toBeNull();
  });

  it("fills in what a version-0 room didn't have", () => {
    const { room } = roomWith(["Asha"]);
    const { v: _v, spectators: _s, chat: _c, botLevel: _b, ...old } = room;
    const loaded = loadRoom(old);
    expect(loaded).toEqual({
      ...room,
      v: ROOM_VERSION,
      spectators: [],
      chat: [],
      botLevel: "medium",
    });
  });

  it("keeps a game whose rules haven't changed", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    expect(loadRoom(structuredClone(r))).toEqual(r);
  });

  it("sends the room back to the lobby when the game's state version moved on", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const saved = {
      ...r,
      game: { ...(r.game as NonNullable<RoomState["game"]>), stateVersion: 7 },
    };
    const loaded = loadRoom(saved) as RoomState;
    expect(loaded.status).toBe("lobby");
    expect(loaded.game).toBeUndefined();
    expect(loaded.players).toEqual(r.players);
    expect(loaded.seq).toBeGreaterThan(r.seq);
    expect(isError(start(loaded, ids[0] as string, "tictactoe", ctx))).toBe(false);
  });

  it("sends the room back to the lobby when its game no longer exists", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const saved = { ...r, game: { ...(r.game as NonNullable<RoomState["game"]>), id: "chess" } };
    expect(loadRoom(saved)?.status).toBe("lobby");
  });

  it("sends the game back to the lobby when a newer deploy saved the room", () => {
    const { room, ids } = roomWith(["Asha", "Ravi"]);
    const r = ok(start(room, ids[0] as string, "tictactoe", ctx));
    const loaded = loadRoom({ ...r, v: ROOM_VERSION + 1 }) as RoomState;
    expect(loaded.status).toBe("lobby");
    expect(loaded.v).toBe(ROOM_VERSION);
  });
});
