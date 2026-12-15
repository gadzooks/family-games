import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { uploadResults } from "./net/accounts";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support (public/sw.js): production builds only, since in dev it would serve stale
// modules and fight Vite's hot reload. Registering is best-effort: without it the app just
// needs the network, as before.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

// Solo games finished on this phone with no network go to the leaderboard: now, and
// whenever the network comes back (net/local-room.ts queues them).
void uploadResults();
window.addEventListener("online", () => void uploadResults());
