// The Connect 5 "How to play" walkthrough: one short card per rule, with tiny looping demos
// on a strip of spaces printed like the real board. No game state, no server.

import { useFrames } from "../../hooks/use-frames";
import { CardFace, isRed, rankLabel, SUIT_GLYPH, suitOf } from "../shared/cards";
import type { RuleStep } from "../types";
import { PokerChip } from "./poker-chip";

const BLUE = "var(--color-lake)";
const PINK = "var(--color-berry)";

/** One printed board space (or a free corner), with a poker chip on it if `chip`. */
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
      className={`relative size-11 font-sans leading-none transition keep-light bg-white ${glow ? "ring-3 ring-sun ring-inset" : ""} ${
        suit && isRed(suit) ? "text-card-red" : "text-ink"
      }`}
    >
      {glow && <span className="absolute inset-0 bg-sun/35" />}
      {card && suit ? (
        <>
          <span className="absolute top-1 left-1 text-sm font-medium">{rankLabel(card)}</span>
          <span className="absolute right-1 bottom-0.5 text-base">{SUIT_GLYPH[suit]}</span>
        </>
      ) : (
        <PokerChip className="absolute inset-[16%] text-ink/35" />
      )}
      {chip && (
        <span
          className="absolute inset-[9%] rounded-full shadow ring-1 ring-black/40 motion-safe:animate-banner-pop"
          style={{ background: chip }}
        >
          <PokerChip className="size-full text-white/85" />
        </span>
      )}
    </span>
  );
}

/** A strip of printed spaces on thin black grid lines, with an optional line drawn through. */
function Strip({ children, line }: { children: React.ReactNode; line?: string }) {
  return (
    <div className="keep-light relative flex gap-px border border-ink bg-ink">
      {children}
      {line && (
        <span
          className="pointer-events-none absolute inset-x-5 top-1/2 h-2 -translate-y-1/2 rounded-full ring-2 ring-ink motion-safe:animate-banner-pop"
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
        Every card is on the board <strong>twice</strong>. Tap a card in your hand: its spaces glow.
        Tap one to put your chip there. Then you draw a new card.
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
