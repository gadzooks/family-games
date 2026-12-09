import type { RoomStatus } from "@fg/protocol";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { gameIntros } from "../storage";
import { Fountain, House, Riffle, Shell, Spread, Tornado } from "./intros/card-intros";
import { Countdown, Cup, Throw } from "./intros/dice-intros";
import { Rocket, Slots, Spotlight } from "./intros/fun-intros";
import { type IntroProps, ms, SHOW_MS, TITLE_AT_MS } from "./intros/parts";
import { type IntroId, type IntroKind, isNewGameStart, pickIntro } from "./intros/pick";

const SHOWS: Record<IntroId, ComponentType<IntroProps>> = {
  riffle: Riffle,
  spread: Spread,
  shell: Shell,
  fountain: Fountain,
  tornado: Tornado,
  house: House,
  throw: Throw,
  cup: Cup,
  countdown: Countdown,
  rocket: Rocket,
  slots: Slots,
  spotlight: Spotlight,
};

/**
 * A short show over the whole screen when a new game starts while we're watching: cards
 * shuffling, dice rolling, a rocket… picked from the room's `seq`, so everyone at the
 * table sees the same one. Never on a new round, a reload or a late join (see
 * `isNewGameStart`). It never takes a tap (pointer-events: none), so the game underneath
 * is usable at once. Off in Settings, and skipped for reduced motion.
 */
export function GameIntro({
  status,
  seq,
  gameName,
  kind,
}: {
  status: RoomStatus;
  seq: number;
  gameName: string;
  kind: IntroKind;
}) {
  const prev = useRef<RoomStatus | null>(null);
  const [show, setShow] = useState<{ id: IntroId; tagline: string; seq: number } | null>(null);

  useEffect(() => {
    const was = prev.current;
    prev.current = status;
    if (!isNewGameStart(was, status)) return;
    if (!gameIntros() || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const picked = pickIntro(kind, seq);
    // Dev only: localStorage `fg:intro-preview` = a show's id plays that one every time.
    const preview = import.meta.env.DEV ? localStorage.getItem("fg:intro-preview") : null;
    const id = preview && preview in SHOWS ? (preview as IntroId) : picked.id;
    setShow({ ...picked, id, seq });
  }, [status, seq, kind]);

  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [show]);

  if (!show) return null;
  const Show = SHOWS[show.id];
  return (
    <div
      key={show.seq}
      className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 overflow-hidden bg-ink/85"
      style={{ animation: `intro-overlay ${SHOW_MS}ms linear both` }}
      data-game-intro={show.id}
    >
      <p role="status" className="sr-only">
        {gameName} is starting
      </p>
      <div className="relative h-60 w-80" aria-hidden="true">
        <Show seed={show.seq} />
      </div>
      <div
        className="flex flex-col items-center gap-1 px-4 text-center"
        style={{
          animation: `intro-title ${ms(500)}ms ${TITLE_AT_MS}ms cubic-bezier(0.2, 1.4, 0.4, 1) both`,
        }}
        aria-hidden="true"
      >
        <p className="font-display text-5xl font-black text-white drop-shadow-[0_3px_0_rgb(0_0_0/0.4)]">
          {gameName}
        </p>
        <p className="font-display text-xl font-bold text-sun">{show.tagline}</p>
      </div>
    </div>
  );
}
