import type { HealthResponse } from "@fg/protocol";
import { useEffect, useState } from "react";

type Health =
  | { status: "loading" }
  | { status: "ok"; data: HealthResponse }
  | { status: "error"; message: string };

export function App() {
  const [health, setHealth] = useState<Health>({ status: "loading" });

  useEffect(() => {
    fetch("/api/health")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setHealth({ status: "ok", data: (await res.json()) as HealthResponse });
      })
      .catch((err: unknown) => setHealth({ status: "error", message: String(err) }));
  }, []);

  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-3xl font-bold">Hello, family!</h1>
      <p className="mt-4">
        Server: {health.status === "loading" && <span className="text-slate-500">checking…</span>}
        {health.status === "ok" && (
          <span className="font-mono text-green-700">ok ({health.data.time})</span>
        )}
        {health.status === "error" && <span className="text-red-700">{health.message}</span>}
      </p>
    </main>
  );
}
