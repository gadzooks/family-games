import type { CSSProperties, ReactNode } from "react";
import { Die } from "./qwixx/dice";
import { CardFace } from "./shared/cards";

// Little pictures of each game, drawn with the same card faces and dice the games use.
// Shown on the home page collage and on the room's game panels. Decorative only.

/** Background per game: the felt for card games, the score-sheet colours for Qwixx. */
export const GAME_BG: Record<string, string> = {
  badamsaat: "bg-gradient-to-br from-felt to-felt-dark",
  fivethreetwo: "bg-gradient-to-br from-lake to-[#1d4f78]",
  mendicot: "bg-gradient-to-br from-berry to-[#8f2343]",
  qwixx: "bg-gradient-to-br from-sun to-[#e08a1c]",
  saripat: "bg-gradient-to-br from-madder to-madder-dark",
  tictactoe: "bg-gradient-to-br from-paper to-[#efe4cc]",
};

/** A fan of cards, centred, each tilted a little more than the last. */
function Fan({ cards, spread = 14 }: { cards: string[]; spread?: number }) {
  const mid = (cards.length - 1) / 2;
  return (
    <div className="relative h-[4.75rem] w-full">
      {cards.map((card, i) => {
        const k = i - mid;
        const style: CSSProperties = {
          left: `calc(50% + ${k * 1.6}rem - 1.625rem)`,
          transform: `translateY(${Math.abs(k) * 4}px) rotate(${k * spread}deg)`,
          transformOrigin: "50% 100%",
        };
        return (
          <span key={card} className="absolute top-0" style={style}>
            <CardFace card={card} />
          </span>
        );
      })}
    </div>
  );
}

function TicTacToeArt() {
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
          {m}
        </span>
      ))}
    </div>
  );
}

function QwixxArt() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <Die value={5} />
      <Die value={2} />
      <Die value={6} color="red" />
      <Die value={3} color="green" />
    </div>
  );
}

/** A little cloth cross with a few tokens on it. */
function SaripatArt() {
  const arm = "absolute rounded-[3px] bg-ivory";
  const token = (top: string, left: string, color: string) => (
    <span
      className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow ring-1 ring-black/30"
      style={{
        top,
        left,
        background: `radial-gradient(circle at 35% 30%, #fff8 0 30%, transparent 46%), ${color}`,
      }}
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

const ART: Record<string, () => ReactNode> = {
  badamsaat: () => <Fan cards={["S7", "H7", "D7", "C7"]} />,
  fivethreetwo: () => <Fan cards={["H5", "S3", "D2"]} spread={16} />,
  mendicot: () => <Fan cards={["C10", "H10", "S10", "D10"]} />,
  qwixx: QwixxArt,
  saripat: SaripatArt,
  tictactoe: TicTacToeArt,
};

/** The picture for `gameId` on its coloured background, filling its box (`small`: shrunk). */
export function GameArt({
  gameId,
  className = "",
  small = false,
}: {
  gameId: string;
  className?: string;
  small?: boolean;
}) {
  const Art = ART[gameId];
  return (
    <div
      aria-hidden="true"
      className={`flex items-center justify-center overflow-hidden px-2 ${GAME_BG[gameId] ?? "bg-ink/10"} ${className}`}
    >
      {Art ? (
        <div className={`flex w-full shrink-0 justify-center ${small ? "scale-[0.7]" : ""}`}>
          <Art />
        </div>
      ) : null}
    </div>
  );
}

/** One line about each game, under its name on a panel. */
export const GAME_BLURB: Record<string, string> = {
  badamsaat: "Build out from the 7s",
  fivethreetwo: "Make your trick target",
  mendicot: "Team up, capture the 10s",
  qwixx: "Roll, cross off, race",
  saripat: "Race round the cross",
  tictactoe: "Three in a row",
};
