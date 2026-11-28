// @fg/games — the only place the server learns about concrete games.
// M1 adds tictactoe here; M5 adds qwixx.
export const games = {} as const;
export type GameId = keyof typeof games;
