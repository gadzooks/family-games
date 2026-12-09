import { useState } from "react";
import { CardBack, CardFace, SUITS } from "../../games/shared/cards";
import { between, CARD, type IntroProps, ms, Stamp, someCard, useStep, vars } from "./parts";
import { seeded } from "./pick";

// Start-of-game shows for the card games. Every card sits in the middle of the stage
// (CENTER) and its keyframe path in index.css moves it from there.

/** Top-left corner that puts a card in the middle of the stage. */
const CENTER = "absolute left-[calc(50%-1.625rem)] top-[calc(50%-2.375rem)]";

/** Two halves of the deck riffle together into one pile, which gives a little hop. */
export function Riffle({ seed }: IntroProps) {
  const [cards] = useState(() => {
    const random = seeded(seed);
    return Array.from({ length: 16 }, (_, i) => {
      const left = i % 2 === 0;
      const inHalf = Math.floor(i / 2);
      return {
        i,
        style: vars({
          "--x": left ? "-4.75rem" : "4.75rem",
          "--y": `${-inHalf * 2}px`,
          "--r": `${left ? -12 : 12}deg`,
          "--sy": `${-i * 1.5}px`,
          zIndex: i,
          // Riffles aren't perfectly even: a little jitter in when each card falls.
          animation: `intro-riffle ${ms(240)}ms ${ms(300 + i * 65 + between(random, -20, 20))}ms ease-in both`,
        }),
      };
    });
  });
  return (
    <div
      className="absolute inset-0"
      style={{ animation: `intro-hop ${ms(450)}ms ${ms(1450)}ms ease-out both` }}
    >
      {cards.map((c) => (
        <span key={c.i} className={CENTER} style={c.style}>
          <CardBack className={CARD} />
        </span>
      ))}
    </div>
  );
}

/** A whole suit swings out into a fan and turns face up, card by card. */
export function Spread({ seed }: IntroProps) {
  const [suit] = useState(() => SUITS[Math.floor(seeded(seed)() * 4)] ?? "H");
  const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  return (
    <div className="absolute inset-0 translate-y-4">
      {ranks.map((rank, i) => (
        <span
          key={rank}
          className={CENTER}
          style={vars({
            "--r": `${(i - 6) * 11}deg`,
            transformOrigin: "50% 170%",
            perspective: "40rem",
            zIndex: i,
            animation: `intro-fan ${ms(500)}ms ${ms(200 + i * 35)}ms cubic-bezier(0.2, 1.3, 0.4, 1) both`,
          })}
        >
          <span
            className={`relative block ${CARD}`}
            style={{
              transformStyle: "preserve-3d",
              animation: `intro-flip ${ms(450)}ms ${ms(800 + i * 60)}ms ease-out both`,
            }}
          >
            <span className="absolute inset-0" style={{ backfaceVisibility: "hidden" }}>
              <CardFace card={`${suit}${rank}`} />
            </span>
            <span
              className="absolute inset-0"
              style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
            >
              <CardBack className={CARD} />
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

// Shell game: the prize shows, turns down, the three cards swap about, and it's revealed.
const SHELL_TIMES = [500, 700, 850, 1000, 1150, 1300, 1450, 1650].map(ms);
const SWAPS = SHELL_TIMES.length - 2;

/** Three cards, one of them the 7♥ (or A♠): keep your eye on it… */
export function Shell({ seed }: IntroProps) {
  const [plan] = useState(() => {
    const random = seeded(seed);
    // orders[n][card] = the slot (0–2) that card is in after n swaps.
    const orders = [[0, 1, 2]];
    for (let n = 0; n < SWAPS; n++) {
      const next = [...(orders.at(-1) as number[])];
      const a = Math.floor(random() * 3);
      const b = (a + 1 + Math.floor(random() * 2)) % 3;
      [next[a], next[b]] = [next[b] as number, next[a] as number];
      orders.push(next);
    }
    return { orders, prize: random() < 0.5 ? "H7" : "SA" };
  });
  const step = useStep(SHELL_TIMES);
  const order = plan.orders[Math.min(Math.max(step - 1, 0), SWAPS)] as number[];
  const reveal = step === SHELL_TIMES.length;
  return (
    <div className="absolute inset-0">
      {[0, 1, 2].map((k) => {
        const prize = k === 1;
        const faceUp = prize && (step === 0 || reveal);
        return (
          <span
            key={k}
            className="absolute top-[calc(50%-2.375rem)] transition-[left] ease-in-out"
            style={{
              transitionDuration: `${ms(150)}ms`,
              left: `calc(50% + ${((order[k] ?? 0) - 1) * 5.5}rem - 1.625rem)`,
              perspective: "40rem",
            }}
          >
            <span
              className={`relative block ${CARD} transition-transform ${
                reveal && prize ? "scale-125" : ""
              }`}
              style={{
                transitionDuration: `${ms(300)}ms`,
                transformStyle: "preserve-3d",
                transform: faceUp ? "rotateY(0deg)" : "rotateY(180deg)",
              }}
            >
              <span className="absolute inset-0" style={{ backfaceVisibility: "hidden" }}>
                <CardFace card={prize ? plan.prize : "C2"} />
              </span>
              <span
                className="absolute inset-0"
                style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
              >
                <CardBack className={CARD} />
              </span>
            </span>
          </span>
        );
      })}
      <Stamp atMs={ms(1750)} className="top-[85%]! text-4xl">
        Ta-da!
      </Stamp>
    </div>
  );
}

/** Cards burst out of the middle, spinning, then fly off to the four sides as if dealt. */
export function Fountain({ seed }: IntroProps) {
  const [cards] = useState(() => {
    const random = seeded(seed);
    const sides = [
      ["0rem", "-16rem"],
      ["14rem", "0rem"],
      ["0rem", "16rem"],
      ["-14rem", "0rem"],
    ] as const;
    return Array.from({ length: 18 }, (_, i) => {
      const angle = (i / 18) * Math.PI * 2 + between(random, -0.2, 0.2);
      const [x2, y2] = sides[i % 4] as readonly [string, string];
      return {
        i,
        card: someCard(random),
        style: vars({
          "--x": `${Math.cos(angle) * between(random, 5.5, 8.5)}rem`,
          "--y": `${Math.sin(angle) * between(random, 3.5, 5.5)}rem`,
          "--r": `${between(random, -200, 200)}deg`,
          "--x2": x2,
          "--y2": y2,
          "--r2": `${between(random, -400, 400)}deg`,
          animation: `intro-fountain ${ms(1700)}ms ${ms(i * 30)}ms cubic-bezier(0.2, 0.9, 0.4, 1) both`,
        }),
      };
    });
  });
  return (
    <div className="absolute inset-0">
      {cards.map((c) => (
        <span key={c.i} className={CENTER} style={c.style}>
          <CardFace card={c.card} />
        </span>
      ))}
    </div>
  );
}

/** A whirlwind of cards spirals into the middle and lands as one deck. */
export function Tornado({ seed }: IntroProps) {
  const [cards] = useState(() => {
    const random = seeded(seed);
    return Array.from({ length: 16 }, (_, i) => ({
      i,
      card: i % 2 ? someCard(random) : null,
      arm: vars({
        "--a": `${i * 22.5}deg`,
        animation: `intro-orbit ${ms(1700)}ms cubic-bezier(0.5, 0, 0.8, 0.6) both`,
      }),
      style: vars({
        "--rad": `${between(random, 6, 9)}rem`,
        animation: `intro-spiral ${ms(1700)}ms ease-in both`,
      }),
    }));
  });
  return (
    <div className="absolute inset-0">
      {cards.map((c) => (
        <span key={c.i} className="absolute top-1/2 left-1/2 size-0" style={c.arm}>
          <span className="absolute -top-[2.375rem] -left-[1.625rem]" style={c.style}>
            {c.card ? <CardFace card={c.card} /> : <CardBack className={CARD} />}
          </span>
        </span>
      ))}
      <span
        className={CENTER}
        style={{
          animation: `intro-stamp ${ms(380)}ms ${ms(1650)}ms cubic-bezier(0.3, 1.5, 0.5, 1) both`,
        }}
      >
        <CardBack className={`${CARD} shadow-xl`} />
      </span>
    </div>
  );
}

// House of cards, built bottom row first: leaning pairs, with flat cards laid across them.
// [x, bottom] in rem from the bottom middle of the stage, and how the card leans.
const HOUSE: readonly [x: number, bottom: number, rotate: number][] = [
  [-5.7, 0, 16],
  [-4.3, 0, -16],
  [-0.7, 0, 16],
  [0.7, 0, -16],
  [4.3, 0, 16],
  [5.7, 0, -16],
  [-2.5, 2.5, 90],
  [2.5, 2.5, 90],
  [-3.2, 3.3, 16],
  [-1.8, 3.3, -16],
  [1.8, 3.3, 16],
  [3.2, 3.3, -16],
  [0, 5.8, 90],
  [-0.7, 6.6, 16],
  [0.7, 6.6, -16],
];

/** A little house of cards goes up… and falls down. */
export function House({ seed }: IntroProps) {
  const [falls] = useState(() => {
    const random = seeded(seed);
    return HOUSE.map(() => ({
      fx: `${between(random, -7, 7)}rem`,
      fr: `${between(random, -220, 220)}deg`,
      delay: ms(1450 + between(random, 0, 150)),
    }));
  });
  return (
    <div className="absolute inset-0">
      {HOUSE.map(([x, bottom, rotate], i) => {
        const fall = falls[i] as (typeof falls)[number];
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed layout.
            key={i}
            className="absolute"
            style={{
              left: `calc(50% + ${x}rem - 1.1rem)`,
              bottom: `${bottom + 1.5}rem`,
              rotate: `${rotate}deg`,
              transformOrigin: rotate === 90 ? "50% 50%" : "50% 100%",
            }}
          >
            <span
              className="block"
              style={vars({
                "--fx": fall.fx,
                "--fr": fall.fr,
                animation: `intro-drop ${ms(260)}ms ${ms(150 + i * 75)}ms ease-out both, intro-collapse ${ms(650)}ms ${fall.delay}ms ease-in forwards`,
              })}
            >
              <CardBack className="h-[3.2rem] w-[2.2rem] rounded-md" />
            </span>
          </span>
        );
      })}
      <Stamp atMs={ms(1550)}>Oops!</Stamp>
    </div>
  );
}
