import { getGame } from "@fg/games";
import type { CreateRoomResponse } from "@fg/protocol";
import { parseRoomCode } from "@fg/protocol";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button, inputClass } from "../components/ui";
import { GAME_BG, GAME_BLURB, GameArt } from "../games/art";
import { shownGames } from "../games/registry";
import { type PlayIntent, soloSeats } from "../play-intent";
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
  const list = [...shownGames].sort((a, b) => rank(a.id) - rank(b.id));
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

/** Games drawn on a light background need dark text on the sheet's coloured header. */
const LIGHT_ART = new Set(["qwixx", "tictactoe"]);

/**
 * Bottom sheet after tapping a game: the tile is "picked up" into a header in the game's
 * own colours, and below it two ways to sit down, each showing who'll be at the table.
 */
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
  const computers = soloSeats(def.id) - 1;
  const light = LIGHT_ART.has(def.id);
  const me = name.trim() || "You";
  return (
    // Native <dialog>: showModal() gives the backdrop, focus trap and Esc for free.
    // A tap on the backdrop lands on the <dialog> itself, so close only then.
    <dialog
      ref={ref}
      aria-label={`Play ${def.name}`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="mx-auto mt-auto mb-0 w-full max-w-sm overflow-visible bg-transparent p-0 text-ink backdrop:bg-ink/45 motion-safe:animate-sheet-up"
    >
      <div className="overflow-hidden rounded-t-[2rem] bg-paper shadow-2xl">
        {/* The picked-up photo: the game's colours, its art tilted as on the table. */}
        <header
          className={`relative flex items-end gap-4 px-5 pt-5 pb-4 ${GAME_BG[def.id] ?? ""} ${
            light ? "text-ink" : "text-paper"
          }`}
        >
          <div
            className="-mb-9 w-32 shrink-0 rounded-2xl bg-paper p-1 shadow-xl ring-1 ring-ink/10 motion-safe:animate-photo-drop"
            style={{ rotate: "-5deg" }}
          >
            <GameArt gameId={def.id} small className="h-24 rounded-xl" />
          </div>
          <div className="min-w-0 flex-1 pr-8 pb-1">
            <h2 className="font-display text-[1.75rem] font-black leading-[0.95] tracking-tight text-balance">
              {def.name}
            </h2>
            <p className={`mt-1.5 text-sm leading-snug ${light ? "text-ink/70" : "text-paper/80"}`}>
              {GAME_BLURB[def.id]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`absolute top-3 right-3 flex size-9 items-center justify-center rounded-full text-lg font-bold ${
              light ? "bg-ink/10 text-ink" : "bg-paper/15 text-paper"
            }`}
          >
            ✕
          </button>
        </header>

        <div className="flex flex-col gap-3 px-5 pt-11 pb-8">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
            {count} players
          </p>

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
            <Choice
              primary
              title="Play now"
              note={`${computers} computer${computers === 1 ? "" : "s"}, starts now`}
              seats={[me, ...Array<string>(computers).fill("🤖")]}
              disabled={busy}
              onClick={() => onPlay(true)}
            />
          )}
          <Choice
            primary={!def.bot}
            title="Wait for family"
            note={def.bot ? "Share a code; add computers later" : "Share a room code"}
            seats={[me, ...Array<string>(def.minPlayers - 1).fill("")]}
            disabled={busy}
            onClick={() => onPlay(false)}
          />

          {error && (
            <p role="alert" className="font-medium text-berry">
              {error}
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}

/**
 * One way to sit down. The row of seats shows the table you'll get: your initial, a 🤖
 * per computer, or a dashed empty chair waiting for family.
 */
function Choice({
  primary = false,
  title,
  note,
  seats,
  disabled,
  onClick,
}: {
  primary?: boolean;
  title: string;
  note: string;
  seats: string[];
  disabled: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`group flex items-center gap-3 rounded-3xl px-4 py-3.5 text-left transition active:scale-[0.98] disabled:opacity-50 ${
        primary ? "bg-ink text-paper shadow-lg" : "text-ink ring-2 ring-ink/12 hover:ring-ink/30"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-display text-xl font-black leading-tight">{title}</span>
        <span className={`block text-sm leading-snug ${primary ? "text-paper/65" : "text-ink/55"}`}>
          {note}
        </span>
      </span>
      <span className="flex shrink-0 gap-1" aria-hidden="true">
        {seats.map((s, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: seats are positional.
            key={i}
            className={`flex size-7 items-center justify-center rounded-full text-[0.8rem] font-black ${
              s === ""
                ? `border-2 border-dashed ${primary ? "border-paper/40" : "border-ink/25 bg-paper"}`
                : i === 0
                  ? "bg-sun text-ink"
                  : primary
                    ? "bg-paper/15"
                    : "bg-ink/8"
            }`}
          >
            {i === 0 ? s.slice(0, 1).toUpperCase() : s}
          </span>
        ))}
      </span>
    </button>
  );
}
