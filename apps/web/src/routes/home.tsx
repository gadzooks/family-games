import { games, getGame } from "@fg/games";
import type { CreateRoomResponse } from "@fg/protocol";
import { parseRoomCode } from "@fg/protocol";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button, inputClass } from "../components/ui";
import { GAME_BLURB, GameArt } from "../games/art";
import type { PlayIntent } from "../play-intent";
import { forgetEverything, savedLastRoom, savedName, saveName } from "../storage";

/** Where each collage tile sits: a tilt, and a nudge so the grid looks tossed down. */
const TOSS = [
  { rotate: "-6deg", y: "0.5rem" },
  { rotate: "4deg", y: "-0.25rem" },
  { rotate: "3deg", y: "0rem" },
  { rotate: "-4deg", y: "0.4rem" },
  { rotate: "5deg", y: "-0.3rem" },
  { rotate: "-3deg", y: "0.2rem" },
];

export default function Home() {
  const navigate = useNavigate();
  const [name, setName] = useState(savedName);
  const [lastRoom, setLastRoom] = useState(savedLastRoom);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The game whose tile was tapped: shows the "with computers / with family" sheet. */
  const [picked, setPicked] = useState<string | null>(null);

  const trimmed = name.trim();

  async function create(intent?: PlayIntent) {
    if (!trimmed) return setError("Enter your name first");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", { method: "POST" });
      if (!res.ok) throw new Error();
      const { code } = (await res.json()) as CreateRoomResponse;
      saveName(trimmed);
      navigate(`/room/${code}`, { state: intent });
    } catch {
      setError("Couldn't create a room. Check your connection and try again.");
      setBusy(false);
    }
  }

  function join(e: FormEvent) {
    e.preventDefault();
    if (!trimmed) return setError("Enter your name first");
    const parsed = parseRoomCode(code);
    if (!parsed) return setError("Room codes are 4 letters, like KQRT");
    saveName(trimmed);
    navigate(`/room/${parsed}`);
  }

  function reset() {
    forgetEverything();
    setName("");
    setLastRoom(null);
    setError(null);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col gap-7 p-6 pt-8">
      <Collage onPick={setPicked} />

      <header className="text-center">
        <h1 className="font-display text-5xl font-black leading-none tracking-tight">
          Family <span className="text-berry">Games</span>
        </h1>
        <p className="mt-2 text-ink/60">Pune ↔ Seattle, one table.</p>
      </header>

      {lastRoom && (
        <Link
          to={`/room/${lastRoom}`}
          className="flex items-center justify-between gap-3 rounded-3xl bg-ink px-5 py-4 text-paper shadow-lg transition active:scale-[0.98]"
          data-last-room={lastRoom}
        >
          <span className="flex flex-col leading-tight">
            <span className="text-sm text-paper/60">
              {trimmed ? `Welcome back, ${trimmed}` : "Welcome back"}
            </span>
            <span className="font-display text-xl font-black">Back to room {lastRoom}</span>
          </span>
          <span className="text-2xl" aria-hidden="true">
            ▶
          </span>
        </Link>
      )}

      <label className="flex flex-col gap-2">
        <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">Your name</span>
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
          autoComplete="nickname"
          placeholder="Asha"
        />
      </label>

      <Button onClick={() => create()} disabled={busy}>
        {busy ? "Creating…" : "Create a room"}
      </Button>

      <form onSubmit={join} className="flex flex-col gap-2">
        <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
          Or join with a code
        </span>
        <div className="flex gap-2">
          <input
            className={`${inputClass} font-mono uppercase tracking-[0.3em]`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={4}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="KQRT"
            aria-label="Room code"
          />
          <Button type="submit" variant="secondary">
            Join
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="font-medium text-berry">
          {error}
        </p>
      )}

      {(name || lastRoom) && (
        <button
          type="button"
          onClick={reset}
          className="self-center text-sm font-semibold text-ink/40 underline underline-offset-4"
        >
          Reset — forget my name and rooms
        </button>
      )}

      {picked && (
        <PlaySheet
          gameId={picked}
          name={name}
          onName={setName}
          busy={busy}
          error={error}
          onPlay={(solo) => create({ gameId: picked, solo })}
          onClose={() => {
            setPicked(null);
            setError(null);
          }}
        />
      )}
    </main>
  );
}

/** The games, tossed on the table like photos: each tile tilted, popping in one by one. */
/** Card games first: the big tile goes to Badam Saat, the family favourite. */
const COLLAGE_ORDER = ["badamsaat", "fivethreetwo", "mendicot", "qwixx", "tictactoe"];

function Collage({ onPick }: { onPick(gameId: string): void }) {
  const rank = (id: string) => (COLLAGE_ORDER.indexOf(id) + 99) % 99;
  const list = Object.values(games).sort((a, b) => rank(a.id) - rank(b.id));
  return (
    <section className="grid grid-cols-3 gap-2.5 px-1" aria-label="Games you can play">
      {list.map((g, i) => {
        const toss = TOSS[i % TOSS.length] as (typeof TOSS)[number];
        // The first tile spans two columns so the grid of 5 fills out.
        const wide = i === 0 && list.length % 3 === 2;
        return (
          <button
            type="button"
            key={g.id}
            onClick={() => onPick(g.id)}
            aria-label={`Play ${g.name}`}
            data-game-tile={g.id}
            className={`text-left transition active:scale-95 motion-safe:animate-tile-in ${wide ? "col-span-2" : ""}`}
            style={
              {
                rotate: toss.rotate,
                translate: `0 ${toss.y}`,
                animationDelay: `${i * 90}ms`,
              } as CSSProperties
            }
          >
            <div className="overflow-hidden rounded-2xl bg-white p-1 shadow-lg ring-1 ring-ink/10">
              <GameArt gameId={g.id} small={!wide} className="h-24 rounded-xl" />
              <span className="block truncate px-1 pt-1 text-center font-display text-sm font-black">
                {g.name}
              </span>
            </div>
          </button>
        );
      })}
    </section>
  );
}

/** Bottom sheet after tapping a game: play now against computers, or open a room for family. */
function PlaySheet({
  gameId,
  name,
  onName,
  busy,
  error,
  onPlay,
  onClose,
}: {
  gameId: string;
  name: string;
  onName(name: string): void;
  busy: boolean;
  error: string | null;
  onPlay(solo: boolean): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Ask for a name only if there wasn't one when the sheet opened (so it doesn't vanish
  // after the first letter).
  const [askName] = useState(() => !name.trim());
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const def = getGame(gameId);
  if (!def) return null;
  const count =
    def.minPlayers === def.maxPlayers ? `${def.minPlayers}` : `${def.minPlayers}–${def.maxPlayers}`;
  return (
    // Native <dialog>: showModal() gives the backdrop, focus trap and Esc for free.
    // A tap on the backdrop lands on the <dialog> itself (the panel inside stops it).
    <dialog
      ref={ref}
      aria-label={`Play ${def.name}`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="mx-auto mt-auto mb-0 w-full max-w-sm rounded-t-3xl bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-4 p-5 pb-8">
        <div className="flex items-center gap-3">
          <GameArt gameId={def.id} small className="h-16 w-20 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="font-display text-2xl font-black">{def.name}</p>
            <p className="truncate text-sm text-ink/60">
              {GAME_BLURB[def.id]} · {count} players
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="self-start text-2xl leading-none text-ink/40"
          >
            ✕
          </button>
        </div>

        {askName && (
          <input
            className={inputClass}
            value={name}
            onChange={(e) => onName(e.target.value)}
            maxLength={24}
            autoComplete="nickname"
            placeholder="Your name"
            aria-label="Your name for this game"
          />
        )}

        {def.bot && (
          <Button onClick={() => onPlay(true)} disabled={busy}>
            🤖 Play now with computers
          </Button>
        )}
        <Button
          variant={def.bot ? "secondary" : "primary"}
          onClick={() => onPlay(false)}
          disabled={busy}
        >
          👪 Create a room &amp; invite family
        </Button>
        <p className="text-center text-xs text-ink/50">
          {def.bot
            ? "In a room you can still add computers while you wait."
            : `${def.name} is for people only — share the room code.`}
        </p>
        {error && (
          <p role="alert" className="font-medium text-berry">
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}
