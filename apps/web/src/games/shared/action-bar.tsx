import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useState } from "react";
import { Button } from "../../components/ui";

// Pieces of the one-line action bar shared by the card games (Badam Saat, 5-3-2).

/** "End game", with a second tap to confirm: it ends the evening's game for everyone. */
export function EndGame({ disabled, onEnd }: { disabled: boolean; onEnd(): void }) {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <Button
        variant="secondary"
        className="w-full"
        disabled={disabled}
        onClick={() => setSure(true)}
      >
        🏁 End game
      </Button>
    );
  }
  return (
    <div className="flex w-full gap-2">
      <Button variant="secondary" className="flex-1" onClick={() => setSure(false)}>
        Keep playing
      </Button>
      <Button className="flex-1 bg-berry hover:bg-berry/85" disabled={disabled} onClick={onEnd}>
        End for everyone
      </Button>
    </div>
  );
}

/**
 * The action area during play: one line of what's happening plus its buttons, always the
 * same height, so the table above and the hand below never move. (A jump between the two
 * taps of a double tap would land the second tap on a different card.)
 */
export function Line({
  lit,
  badge,
  title,
  note,
  children,
}: {
  lit: boolean;
  badge: boolean;
  title: ReactNode;
  note: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={`relative flex h-16 shrink-0 items-center gap-2 rounded-2xl px-3 ring-2 transition ${
        lit ? "bg-sun/15 ring-sun" : "bg-white ring-ink/10"
      }`}
      data-action-bar=""
    >
      {badge && <YourMove />}
      <p className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-display text-lg font-black">{title}</span>
        <span className="truncate text-sm text-ink/60">{note}</span>
      </p>
      {children && <div className="flex shrink-0 gap-1.5">{children}</div>}
    </div>
  );
}

/** Between rounds there's room to spare: a roomier box with full-width buttons. */
export function Box({
  lit,
  badge,
  children,
}: {
  lit: boolean;
  badge: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`relative flex flex-col items-center justify-center gap-3 rounded-2xl p-4 text-center ring-2 transition ${
        lit ? "bg-sun/15 ring-sun" : "bg-white ring-ink/10"
      }`}
      data-action-bar=""
    >
      {badge && <YourMove />}
      {children}
    </div>
  );
}

export function YourMove() {
  return (
    <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-sun px-3 py-0.5 font-display text-[11px] font-black tracking-wide uppercase">
      Your move
    </span>
  );
}

export function SmallButton({
  primary = false,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      type="button"
      className={`rounded-xl px-3.5 py-2.5 font-display text-base font-bold transition active:scale-[0.97] disabled:opacity-40 ${
        primary ? "bg-ink text-paper" : "bg-white ring-2 ring-ink/15"
      } ${className}`}
      {...rest}
    />
  );
}
