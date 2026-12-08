import { games } from "@fg/games";
import type { CreateRoomResponse } from "@fg/protocol";
import { parseRoomCode } from "@fg/protocol";
import { type CSSProperties, type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button, inputClass } from "../components/ui";
import { GameArt } from "../games/art";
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

  const trimmed = name.trim();

  async function create() {
    if (!trimmed) return setError("Enter your name first");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", { method: "POST" });
      if (!res.ok) throw new Error();
      const { code } = (await res.json()) as CreateRoomResponse;
      saveName(trimmed);
      navigate(`/room/${code}`);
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
      <Collage />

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

      <Button onClick={create} disabled={busy}>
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
    </main>
  );
}

/** The games, tossed on the table like photos: each tile tilted, popping in one by one. */
/** Card games first: the big tile goes to Badam Saat, the family favourite. */
const COLLAGE_ORDER = ["badamsaat", "fivethreetwo", "mendicot", "qwixx", "tictactoe"];

function Collage() {
  const rank = (id: string) => (COLLAGE_ORDER.indexOf(id) + 99) % 99;
  const list = Object.values(games).sort((a, b) => rank(a.id) - rank(b.id));
  return (
    <section className="grid grid-cols-3 gap-2.5 px-1" aria-label="Games you can play">
      {list.map((g, i) => {
        const toss = TOSS[i % TOSS.length] as (typeof TOSS)[number];
        // The first tile spans two columns so the grid of 5 fills out.
        const wide = i === 0 && list.length % 3 === 2;
        return (
          <figure
            key={g.id}
            className={`motion-safe:animate-tile-in ${wide ? "col-span-2" : ""}`}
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
              <figcaption className="truncate px-1 pt-1 text-center font-display text-sm font-black">
                {g.name}
              </figcaption>
            </div>
          </figure>
        );
      })}
    </section>
  );
}
