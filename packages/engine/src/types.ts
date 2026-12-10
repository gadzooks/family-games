import type { ZodType } from "zod";

export type PlayerId = string;

/** How well computer players play. One level applies to every bot in a room. */
export const BOT_LEVELS = ["easy", "medium", "hard"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

/**
 * Everything impure a game may need, passed in by the caller.
 * Game code must never call Math.random / Date.now itself — that keeps rules
 * deterministic and testable, and lets the server own randomness.
 */
export interface GameCtx {
  /** Uniform float in [0, 1). Server supplies crypto-backed RNG; tests supply a seeded one. */
  random(): number;
  /** Epoch ms. */
  now: number;
}

export interface GameResult {
  over: boolean;
  /** Final ranking or winners, present when over. Empty on a draw with no winner. */
  winners?: PlayerId[];
  scores?: Record<PlayerId, number>;
}

export interface GameDefinition<State, Action, View = State, Options = unknown> {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  /**
   * Optional. The only table sizes this game can be played with, when not every count from
   * minPlayers to maxPlayers works (Connect 5: 2, 3, 4 or 6 — five can't split into teams).
   */
  playerCounts?: readonly number[];
  /**
   * True when viewFor() returns the same thing for every player (nothing hidden).
   * Clients may then show the game from any player's perspective ("view as").
   */
  openInformation?: boolean;
  /**
   * False when nobody may watch this game without a seat (hidden hands that a watcher
   * could relay over the phone). While such a game is playing, the room refuses new
   * spectators and sends existing ones no view. Defaults to true.
   */
  allowSpectators?: boolean;

  /**
   * Optional. Zod schema for this game's options (house rules chosen in the lobby). The
   * room parses the `start` message's `options` with it and passes the result to setup();
   * games without one never see options. Give every field a default so `{}` parses.
   */
  optionsSchema?: ZodType<Options>;

  setup(players: PlayerId[], ctx: GameCtx, options?: Options): State;

  /** Players allowed to act right now (may be several — Qwixx white-sum phase). */
  activePlayers(state: State): PlayerId[];

  /** null if legal, otherwise a human-readable reason. Must be pure. */
  validate(state: State, action: Action, by: PlayerId): string | null;

  /** Pure reducer. Only called after validate() returned null. Must not mutate `state`. */
  apply(state: State, action: Action, by: PlayerId, ctx: GameCtx): State;

  /** What a given player is allowed to see (hide secret info here). */
  viewFor(state: State, player: PlayerId): View;

  result(state: State): GameResult;

  /**
   * Optional. The action to take on behalf of `player` when they've gone offline and the
   * host chooses to skip them (e.g. Qwixx: pass). null if there's nothing sensible to do.
   * Games without it can't be unblocked this way.
   */
  skipAction?(state: State, player: PlayerId): Action | null;

  /**
   * Optional. The move a computer player makes right now, or null if it has nothing to do.
   * Must be pure; any randomness comes from `ctx.random`. Games without it can't seat bots.
   * The returned action still goes through validate() like any human's.
   */
  bot?(state: State, player: PlayerId, level: BotLevel, ctx: GameCtx): Action | null;

  /**
   * Optional pacing hint. Extra milliseconds a computer player waits after `prev` became
   * `next`, so people can take in what just happened (e.g. 5-3-2: a finished trick). Pure;
   * it changes only when bots move, never the rules.
   */
  botPauseMs?(prev: State, next: State): number;

  /**
   * Optional, for games played in rounds (hands, deals). A fresh deal of the round in
   * progress — same round number and dealer, earlier rounds' scores kept — or null when
   * there's no round in progress to redo (e.g. between rounds). The room offers it to a
   * solo player; games without it are restarted from setup() instead.
   */
  restartRound?(state: State, ctx: GameCtx): State | null;

  /**
   * Optional. Bump it when this game's saved State changes shape in a way the new rules
   * can't read. A game saved under another version (absent = 0) isn't played on after a
   * deploy: its room goes back to the lobby instead.
   */
  stateVersion?: number;

  /** Zod schema for this game's actions — server validates the shape before calling validate(). */
  actionSchema: ZodType<Action>;
}

/**
 * A game definition with its type parameters erased, for code that handles
 * "some game" without knowing which (the registry, the room layer).
 * Works because the members use method syntax, which TypeScript checks bivariantly.
 */
// biome-ignore lint/suspicious/noExplicitAny: type erasure is the point here.
export type AnyGameDefinition = GameDefinition<any, any, any, any>;
