import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary";

export function Button({
  variant = "primary",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const look =
    variant === "primary"
      ? "bg-ink text-paper hover:bg-ink/85"
      : "bg-transparent text-ink ring-2 ring-ink/15 hover:ring-ink/40";
  return (
    <button
      type="button"
      className={`rounded-2xl px-5 py-3 font-display text-lg font-bold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${look} ${className}`}
      {...rest}
    />
  );
}

export const inputClass =
  "w-full rounded-2xl bg-white px-4 py-3 text-lg ring-2 ring-ink/10 outline-none placeholder:text-ink/30 focus:ring-ink/40";
