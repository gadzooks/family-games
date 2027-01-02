import { useState } from "react";
import { Confetti } from "../confetti";
import { between, type IntroProps, ms, Stamp, useStep, vars } from "./parts";
import { seeded } from "./pick";

// Start-of-game shows that suit any game, tic-tac-toe included.

const PARTY = ["bg-q-red", "bg-sun", "bg-leaf", "bg-lake", "bg-cream"];

/** 3… 2… 1… and a rocket blasts off in a cloud of smoke. */
export function Rocket({ seed }: IntroProps) {
  const [puffs] = useState(() => {
    const random = seeded(seed);
    return Array.from({ length: 10 }, (_, i) => ({
      i,
      style: vars({
        "--x": `${between(random, -5, 5)}rem`,
        "--y": `${between(random, 0, 2)}rem`,
        opacity: 0,
        animation: `intro-puff ${ms(900)}ms ${ms(1400 + i * 45)}ms ease-out forwards`,
      }),
    }));
  });
  return (
    <div className="absolute inset-0">
      {[3, 2, 1].map((n, i) => (
        <span
          key={n}
          className="absolute inset-x-0 top-6 text-center font-display text-7xl font-black text-white"
          style={{ animation: `intro-count ${ms(450)}ms ${ms(i * 450)}ms ease-out both` }}
        >
          {n}
        </span>
      ))}
      {puffs.map((p) => (
        <span
          key={p.i}
          className="absolute bottom-2 left-[calc(50%-1rem)] size-8 rounded-full bg-cream/80"
          style={p.style}
        />
      ))}
      <span
        className="absolute bottom-4 left-[calc(50%-2.5rem)] text-[5rem] leading-none"
        style={{ animation: `intro-launch ${ms(1100)}ms ${ms(1300)}ms both` }}
      >
        <span className="block -rotate-45">🚀</span>
      </span>
    </div>
  );
}

const SYMBOLS = ["🎲", "🃏", "⭐", "🏆", "🍀", "🎯", "👑", "🔔"];
const WINNERS = ["🎉", "7️⃣", "🏆", "⭐", "👑"];

/** A slot machine: three reels spin and stop one by one on three of a kind. Jackpot! */
export function Slots({ seed }: IntroProps) {
  const [reels] = useState(() => {
    const random = seeded(seed);
    const win = WINNERS[Math.floor(random() * WINNERS.length)] as string;
    return [0, 1, 2].map((i) => {
      const spin = Array.from(
        { length: 14 + i * 4 },
        () => SYMBOLS[Math.floor(random() * SYMBOLS.length)] as string,
      );
      return { i, symbols: [...spin, win] };
    });
  });
  const party = useStep([ms(1800)]) > 0;
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="flex gap-2 rounded-3xl bg-berry p-3 shadow-2xl ring-4 ring-sun">
        {reels.map((r) => (
          <div key={r.i} className="h-16 w-16 overflow-hidden rounded-xl bg-cream shadow-inner">
            <div
              style={vars({
                "--n": r.symbols.length - 1,
                animation: `intro-reel ${ms(1000 + r.i * 350)}ms cubic-bezier(0.15, 0.6, 0.3, 1.04) both`,
              })}
            >
              {r.symbols.map((s, k) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: symbols repeat on a reel.
                  key={k}
                  className="flex h-16 items-center justify-center text-4xl"
                >
                  {s}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Stamp atMs={ms(1750)} className="top-[85%]! text-4xl">
        Jackpot!
      </Stamp>
      {party && <Confetti colors={PARTY} />}
    </div>
  );
}

/** Spotlights sweep the stage over a drumroll… ba-dum TSS! */
export function Spotlight(_: IntroProps) {
  const party = useStep([ms(1600)]) > 0;
  const beam = (side: "left" | "right") => (
    <span
      className={`absolute -bottom-8 h-[19rem] w-28 ${side === "left" ? "left-[8%]" : "right-[8%]"}`}
      style={vars({
        "--from": side === "left" ? "-35deg" : "35deg",
        "--to": side === "left" ? "22deg" : "-22deg",
        transformOrigin: "50% 100%",
        clipPath: "polygon(42% 100%, 58% 100%, 100% 0, 0 0)",
        background: "linear-gradient(to top, rgb(246 196 69 / 0.75), rgb(246 196 69 / 0.05))",
        animation: `intro-sweep ${ms(500)}ms ease-in-out 3 alternate both`,
      })}
    />
  );
  return (
    <div className="absolute inset-0">
      {beam("left")}
      {beam("right")}
      <span className="absolute inset-x-0 top-12 flex flex-col items-center gap-1">
        <span
          className="text-7xl"
          style={{ animation: `intro-drum ${ms(120)}ms ease-in-out 12 both` }}
          aria-hidden="true"
        >
          🥁
        </span>
        <span className="font-display text-xl font-bold text-cream/80 italic">drrrrrrr…</span>
      </span>
      <Stamp atMs={ms(1500)} className="top-[85%]! text-4xl">
        ba-dum TSS!
      </Stamp>
      {party && <Confetti colors={PARTY} />}
    </div>
  );
}
