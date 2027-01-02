import { describe, expect, it } from "vitest";
import { checkReady, notReady } from "./rounds";

describe("between rounds", () => {
  const s = { seats: ["a", "b", "c"], ready: ["b"] };

  it("waits for everyone who hasn't pressed ready, in seat order", () => {
    expect(notReady(s)).toEqual(["a", "c"]);
  });

  it("takes one ready press each, only between rounds", () => {
    expect(checkReady(s, true, "a")).toBeNull();
    expect(checkReady(s, true, "b")).toBe("Already ready");
    expect(checkReady(s, false, "a")).toBe("Not now");
  });
});
