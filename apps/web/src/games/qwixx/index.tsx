import {
  activePlayer,
  COLORS,
  type QwixxAction,
  type QwixxState,
  type Sheet,
  scoreSheet,
  whiteSum,
} from "@fg/game-qwixx";
import { useMemo, useState } from "react";
import { Button } from "../../components/ui";
import { useRoom } from "../../store/room";
import type { GameProps } from "../types";
import { CelebrationOverlay, useCelebration } from "./celebrate";
import { DiceRow, useRollAnimation } from "./dice";
import { winnersOf } from "./events";
import { hintFor, legalCells } from "./legal";
import { FinalScores } from "./scores";
import { ScoreSheet } from "./sheet";
import { ROW } from "./styles";

export function QwixxBoard({
  view: state,
  me,
  activePlayers,
  players,
  canAct,
  readOnly,
  sendAction,
}: GameProps<QwixxState, QwixxAction>) {
  const showToast = useRoom((s) => s.showToast);
  const realName = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  // When viewing someone else's screen, "You" would be confusing: use real names.
  const nameOf = (id: string) => (id === me && !readOnly ? "You" : realName(id));
  const mySheet = state.sheets[me];
  const roll = useRollAnimation(state.phase, state.dice);
  const { rolling } = roll;
  const celebration = useCelebration(state);
  const penalized = celebration?.events.some((e) => e.type === "penalty" && e.player === me);
  // Read-only viewers still see what `me` could tap (that's the point of "view as").
  // Nothing is highlighted while dice are still rolling: that would give the roll away.
  const legal = useMemo(
    () => (!rolling && (canAct || readOnly) ? legalCells(state, me) : new Map()),
    [state, me, canAct, readOnly, rolling],
  );
  const others = state.seats.filter((id) => id !== me);

  // Tap-then-confirm: tapping a highlighted cell only selects it; the action bar's
  // Confirm button sends it. That makes a mis-tap harmless (tap it again, or another
  // cell). The selection belongs to one phase, and is ignored once no longer legal.
  const [selection, setSelection] = useState<{ key: string; phase: string } | null>(null);
  const selectedKey = selection?.phase === state.phase ? selection.key : null;
  const pending = selectedKey ? legal.get(selectedKey) : undefined;
  const select = (key: string) =>
    setSelection(selectedKey === key ? null : { key, phase: state.phase });
  const send = (action: QwixxAction) => {
    setSelection(null);
    sendAction(action);
  };

  return (
    <div className={`flex flex-col gap-4 ${penalized ? "motion-safe:animate-shake" : ""}`}>
      {celebration && (
        <CelebrationOverlay key={celebration.id} celebration={celebration} nameOf={nameOf} />
      )}
      <DiceRow dice={state.dice} lockedRows={state.lockedRows} phase={state.phase} roll={roll} />
      <ActionBar
        rolling={rolling}
        state={state}
        me={me}
        activePlayers={activePlayers}
        canAct={canAct}
        readOnly={readOnly}
        hasMoves={legal.size > 0}
        nameOf={nameOf}
        sendAction={send}
        pending={pending && selectedKey ? { action: pending, key: selectedKey } : undefined}
        onCancel={() => setSelection(null)}
      />

      {state.phase === "over" && (
        <FinalScores state={state} winners={winnersOf(state)} nameOf={nameOf} />
      )}

      {mySheet && (
        <section className="flex flex-col gap-2">
          <SheetHeader name={readOnly ? `${realName(me)}'s sheet` : "Your sheet"} sheet={mySheet} />
          <ScoreSheet
            sheet={mySheet}
            lockedRows={state.lockedRows}
            legal={legal}
            selected={pending ? selectedKey : null}
            onMark={readOnly ? undefined : select}
            onBlockedTap={
              readOnly || !canAct || rolling
                ? undefined
                : (color, n) => showToast(hintFor(state, me, color, n, nameOf), "hint")
            }
          />
        </section>
      )}

      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          {others.map((id) => (
            <details
              key={id}
              className={`rounded-2xl bg-white/60 p-2 ring-2 ${
                activePlayer(state) === id && state.phase !== "over" ? "ring-sun" : "ring-ink/5"
              }`}
            >
              <summary className="cursor-pointer list-none">
                <SheetHeader
                  name={nameOf(id)}
                  sheet={state.sheets[id] as Sheet}
                  active={activePlayer(state) === id && state.phase !== "over"}
                />
              </summary>
              <div className="mt-2">
                <ScoreSheet
                  sheet={state.sheets[id] as Sheet}
                  lockedRows={state.lockedRows}
                  compact
                />
              </div>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}

/** Name, whose turn it is, and the score split by row so you can see where points come from. */
function SheetHeader({
  name,
  sheet,
  active = false,
}: {
  name: string;
  sheet: Sheet;
  active?: boolean;
}) {
  const score = scoreSheet(sheet);
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <span className="flex min-w-0 items-center gap-2 font-display font-bold">
        <span className="truncate">{name}</span>
        {active && (
          <span className="shrink-0 rounded-full bg-sun px-2 py-0.5 text-xs font-bold">
            🎲 turn
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1 text-xs font-bold tabular-nums">
        {COLORS.map((c) => (
          <span
            key={c}
            className={`min-w-6 rounded-md px-1 py-0.5 text-center text-white ${ROW[c].bg}`}
            title={`${c} row`}
          >
            {score.rows[c]}
          </span>
        ))}
        {score.penalties < 0 && (
          <span className="text-berry" title="penalties">
            {score.penalties}
          </span>
        )}
        <span className="ml-1 font-display text-sm text-ink">{score.total} pts</span>
      </span>
    </div>
  );
}

function ActionBar({
  rolling,
  state,
  me,
  activePlayers,
  canAct,
  readOnly,
  hasMoves,
  nameOf,
  sendAction,
  pending,
  onCancel,
}: {
  rolling: boolean;
  state: QwixxState;
  me: string;
  activePlayers: string[];
  canAct: boolean;
  readOnly: boolean;
  hasMoves: boolean;
  nameOf(id: string): string;
  sendAction(a: QwixxAction): void;
  /** A selected cell waiting for Confirm. */
  pending?: { action: QwixxAction; key: string };
  onCancel(): void;
}) {
  const active = activePlayer(state);
  const iAmActive = active === me;
  const myTurnToAct = activePlayers.includes(me);
  // When it's on you to do something, the box lights up so you can't miss it.
  const yourMove = !readOnly && myTurnToAct && state.phase !== "over";
  const box = `relative flex min-h-24 flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center ring-2 transition ${
    yourMove ? "bg-sun/15 ring-sun" : "bg-white ring-ink/10"
  }`;
  const badge = yourMove && (
    <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-sun px-3 py-0.5 font-display text-xs font-black uppercase tracking-wide">
      Your move
    </span>
  );

  if (rolling) {
    return (
      <div className="flex min-h-24 items-center justify-center rounded-2xl bg-white p-4 ring-2 ring-ink/10">
        <p className="font-display text-xl font-black motion-safe:animate-pulse">Rolling…</p>
      </div>
    );
  }

  if (pending && (state.phase === "white" || state.phase === "color")) {
    const [color, n] = pending.key.split(":");
    return (
      <div className={box}>
        {badge}
        <p className="font-display text-xl font-black">
          Cross off {n} in {color}?
        </p>
        <div className="flex w-full gap-2">
          <Button variant="secondary" className="flex-1" onClick={onCancel}>
            Change
          </Button>
          <Button
            className="flex-[2]"
            disabled={!canAct}
            onClick={() => sendAction(pending.action)}
          >
            ✓ Cross off {n}
          </Button>
        </div>
      </div>
    );
  }

  switch (state.phase) {
    case "roll":
      return (
        <div className={box}>
          {badge}
          {iAmActive ? (
            <Button
              className="w-full"
              disabled={!canAct}
              onClick={() => sendAction({ type: "roll" })}
            >
              🎲 Roll the dice
            </Button>
          ) : (
            <p className="text-ink/60">Waiting for {nameOf(active)} to roll…</p>
          )}
        </div>
      );

    case "white": {
      const sum = state.dice ? whiteSum(state.dice) : 0;
      if (!myTurnToAct) {
        return (
          <div className={box}>
            {badge}
            <p className="text-ink/60">
              Waiting for:{" "}
              <strong className="text-ink">{activePlayers.map(nameOf).join(", ")}</strong>
            </p>
          </div>
        );
      }
      return (
        <div className={box}>
          {badge}
          <p>
            <span className="font-display text-xl font-black">White dice: {sum}</span>
            <br />
            <span className="text-sm text-ink/60">
              {hasMoves
                ? `Cross off ${sum} in any row, or pass.`
                : `No row can take ${sum} — pass.`}
              {iAmActive && " You'll use the colored dice next."}
            </span>
          </p>
          <Button
            variant="secondary"
            className="w-full"
            disabled={!canAct}
            onClick={() => sendAction({ type: "passWhite" })}
          >
            Pass
          </Button>
        </div>
      );
    }

    case "color": {
      if (!iAmActive) {
        return (
          <div className={box}>
            {badge}
            <p className="text-ink/60">{nameOf(active)} is using the colored dice…</p>
          </div>
        );
      }
      const penalty = !state.activeMarkedThisTurn;
      return (
        <div className={box}>
          {badge}
          <p>
            <span className="font-display text-xl font-black">Colored dice</span>
            <br />
            <span className="text-sm text-ink/60">
              {hasMoves
                ? "Cross off one white die + one colored die in that color's row, or pass."
                : "No colored combination fits — pass."}
            </span>
          </p>
          <Button
            variant="secondary"
            className={`w-full ${penalty ? "text-berry ring-berry/40" : ""}`}
            disabled={!canAct}
            onClick={() => sendAction({ type: "passColor" })}
          >
            {penalty ? "Pass and take a penalty (−5)" : "Pass"}
          </Button>
        </div>
      );
    }

    case "over":
      return (
        <div className={box}>
          {badge}
          <p className="font-display text-2xl font-black">Game over</p>
        </div>
      );
  }
}
