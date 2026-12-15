// The room's top bar: room code and share, connection, how to play, shortcuts and settings.

import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { SettingsDialog } from "../../components/settings-dialog";
import { LOCAL_ROOM } from "../../net/local-room";
import { useRoom } from "../../store/room";

export function RoomHeader({
  code,
  onHelp,
  onShortcuts,
  solo,
}: {
  code: string;
  onHelp?: () => void;
  onShortcuts(): void;
  /** The solo 🤖 menu, when playing alone against computers (it hides itself otherwise). */
  solo?: ReactNode;
}) {
  const conn = useRoom((s) => s.conn);
  const [copied, setCopied] = useState(false);
  const [settings, setSettings] = useState(false);
  // Only devices with a mouse (so, likely a keyboard) get a shortcuts button.
  const [hasMouse] = useState(
    () => typeof matchMedia !== "undefined" && matchMedia("(pointer: fine)").matches,
  );

  async function share() {
    const url = `${location.origin}/room/${code}`;
    try {
      if (navigator.share) await navigator.share({ title: "Join my game", url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      // User cancelled the share sheet.
    }
  }

  return (
    <header className="flex items-center justify-between">
      <Link
        to="/"
        className="shrink-0 font-display text-lg font-bold whitespace-nowrap text-ink/50"
      >
        ← Games
      </Link>
      <div className="flex items-center gap-1.5">
        {solo}
        <button
          type="button"
          onClick={() => setSettings(true)}
          className="flex size-9 items-center justify-center rounded-full bg-white text-lg ring-2 ring-ink/10"
          title="Settings"
          aria-label="Settings"
        >
          ⚙
        </button>
        {settings && (
          <SettingsDialog
            onClose={() => setSettings(false)}
            onShortcuts={() => {
              setSettings(false);
              onShortcuts();
            }}
          />
        )}
        {hasMouse && (
          <button
            type="button"
            onClick={onShortcuts}
            className="flex size-9 items-center justify-center rounded-full bg-white text-lg ring-2 ring-ink/10"
            title="Keyboard shortcuts (H)"
            aria-label="Keyboard shortcuts"
          >
            ⌨
          </button>
        )}
        {onHelp && (
          <button
            type="button"
            onClick={onHelp}
            className="flex size-9 items-center justify-center rounded-full bg-white font-display text-lg font-black ring-2 ring-ink/10"
            title="How to play"
            aria-label="How to play"
          >
            ?
          </button>
        )}
        {code === LOCAL_ROOM ? (
          // Played on this phone only: no code to share.
          <span className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-ink/60 ring-2 ring-ink/10">
            On this phone
          </span>
        ) : (
          <button
            type="button"
            onClick={share}
            className="flex items-center gap-2 rounded-full bg-white px-4 py-1.5 ring-2 ring-ink/10"
            title="Share room link"
          >
            <span
              className={`size-2.5 rounded-full ${conn === "open" ? "bg-leaf" : "animate-pulse bg-sun"}`}
              title={conn}
            />
            <span className="font-mono text-lg font-bold tracking-[0.25em]">{code}</span>
            <span className="text-xs font-semibold text-ink/50">
              {copied ? "Copied!" : "Share"}
            </span>
          </button>
        )}
      </div>
    </header>
  );
}
