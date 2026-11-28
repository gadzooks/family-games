import { useEffect } from "react";
import { useRoom } from "../store/room";

/** Shows server errors (e.g. "It's not your turn") briefly at the bottom. */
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
      className="fixed inset-x-0 bottom-0 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <button
        type="button"
        onClick={dismiss}
        className="rounded-2xl bg-berry px-5 py-3 font-medium text-white shadow-lg"
      >
        {toast.message}
      </button>
    </div>
  );
}
