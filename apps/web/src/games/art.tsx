import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from "react";
import { Die } from "./qwixx/dice";
import type { DieTiming } from "./qwixx/roll";
import { CardFace } from "./shared/cards";

// Little pictures of each game, drawn with the same card faces and dice the games use.
// Shown on the home page collage and on the room's game panels. Decorative only.
//
// `play` counts how often the picture has been asked to come alive (each hover of a tile
// on the home page): 0 sits still; each bump shuffles the cards, rolls the dice, and so on.
// Randomness here is fine: it's only a picture, not a game rule.

/** `list` in a new random order (never the same order, when there's more than one). */
function shuffled<T>(list: readonly T[]): T[] {
  for (;;) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    if (list.length < 2 || out.some((x, i) => x !== list[i])) return out;
  }
}

/** Background per game: the felt for card games, the score-sheet colours for Qwixx. */
export const GAME_BG: Record<string, string> = {
  badamsaat: "bg-gradient-to-br from-felt to-felt-dark",
  connectfive: "bg-gradient-to-br from-c5-board to-c5-board-dark",
  fivethreetwo: "bg-gradient-to-br from-lake to-[#1d4f78]",
  mendicot: "bg-gradient-to-br from-berry to-[#8f2343]",
  qwixx: "bg-gradient-to-br from-sun to-[#e08a1c]",
  saripat: "bg-gradient-to-br from-madder to-madder-dark",
  tictactoe: "bg-gradient-to-br from-paper to-[#efe4cc]",
};

/**
 * A fan of cards, centred, each tilted a little more than the last. Played, the cards
 * hop up and slide into a new order, like a quick shuffle.
 */
function Fan({ cards, spread = 14, play }: { cards: string[]; spread?: number; play: number }) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new order once per play.
  const order = useMemo(() => (play ? shuffled(cards) : cards), [play]);
  const mid = (cards.length - 1) / 2;
  return (
    <div className="relative h-[4.75rem] w-full">
      {cards.map((card) => {
        // Placed by its spot in the new order, but keyed by card, so each one slides there.
        const k = order.indexOf(card) - mid;
        const style: CSSProperties = {
          left: `calc(50% + ${k * 1.6}rem - 1.625rem)`,
          transform: `translateY(${Math.abs(k) * 4}px) rotate(${k * spread}deg)`,
          transformOrigin: "50% 100%",
          zIndex: order.indexOf(card),
        };
        return (
          <span
            key={card}
            className="absolute top-0 motion-safe:transition-[left,transform] motion-safe:duration-500 motion-safe:ease-[cubic-bezier(0.3,1.3,0.5,1)]"
            style={style}
          >
            <span
              key={play}
              className={`block ${play ? "motion-safe:animate-card-shuffle" : ""}`}
              style={{ animationDelay: `${(k + mid) * 50}ms` }}
            >
              <CardFace card={card} />
            </span>
          </span>
        );
      })}
    </div>
  );
}

function TicTacToeArt({ play }: ArtProps) {
  const marks = ["X", "O", "", "", "X", "O", "", "", "X"];
  return (
    <div className="grid size-20 grid-cols-3 gap-1 rounded-xl bg-ink/10 p-1">
      {marks.map((m, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed picture.
          key={i}
          className={`flex items-center justify-center rounded-md bg-white font-display text-lg font-black ${
            m === "X" ? "text-berry" : "text-lake"
          }`}
        >
          {/* Played, the marks stamp down again one by one, in the order they were made. */}
          <span
            key={play}
            className={play ? "motion-safe:animate-stamp" : ""}
            style={{ animationDelay: `${MARK_ORDER.indexOf(i) * 110}ms` }}
          >
            {m}
          </span>
        </span>
      ))}
    </div>
  );
}

/** The order the X's and O's went down in. */
const MARK_ORDER = [0, 1, 4, 5, 8];

/** How each picture die tumbles: like the real ones, a little staggered. */
const artRoll = (i: number, play: number): DieTiming => ({
  delayMs: i * 70,
  durationMs: 800,
  straggler: false,
  turnsX: 2,
  turnsY: play % 2 ? 1 : -1,
  tilt: [-6, 4, 8, -3][i] ?? 0,
  lift: 10 + (i % 2) * 6,
});

/** Played, the dice really roll, to new numbers. */
function QwixxArt({ play }: ArtProps) {
  const [values, setValues] = useState([5, 2, 6, 3]);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    if (!play) return;
    setValues((v) => v.map(() => 1 + Math.floor(Math.random() * 6)));
    setRolling(true);
    const t = setTimeout(() => setRolling(false), 1100);
    return () => clearTimeout(t);
  }, [play]);
  const colors = [undefined, undefined, "red", "green"] as const;
  return (
    <div className="grid grid-cols-2 place-items-center gap-1.5">
      {colors.map((color, i) => (
        <Die
          // biome-ignore lint/suspicious/noArrayIndexKey: four fixed dice.
          key={i}
          value={values[i] ?? 1}
          color={color}
          rollId={play}
          rolling={rolling}
          timing={play ? artRoll(i, play) : undefined}
        />
      ))}
    </div>
  );
}

/** A little cloth cross with a few tokens on it. Played, the tokens hop one by one. */
function SaripatArt({ play }: ArtProps) {
  const arm = "absolute rounded-[3px] bg-ivory";
  let n = 0;
  const token = (top: string, left: string, color: string) => (
    <span
      key={`${color}-${play}`}
      className={`absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow ring-1 ring-black/30 ${
        play ? "motion-safe:animate-dice-hop" : ""
      }`}
      style={
        {
          top,
          left,
          background: `radial-gradient(circle at 35% 30%, #fff8 0 30%, transparent 46%), ${color}`,
          "--lift": "9px",
          animationDelay: `${n++ * 120}ms`,
        } as CSSProperties
      }
    />
  );
  return (
    <div className="relative size-[5.5rem] rotate-6">
      <span className={`${arm} inset-x-[36%] inset-y-0`} />
      <span className={`${arm} inset-x-0 inset-y-[36%]`} />
      <span
        className="absolute inset-[36%] rounded-[2px]"
        style={{
          background:
            "conic-gradient(from 45deg, var(--color-berry) 0 25%, var(--color-lake) 0 50%, var(--color-sun) 0 75%, var(--color-leaf) 0 100%)",
        }}
      />
      {token("14%", "42%", "var(--color-lake)")}
      {token("58%", "86%", "var(--color-berry)")}
      {token("82%", "58%", "var(--color-leaf)")}
      {token("40%", "12%", "var(--color-sun)")}
    </div>
  );
}

/**
 * A corner of the Connect 5 board: little cards in a grid, a diagonal of chips four long.
 * Played, the fifth chip drops in and the line is drawn.
 */
function ConnectFiveArt({ play }: ArtProps) {
  const cards = [
    "S4",
    "H9",
    "C2",
    "DK",
    "H3",
    "S10",
    "DQ",
    "C7",
    "H5",
    "SA",
    "D6",
    "C9",
    "S8",
    "HK",
    "D2",
    "CQ",
  ];
  // Chips on the diagonal (cells 0, 5, 10, 15), plus one of the other colour.
  const chips: Record<number, string> = {
    0: "var(--color-lake)",
    5: "var(--color-lake)",
    10: "var(--color-lake)",
    6: "var(--color-berry)",
  };
  const done = play > 0;
  return (
    <div className="relative grid size-[5.5rem] -rotate-6 grid-cols-4 gap-0.5 rounded-lg bg-c5-board-dark p-1 shadow">
      {cards.map((card, i) => {
        const chip = chips[i] ?? (i === 15 && done ? "var(--color-lake)" : null);
        return (
          <span
            key={card}
            className={`relative flex items-center justify-center rounded-[3px] bg-white font-display text-[0.55rem] font-black leading-none ${
              card[0] === "H" || card[0] === "D" ? "text-card-red" : "text-ink"
            }`}
          >
            {card.slice(1)}
            {chip && (
              <span
                key={i === 15 ? play : undefined}
                className={`absolute inset-[8%] rounded-full ring-1 ring-black/30 ${
                  i === 15 ? "motion-safe:animate-banner-pop" : ""
                }`}
                style={{
                  background: `radial-gradient(circle at 35% 30%, #fff8 0 30%, transparent 46%), ${chip}`,
                }}
              />
            )}
          </span>
        );
      })}
      {done && (
        <svg viewBox="0 0 4 4" className="pointer-events-none absolute inset-1" aria-hidden="true">
          <line
            x1="0.5"
            y1="0.5"
            x2="3.5"
            y2="3.5"
            stroke="white"
            strokeWidth="0.3"
            strokeLinecap="round"
          />
          <line
            x1="0.5"
            y1="0.5"
            x2="3.5"
            y2="3.5"
            stroke="var(--color-lake)"
            strokeWidth="0.16"
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
}

type ArtProps = { play: number };

const ART: Record<string, (props: ArtProps) => ReactNode> = {
  connectfive: ConnectFiveArt,
  badamsaat: ({ play }) => <Fan cards={["S7", "H7", "D7", "C7"]} play={play} />,
  fivethreetwo: ({ play }) => <Fan cards={["H5", "S3", "D2"]} spread={16} play={play} />,
  mendicot: ({ play }) => <Fan cards={["C10", "H10", "S10", "D10"]} play={play} />,
  qwixx: QwixxArt,
  saripat: SaripatArt,
  tictactoe: TicTacToeArt,
};

/**
 * The picture for `gameId` on its coloured background, filling its box (`small`: shrunk).
 * Bump `play` to make it come alive once (cards shuffle, dice roll…).
 */
export function GameArt({
  gameId,
  className = "",
  small = false,
  play = 0,
}: {
  gameId: string;
  className?: string;
  small?: boolean;
  play?: number;
}) {
  const Art = ART[gameId];
  return (
    <div
      aria-hidden="true"
      className={`flex items-center justify-center overflow-hidden px-2 ${GAME_BG[gameId] ?? "bg-ink/10"} ${className}`}
    >
      {Art ? (
        <div className={`flex w-full shrink-0 justify-center ${small ? "scale-[0.7]" : ""}`}>
          <Art play={play} />
        </div>
      ) : null}
    </div>
  );
}

/** One line about each game, under its name on a panel. */
export const GAME_BLURB: Record<string, string> = {
  connectfive: "Cards to chips, five in a row",
  badamsaat: "Build out from the 7s",
  fivethreetwo: "Make your trick target",
  mendicot: "Team up, capture the 10s",
  qwixx: "Roll, cross off, race",
  saripat: "Race round the cross",
  tictactoe: "Three in a row",
};
