import {
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { PokerChip } from "./connect-five/poker-chip";
import { Die } from "./qwixx/dice";
import type { DieTiming } from "./qwixx/roll";
import { CardFace, SUIT_GLYPH, suitOf } from "./shared/cards";

// Little pictures of each game, drawn with the same card faces and dice the games use.
// Shown on the home page collage and on the room's game panels. Decorative only.
//
// `play` counts how often the picture has been asked to come alive (each hover of a tile,
// see `useLivelyArt`): 0 sits still; each bump shuffles the cards, rolls the dice, and so on.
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
 * The top-left corner of the printed Connect 5 board: free corner, then a diagonal of
 * chips. Played, the last chip drops in and the line is drawn.
 */
function ConnectFiveArt({ play }: ArtProps) {
  const cards = [
    null,
    "D6",
    "D7",
    "D8",
    "D5",
    "H3",
    "H2",
    "S2",
    "D4",
    "H4",
    "DK",
    "DA",
    "D3",
    "H5",
    "DQ",
    "HQ",
  ];
  // Chips on the diagonal (the corner is free), plus one of the other colour.
  const chips: Record<number, string> = {
    5: "var(--color-lake)",
    10: "var(--color-lake)",
    6: "var(--color-berry)",
  };
  const done = play > 0;
  return (
    <div className="relative grid size-[5.5rem] -rotate-6 grid-cols-4 gap-px border border-ink bg-ink shadow-[0_0_0_4px_white,0_6px_12px_-4px_rgb(0_0_0/0.4)]">
      {cards.map((card, i) => {
        const chip = chips[i] ?? (i === 15 && done ? "var(--color-lake)" : null);
        return (
          <span
            key={card ?? "corner"}
            className={`relative bg-white font-sans text-[0.5rem] leading-none ${
              card?.[0] === "H" || card?.[0] === "D" ? "text-card-red" : "text-ink"
            }`}
          >
            {card ? (
              <>
                <span className="absolute top-0.5 left-0.5">{card.slice(1)}</span>
                <span className="absolute right-0.5 bottom-0">{SUIT_GLYPH[suitOf(card)]}</span>
              </>
            ) : (
              <PokerChip className="absolute inset-[16%] text-ink/35" />
            )}
            {chip && (
              <span
                key={i === 15 ? play : undefined}
                className={`absolute inset-[8%] rounded-full ring-1 ring-black/40 ${
                  i === 15 ? "motion-safe:animate-banner-pop" : ""
                }`}
                style={{ background: chip }}
              >
                <PokerChip className="size-full text-white/85" />
              </span>
            )}
          </span>
        );
      })}
      {done && (
        <svg viewBox="0 0 4 4" className="pointer-events-none absolute inset-0" aria-hidden="true">
          <line
            x1="0.5"
            y1="0.5"
            x2="3.5"
            y2="3.5"
            stroke="var(--color-ink)"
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
 * Game tiles whose pictures come alive: pointing a mouse at a tile (or tabbing to it)
 * shuffles its cards, rolls its dice, and so on. Spread `liven(id)` on the tile and pass
 * `play(id)` to its `GameArt`. Used wherever game tiles show: the home page and the
 * room's game list.
 */
export function useLivelyArt() {
  const [plays, setPlays] = useState<Record<string, number>>({});
  /** Bring `id`'s picture to life once more (stable, so effects can call it). */
  const bump = useCallback((id: string) => setPlays((p) => ({ ...p, [id]: (p[id] ?? 0) + 1 })), []);
  return {
    bump,
    play: (id: string) => plays[id] ?? 0,
    liven: (id: string) => ({
      // Mouse only: on a phone the tap itself is the action.
      onPointerEnter: (e: PointerEvent) => {
        if (e.pointerType === "mouse") bump(id);
      },
      // Keyboard focus only: a tap also focuses, and re-rendering the picture between
      // its press and release would swallow the click.
      onFocus: (e: FocusEvent<HTMLElement>) => {
        if (e.currentTarget.matches(":focus-visible")) bump(id);
      },
    }),
  };
}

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
