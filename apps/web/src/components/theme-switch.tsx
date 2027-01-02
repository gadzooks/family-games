import { setTheme, useTheme } from "../hooks/use-theme";

/** A round sun/moon button that flips between the dark and light themes. */
export function ThemeSwitch({ className = "" }: { className?: string }) {
  const dark = useTheme() === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      onClick={() => setTheme(dark ? "light" : "dark")}
      className={`flex size-11 items-center justify-center rounded-full bg-card text-xl ring-2 ring-ink/10 transition active:scale-95 ${className}`}
    >
      <span aria-hidden="true">{dark ? "🌙" : "☀️"}</span>
    </button>
  );
}
