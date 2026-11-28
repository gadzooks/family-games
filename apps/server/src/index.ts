import type { HealthResponse } from "@fg/protocol";
import { Hono } from "hono";

// Hono is a tiny router that runs natively on Workers. `Bindings` types `c.env`.
export const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) =>
  c.json<HealthResponse>({ ok: true, service: "family-games", time: new Date().toISOString() }),
);

// A Worker's entry point is its default export with a `fetch` handler.
// Hono's app object already has that shape.
export default app;
