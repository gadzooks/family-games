import type { Color } from "@fg/game-qwixx";

// Tailwind only generates classes it can see as literal strings, so every
// color-dependent class is spelled out here rather than built with templates.
export const ROW: Record<Color, { bg: string; text: string; soft: string; ring: string }> = {
  red: { bg: "bg-q-red", text: "text-q-red", soft: "bg-q-red/15", ring: "ring-q-red" },
  yellow: {
    bg: "bg-q-yellow",
    text: "text-q-yellow",
    soft: "bg-q-yellow/20",
    ring: "ring-q-yellow",
  },
  green: { bg: "bg-q-green", text: "text-q-green", soft: "bg-q-green/15", ring: "ring-q-green" },
  blue: { bg: "bg-q-blue", text: "text-q-blue", soft: "bg-q-blue/15", ring: "ring-q-blue" },
};
