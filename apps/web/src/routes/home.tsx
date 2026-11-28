import type { CreateRoomResponse } from "@fg/protocol";
import { parseRoomCode } from "@fg/protocol";
import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { Button, inputClass } from "../components/ui";
import { savedName, saveName } from "../storage";

export default function Home() {
  const navigate = useNavigate();
  const [name, setName] = useState(savedName);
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

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 p-6">
      <header>
        <h1 className="font-display text-5xl font-black leading-none tracking-tight">
          Family
          <br />
          Games
        </h1>
        <p className="mt-3 text-ink/60">Pune ↔ Seattle, one table.</p>
      </header>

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
    </main>
  );
}
