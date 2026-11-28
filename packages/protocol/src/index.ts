// @fg/protocol — wire message types + Zod schemas. Filled in by M2.

/** Response body of GET /api/health. Shared by server and web. */
export interface HealthResponse {
  ok: true;
  service: string;
  time: string;
}
