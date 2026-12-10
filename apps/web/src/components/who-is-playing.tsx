import type { Me, ProfileSummary } from "@fg/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, createProfile, listProfiles, signIn } from "../net/accounts";
import { Button, inputClass } from "./ui";

type Step = { kind: "list" } | { kind: "pin"; profile: ProfileSummary } | { kind: "add" };

const PIN = /^\d{4}$/;

/**
 * "Who's playing?": tap your name and type your 4-digit PIN, or add yourself. Signing in
 * is remembered on this device, so it's asked once per phone, not once per game.
 */
export function WhoIsPlaying({ onDone, onClose }: { onDone(me: Me): void; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [step, setStep] = useState<Step>({ kind: "list" });
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  useEffect(() => {
    listProfiles()
      .then((list) => {
        setProfiles(list);
        // Nobody yet: go straight to adding the first person.
        if (list.length === 0) setStep({ kind: "add" });
      })
      .catch(() => setError("Couldn't load the family. Check your connection."));
  }, []);

  const go = (next: Step) => {
    setStep(next);
    setPin("");
    setError(null);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!PIN.test(pin)) return setError("A PIN is 4 digits");
    if (step.kind === "add" && !name.trim()) return setError("Type your name");
    setBusy(true);
    setError(null);
    try {
      const me =
        step.kind === "pin"
          ? await signIn(step.profile.id, pin)
          : await createProfile(name.trim(), pin);
      onDone(me);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server. Try again.");
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-label="Who's playing?"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="mx-auto mt-auto mb-0 w-full max-w-sm bg-transparent p-0 text-ink backdrop:bg-ink/45 motion-safe:animate-sheet-up"
    >
      <div className="flex flex-col gap-4 rounded-t-[2rem] bg-paper p-6 shadow-2xl">
        <h2 className="font-display text-2xl font-black">
          {step.kind === "pin"
            ? step.profile.needsPin
              ? `Hi ${step.profile.name}! Pick a new PIN`
              : `Hi ${step.profile.name}!`
            : step.kind === "add"
              ? "Add me to the family"
              : "Who's playing?"}
        </h2>

        {step.kind === "list" && (
          <div className="flex flex-wrap gap-2">
            {profiles === null && !error && <p className="text-ink/50">Loading…</p>}
            {profiles?.map((p) => (
              <button
                key={p.id}
                type="button"
                data-profile={p.id}
                onClick={() => go({ kind: "pin", profile: p })}
                className="rounded-2xl bg-white px-4 py-3 font-display text-lg font-bold shadow ring-1 ring-ink/10 transition active:scale-95"
              >
                {p.name}
              </button>
            ))}
            {profiles && (
              <button
                type="button"
                onClick={() => go({ kind: "add" })}
                className="rounded-2xl px-4 py-3 font-display text-lg font-bold text-ink/60 ring-2 ring-ink/15 ring-dashed transition active:scale-95"
              >
                + Add me
              </button>
            )}
          </div>
        )}

        {step.kind !== "list" && (
          <form onSubmit={submit} className="flex flex-col gap-3">
            {step.kind === "add" && (
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={24}
                autoComplete="nickname"
                placeholder="Your name"
                aria-label="Your name"
              />
            )}
            <input
              className={`${inputClass} text-center font-mono tracking-[0.6em]`}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              placeholder="••••"
              aria-label={
                step.kind === "pin" && !step.profile.needsPin ? "Your PIN" : "New 4-digit PIN"
              }
              autoFocus={step.kind === "pin"}
            />
            <Button type="submit" disabled={busy}>
              {busy ? "…" : step.kind === "add" ? "Add me" : "Let's play"}
            </Button>
            {profiles && profiles.length > 0 && (
              <button
                type="button"
                onClick={() => go({ kind: "list" })}
                className="self-center text-sm font-semibold text-ink/50 underline underline-offset-4"
              >
                Back
              </button>
            )}
          </form>
        )}

        {error && (
          <p role="alert" className="font-medium text-berry">
            {error}
          </p>
        )}
        {step.kind === "pin" && (
          <p className="text-sm text-ink/45">Forgot your PIN? Ask the family admin to reset it.</p>
        )}
      </div>
    </dialog>
  );
}
