import { BOT_LEVELS, type BotLevelName } from "@fg/protocol";

export const levelLabel: Record<BotLevelName, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

/** Easy / Medium / Hard as a segmented control: how well every computer in the room plays. */
export function BotLevelControl({
  level,
  disabled,
  onPick,
}: {
  level: BotLevelName;
  disabled?: boolean;
  onPick(level: BotLevelName): void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form fieldset.
    <div
      role="group"
      aria-label="Computer difficulty"
      className="flex rounded-2xl ring-2 ring-ink/15"
    >
      {BOT_LEVELS.map((lvl) => (
        <button
          type="button"
          key={lvl}
          aria-pressed={level === lvl}
          disabled={disabled}
          onClick={() => onPick(lvl)}
          className={`flex-1 px-3 py-1.5 text-sm font-semibold first:rounded-l-2xl last:rounded-r-2xl ${
            level === lvl ? "bg-ink text-paper" : "text-ink/70"
          }`}
        >
          {levelLabel[lvl]}
        </button>
      ))}
    </div>
  );
}
