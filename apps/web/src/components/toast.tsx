import { useEffect } from "react";
import { useRoom } from "../store/room";

/** Shows server errors (e.g. "It's not your turn") and tap hints briefly at the top. */
export function ErrorToast() {
  const toast = useRoom((s) => s.toast);
  const dismiss = useRoom((s) => s.dismissToast);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(dismiss, 3500);
    return () => clearTimeout(t);
  }, [toast, dismiss]);

  if (!toast) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-40 flex justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))]"
    >
      <button
        type="button"
        onClick={dismiss}
        className={`rounded-2xl px-5 py-3 font-medium text-white shadow-lg ${
          toast.kind === "hint" ? "bg-night" : "bg-berry"
        }`}
      >
        {toast.message}
      </button>
    </div>
  );
}
