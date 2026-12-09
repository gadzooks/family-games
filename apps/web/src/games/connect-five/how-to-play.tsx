// The Connect 5 "How to play" walkthrough: one short card per rule, with tiny looping demos
// on a strip of the same little cards as the real board. No game state, no server.

import { useFrames } from "../../hooks/use-frames";
import { CardFace, isRed, rankLabel, SUIT_GLYPH, suitOf } from "../shared/cards";
import type { RuleStep } from "../types";

const BLUE = "var(--color-lake)";
const PINK = "var(--color-berry)";

/** One board space: a little card (or a free ★ corner), with a chip on it if `chip`. */
function Space({
  card,
  chip,
  glow = false,
}: {
  card: string | null;
  chip?: string;
  glow?: boolean;
}) {
  const suit = card ? suitOf(card) : null;
  return (
    <span
      className={`relative flex size-10 flex-col items-center justify-center rounded-md font-display text-sm leading-none font-black transition ${
        card ? "bg-white" : "bg-sun/90"
      } ${suit && isRed(suit) ? "text-card-red" : "text-ink"} ${glow ? "ring-3 ring-sun" : ""}`}
    >
      {card && suit ? (
        <>
          <span>{rankLabel(card)}</span>
          <span>{SUIT_GLYPH[suit]}</span>
        </>
      ) : (
        "★"
      )}
      {chip && (
        <span
          className="absolute inset-[10%] rounded-full shadow ring-1 ring-black/30 motion-safe:animate-banner-pop"
          style={{
            background: `radial-gradient(circle at 35% 30%, rgb(255 255 255 / 0.55), transparent 45%), ${chip}`,
          }}
        />
      )}
    </span>
  );
}

/** A strip of board spaces on the indigo board, with an optional line drawn through. */
function Strip({ children, line }: { children: React.ReactNode; line?: string }) {
  return (
    <div className="relative flex gap-1 rounded-xl bg-gradient-to-br from-c5-board to-c5-board-dark p-1.5">
      {children}
      {line && (
        <span
          className="pointer-events-none absolute inset-x-6 top-1/2 h-2 -translate-y-1/2 rounded-full ring-2 ring-white motion-safe:animate-banner-pop"
          style={{ background: line }}
        />
      )}
    </div>
  );
}

const PLAY = [1200, 1200, 1600];
/** Play 7♥: both 7♥ spaces glow, and a chip goes on one of them. */
function PlayDemo() {
  const { frame } = useFrames(PLAY);
  return (
    <div className="flex items-center gap-3">
      <CardFace card="H7" className={frame === 0 ? "" : "-translate-y-2 ring-3 ring-sun"} />
      <Strip>
        <Space card="H7" glow={frame === 1} chip={frame === 2 ? BLUE : undefined} />
        <Space card="S2" />
        <Space card="H7" glow={frame === 1} />
      </Strip>
    </div>
  );
}

const ROW = ["C4", "C5", "C6", "C7"];
const FIVE = [900, 700, 700, 700, 700, 1800];
/** Chips go down one by one; the corner counts as everyone's; the line is drawn. */
function FiveDemo() {
  const { frame } = useFrames(FIVE);
  return (
    <Strip line={frame === 5 ? BLUE : undefined}>
      <Space card={null} />
      {ROW.map((card, i) => (
        <Space key={card} card={card} chip={frame > i ? BLUE : undefined} />
      ))}
    </Strip>
  );
}

const JACKS = [1300, 1300, 1300, 1600];
/** A wild Jack covers any space; a one-eyed Jack lifts the other side's chip. */
function JacksDemo() {
  const { frame } = useFrames(JACKS);
  const wild = frame < 2;
  return (
    <div className="flex items-center gap-3">
      <CardFace card={wild ? "DJ" : "SJ"} className="-translate-y-1" />
      <Strip>
        <Space card="S9" chip={frame === 1 || frame >= 2 ? BLUE : undefined} glow={frame === 0} />
        <Space card="HQ" chip={frame === 3 ? undefined : PINK} glow={frame === 2} />
      </Strip>
    </div>
  );
}

export const connectFiveRules: RuleStep[] = [
  {
    title: "Cards to chips",
    body: (
      <>
        Every card is on the board <strong>twice</strong> (its twin is the space opposite). Tap a
        card in your hand: its spaces glow. Tap one to put your chip there. Then you draw a new
        card.
      </>
    ),
    Demo: PlayDemo,
  },
  {
    title: "Five in a row",
    body: (
      <>
        Five chips in a straight line, across, down or diagonal, make a <strong>line</strong>. The ★
        corners count for everyone. Two sides need <strong>2 lines</strong> to win (they may share
        one chip); three sides need just 1.
      </>
    ),
    Demo: FiveDemo,
  },
  {
    title: "The Jacks",
    body: (
      <>
        <strong>👀 J♦ J♣ are wild:</strong> put a chip on any open space.{" "}
        <strong>👁 J♥ J♠ lift</strong> another side's chip off the board, but not one in a finished
        line.
      </>
    ),
    Demo: JacksDemo,
  },
  {
    title: "Teams and dead cards",
    body: (
      <>
        With 4 or 6 players you play in teams of 2, seated so turns alternate; partners share a
        colour. A card whose two spaces are both taken is <strong>dead</strong> (✕): tap{" "}
        <strong>Swap it</strong> for a new card, once a turn, before you play.
      </>
    ),
  },
];
