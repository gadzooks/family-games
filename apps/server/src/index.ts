import { app } from "./app";

// Durable Object classes must be exported from the Worker's main module.
export { GameRoom } from "./game-room";

// A Worker's entry point is its default export with a `fetch` handler.
// Hono's app object already has that shape.
export default app;
