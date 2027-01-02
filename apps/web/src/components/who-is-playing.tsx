import type { Me, ProfileSummary } from "@fg/protocol";
import { type FormEvent, useEffect, useState } from "react";
import { useModal } from "../hooks/use-modal";
import { ApiError, createProfile, listProfiles, signIn } from "../net/accounts";
import { hasGuestHistory } from "../storage";
import { Button, inputClass } from "./ui";

/**
 * Where the sheet is. Choosing a PIN (a new person, or after an admin reset) is its own step and
 * is typed twice: a forgotten PIN needs the admin, so a typo is caught before it's saved.
 */
type Step =
  | { kind: "list" }
  /** Sign in with the PIN you already have. */
  | { kind: "pin"; profile: ProfileSummary }
  /** A new person types their name. `taken`: that name is already someone's profile. */
  | { kind: "add"; taken?: ProfileSummary }
  /** Choose a PIN: `profile` is set after an admin reset, unset for a new person. */
  | { kind: "new-pin"; profile?: ProfileSummary }
  /** Type the chosen PIN again. */
  | { kind: "confirm"; profile?: ProfileSummary; first: string };

const PIN = /^\d{4}$/;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * "Who's playing?": tap your name and type your 4-digit PIN, or add yourself. Signing in
 * is remembered on this device, so it's asked once per phone, not once per game.
 *
 * `name` is the name the guest already plays under: "Add me" starts with it filled in.
 * `adding` opens straight on adding yourself (a guest's "Save my scores" in a room); Back
 * still reaches the list, for someone who already has a profile.
 */
export function WhoIsPlaying({
  onDone,
  onClose,
  name: guestName = "",
  adding = false,
}: {
  onDone(me: Me): void;
  onClose(): void;
  name?: string;
  adding?: boolean;
}) {
  const ref = useModal();
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  /** The list couldn't be loaded: adding yourself still works (the server checks names). */
  const [listFailed, setListFailed] = useState(false);
  const [step, setStep] = useState<Step>(adding ? { kind: "add" } : { kind: "list" });
  const [name, setName] = useState(guestName.trim());
  const [pin, setPin] = useState("");
  /** Making a profile: bring along the games this phone played as a guest. */
  const [guestGames, setGuestGames] = useState(true);
  const [guestHistory] = useState(hasGuestHistory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listProfiles()
      .then((list) => {
        setProfiles(list);
        // Nobody yet: go straight to adding the first person.
        if (list.length === 0) setStep({ kind: "add" });
      })
      .catch(() => {
        setListFailed(true);
        setError("Couldn't load the family. Check your connection.");
      });
  }, []);

  /** The profile in `list` that already has the typed name, if any. */
  const takenBy = (list = profiles) => list?.find((p) => sameName(p.name, name));

  const go = (next: Step) => {
    setStep(next);
    setPin("");
    setError(null);
  };

  /** One step back: confirm → choose → name (or the list). */
  function back() {
    if (step.kind === "confirm") go({ kind: "new-pin", profile: step.profile });
    else if (step.kind === "new-pin" && !step.profile) go({ kind: "add" });
    else go({ kind: "list" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step.kind === "add") {
      if (!name.trim()) return setError("Type your name");
      // Catch a taken name before the PIN is chosen twice (the server checks again).
      const taken = takenBy();
      if (taken) return go({ kind: "add", taken });
      return go({ kind: "new-pin" });
    }
    if (!PIN.test(pin)) return setError("A PIN is 4 digits");
    if (step.kind === "new-pin") return go({ kind: "confirm", profile: step.profile, first: pin });
    if (step.kind === "confirm" && pin !== step.first) {
      go({ kind: "new-pin", profile: step.profile });
      return setError("Those PINs don't match. Choose one again.");
    }
    setBusy(true);
    setError(null);
    try {
      // After an admin reset, signing in with the new PIN is what sets it on the server.
      const who = step.kind === "pin" ? step.profile : step.kind === "confirm" && step.profile;
      const me = who
        ? await signIn(who.id, pin)
        : await createProfile(name.trim(), pin, guestGames);
      onDone(me);
    } catch (err) {
      setBusy(false);
      // Someone took the name since the list was loaded: reload it, then go back to the
      // name, offering to sign in as them.
      if (err instanceof ApiError && err.status === 409) {
        const fresh = await listProfiles().catch(() => null);
        const taken = takenBy(fresh);
        if (fresh) setProfiles(fresh);
        if (taken) return go({ kind: "add", taken });
      }
      setError(err instanceof ApiError ? err.message : "Couldn't reach the server. Try again.");
    }
  }

  return (
    <dialog
      ref={ref}
      aria-label="Who's playing?"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={() => {}}
      className="mx-auto mt-auto mb-0 w-full max-w-sm bg-transparent p-0 text-ink backdrop:bg-night/45 motion-safe:animate-sheet-up"
    >
      <div className="flex flex-col gap-4 rounded-t-[2rem] bg-paper p-6 shadow-2xl">
        <h2 className="font-display text-2xl font-black">{heading(step)}</h2>

        {step.kind === "list" && (
          <div className="flex flex-wrap gap-2">
            {profiles === null && !error && <p className="text-ink/50">Loading…</p>}
            {profiles?.map((p) => (
              <button
                key={p.id}
                type="button"
                data-profile={p.id}
                onClick={() =>
                  go(p.needsPin ? { kind: "new-pin", profile: p } : { kind: "pin", profile: p })
                }
                className="rounded-2xl bg-card px-4 py-3 font-display text-lg font-bold shadow ring-1 ring-ink/10 transition active:scale-95"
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
                onChange={(e) => {
                  setName(e.target.value);
                  if (step.taken) go({ kind: "add" });
                }}
                maxLength={24}
                autoComplete="nickname"
                placeholder="Your name"
                aria-label="Your name"
                autoFocus
              />
            )}
            {step.kind === "add" && step.taken && (
              <div className="flex flex-col gap-2 rounded-2xl bg-sun/20 p-3">
                <p className="font-medium">
                  There's already a {step.taken.name}. Is that you? If not, change your name.
                </p>
                <Button
                  variant="secondary"
                  onClick={() =>
                    step.taken &&
                    go(
                      step.taken.needsPin
                        ? { kind: "new-pin", profile: step.taken }
                        : { kind: "pin", profile: step.taken },
                    )
                  }
                >
                  That's me: sign in
                </Button>
              </div>
            )}
            {step.kind === "new-pin" && (
              <p className="text-sm text-ink/60">
                You'll type this to sign in on another phone. Only the family admin can reset it.
              </p>
            )}
            {step.kind !== "add" && (
              <input
                key={step.kind}
                className={`${inputClass} text-center font-mono tracking-[0.6em]`}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                placeholder="••••"
                aria-label={
                  step.kind === "pin"
                    ? "Your PIN"
                    : step.kind === "confirm"
                      ? "Type your PIN again"
                      : "New 4-digit PIN"
                }
                autoFocus
              />
            )}
            {step.kind === "confirm" && !step.profile && guestHistory && (
              // A shared phone's guest games may be someone else's: ask, yes by default.
              <label className="flex items-center gap-2 text-sm text-ink/70">
                <input
                  type="checkbox"
                  checked={guestGames}
                  onChange={(e) => setGuestGames(e.target.checked)}
                  className="size-5 accent-ink"
                />
                Add the games I played on this phone as a guest
              </label>
            )}
            <Button
              type="submit"
              // On the name step, wait for the family list: a taken name is caught there.
              disabled={
                busy ||
                (step.kind === "add" && (!!step.taken || (profiles === null && !listFailed)))
              }
            >
              {busy
                ? "…"
                : step.kind === "add" || step.kind === "new-pin"
                  ? "Next"
                  : step.kind === "confirm" && !step.profile
                    ? "Add me"
                    : "Let's play"}
            </Button>
            {(step.kind !== "add" || (profiles && profiles.length > 0)) && (
              <button
                type="button"
                onClick={back}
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

function heading(step: Step): string {
  switch (step.kind) {
    case "list":
      return "Who's playing?";
    case "pin":
      return `Hi ${step.profile.name}!`;
    case "add":
      return "Add me to the family";
    case "new-pin":
      return step.profile ? `Hi ${step.profile.name}! Choose a new PIN` : "Choose a 4-digit PIN";
    case "confirm":
      return "Type it again";
  }
}
