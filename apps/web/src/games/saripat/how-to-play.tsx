// The Saripat "How to play" walkthrough: one short card per rule, with tiny looping demos
// on a strip of the same cloth squares as the real board. No game state, no server.

import type { CSSProperties } from "react";
import { useFrames } from "../../hooks/use-frames";
import { Die } from "../qwixx/dice";
import type { RuleStep } from "../types";

const HUE: Record<string, string> = {
  blue: "var(--color-lake)",
  pink: "var(--color-berry)",
};

function Token({ color, at, lift = false }: { color: string; at: number; lift?: boolean }) {
  // `at` counts squares along the strip (each 2.5rem wide, with a 0.25rem gap).
  const style: CSSProperties = {
    left: `calc(${at} * 2.75rem + 0.45rem)`,
    background: `radial-gradient(circle at 35% 30%, rgb(255 255 255 / 0.55), transparent 45%), ${HUE[color]}`,
    translate: lift ? "0 -2.6rem" : undefined,
  };
  return (
    <span
      className="absolute top-[0.45rem] size-[1.6rem] rounded-full shadow-[0_2px_0_rgb(0_0_0/0.35)] ring-1 ring-black/30 transition-[left,translate] duration-500 ease-out"
      style={style}
    />
  );
}

/** A row of cloth squares; `safe` lists which ones carry a ✕. */
function Strip({
  squares,
  safe = [],
  last,
  children,
}: {
  squares: number;
  safe?: number[];
  last?: "home";
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-gradient-to-br from-madder to-madder-dark p-2">
      <div className="relative flex gap-1">
        {Array.from({ length: squares }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed squares.
            key={i}
            className={`flex size-[2.5rem] items-center justify-center rounded-md ${
              last === "home" && i === squares - 1
                ? "bg-[conic-gradient(from_45deg,var(--color-berry)_0_25%,var(--color-lake)_0_50%,var(--color-sun)_0_75%,var(--color-leaf)_0_100%)]"
                : "bg-ivory"
            }`}
          >
            {safe.includes(i) && <span className="font-black text-madder">✕</span>}
          </span>
        ))}
        {children}
      </div>
    </div>
  );
}

const ENTER = [1200, 1600, 1800];
/** A double six brings a waiting token onto the first square. */
function EnterDemo() {
  const { frame, loop } = useFrames(ENTER);
  return (
    <div className="flex items-center gap-3">
      <div className="flex gap-1.5">
        <Die value={frame ? 6 : null} rollId={loop} />
        <Die value={frame ? 6 : null} rollId={loop} />
      </div>
      <Strip squares={3}>{frame === 2 && <Token color="blue" at={0} />}</Strip>
    </div>
  );
}

const TWO_DICE = [1200, 1300, 1300, 1600];
/** Roll 2 and 3: one token goes 2, then the same one goes 3 more. */
function DiceDemo() {
  const { frame, loop } = useFrames(TWO_DICE);
  const at = frame < 2 ? 0 : frame === 2 ? 2 : 5;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex gap-1.5">
        <span className={frame >= 2 ? "opacity-35" : ""}>
          <Die value={frame ? 2 : null} rollId={loop} />
        </span>
        <span className={frame >= 3 ? "opacity-35" : ""}>
          <Die value={frame ? 3 : null} rollId={loop} />
        </span>
      </div>
      <Strip squares={6}>
        <Token color="blue" at={at} />
      </Strip>
    </div>
  );
}

const CAPTURE = [1300, 1100, 1800, 1500];
/** Landing on Ravi's token sends it back to start again; on a ✕ it would have been safe. */
function CaptureDemo() {
  const { frame } = useFrames(CAPTURE);
  return (
    <div className="flex flex-col items-center gap-2 pt-10">
      <Strip squares={6} safe={[5]}>
        {frame < 2 && <Token color="pink" at={3} />}
        {frame === 2 && <Token color="pink" at={3} lift />}
        <Token color="blue" at={frame === 0 ? 0 : 3} />
      </Strip>
      <span className="text-sm font-bold">
        {frame < 2
          ? "Land on Ravi…"
          : frame === 2
            ? "…and send it back! 💥"
            : "On a ✕ it would have been safe"}
      </span>
    </div>
  );
}

const HOME_FRAMES = [1300, 1300, 2000];
/** Up the middle into the centre, with the exact count. */
function HomeDemo() {
  const { frame } = useFrames(HOME_FRAMES);
  return (
    <div className="flex flex-col items-center gap-2">
      <Strip squares={5} last="home">
        <Token color="blue" at={frame === 0 ? 0 : frame === 1 ? 2 : 4} />
      </Strip>
      <span className="text-sm font-bold">
        {frame === 2 ? "Home! 🏠" : frame === 1 ? "Needs exactly 2" : "Up your own column"}
      </span>
    </div>
  );
}

export const sariRules: RuleStep[] = [
  {
    title: "A race round the cross",
    body: (
      <>
        Each player has <strong>four tokens</strong>. Take them all the way round the board and up
        the middle of your own arm into the centre. The first to get <strong>all four home</strong>{" "}
        wins.
      </>
    ),
    Demo: HomeDemo,
  },
  {
    title: "Coming in",
    body: (
      <>
        Tokens wait in your corner. Roll a <strong>double six</strong> to bring one in. With{" "}
        <strong>Quick start</strong> (on unless the host turns it off) any 6 does it.
      </>
    ),
    Demo: EnterDemo,
  },
  {
    title: "Two dice, two moves",
    body: "Tap Roll. Each die moves a token on its own: the same token twice, or two different ones. Tokens that can move glow; tap one. If both dice could move it, tap the die you want first. A die nobody can use is lost.",
    Demo: DiceDemo,
  },
  {
    title: "Capture",
    body: (
      <>
        Land on someone else's token and it goes back to their corner to start again. Squares marked{" "}
        <strong>✕</strong> are safe: nobody can be captured there. Your own tokens can share a
        square.
      </>
    ),
    Demo: CaptureDemo,
  },
  {
    title: "House rules",
    body: (
      <>
        The host can switch these on in the lobby. <strong>Must capture</strong>: a token can't go
        home until it has captured someone, so it keeps going round. <strong>Partners</strong> (4
        players): opposite players are a team, and when your tokens are home you move your
        partner's.
      </>
    ),
  },
];
