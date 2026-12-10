import { useEffect, useRef } from "react";

/**
 * A ref for a native <dialog> that opens as a modal once mounted: showModal() gives the
 * backdrop, focus trap and Esc handling for free.
 */
export function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // No cleanup: unmounting removes the dialog from the page. (Calling close() there would
    // fire onClose, which in dev's StrictMode double-mount would shut it straight away.)
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return ref;
}
