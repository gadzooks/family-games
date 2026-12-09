import { describe, expect, it } from "vitest";
import { playNowSeats, soloSeats } from "./play-intent";

describe("playNowSeats", () => {
  it("alone, fills a solo table, as Play now on the home page does", () => {
    expect(playNowSeats("mendicot", 1)).toBe(4);
    expect(playNowSeats("qwixx", 1)).toBe(soloSeats("qwixx"));
    expect(playNowSeats("fivethreetwo", 1)).toBe(3);
  });

  it("with family here, adds only the computers the game needs", () => {
    expect(playNowSeats("qwixx", 2)).toBe(2); // starts as is
    expect(playNowSeats("mendicot", 2)).toBe(4); // two computers join
    expect(playNowSeats("fivethreetwo", 3)).toBe(3);
  });

  it("skips counts the game can't seat", () => {
    expect(playNowSeats("connectfive", 5)).toBe(6); // 2–4 or 6: one computer joins
  });

  it("is null when the game can't seat everyone, or can't have computers", () => {
    expect(playNowSeats("fivethreetwo", 4)).toBeNull();
    expect(playNowSeats("tictactoe", 1)).toBeNull();
    expect(playNowSeats("tictactoe", 2)).toBe(2);
    expect(playNowSeats("nope", 2)).toBeNull();
  });
});
