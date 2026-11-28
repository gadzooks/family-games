import { type CreateRoomResponse, type HealthResponse, parseRoomCode } from "@fg/protocol";
import { Hono } from "hono";
import { generateRoomCode } from "./ids";

// Hono is a tiny router that runs natively on Workers. `Bindings` types `c.env`.
export const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) =>
  c.json<HealthResponse>({ ok: true, service: "family-games", time: new Date().toISOString() }),
);

app.post("/api/rooms", async (c) => {
  // getByName() returns a stub for the one Durable Object with that name, creating it
  // on first use. claim() is an RPC call into the DO; it fails if the code is taken.
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateRoomCode();
    if (await c.env.ROOM.getByName(code).claim(code)) {
      return c.json<CreateRoomResponse>({ code }, 201);
    }
  }
  return c.json({ error: "Could not allocate a room code" }, 503);
});

app.get("/api/rooms/:code", async (c) => {
  const code = parseRoomCode(c.req.param("code"));
  if (!code || !(await c.env.ROOM.getByName(code).exists())) {
    return c.json({ error: "Room not found" }, 404);
  }
  return c.json<CreateRoomResponse>({ code });
});

app.get("/api/rooms/:code/ws", async (c) => {
  const code = parseRoomCode(c.req.param("code"));
  if (!code) return c.text("Room not found", 404);
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket upgrade", 426);
  }
  // Hand the raw upgrade request to the room's DO, which accepts the WebSocket.
  return c.env.ROOM.getByName(code).fetch(c.req.raw);
});
