// Globals that every runtime running the room has (Cloudflare Workers and browsers), but the
// plain ES2022 lib that packages/* compile against leaves out.
declare const console: { error(...data: unknown[]): void };
declare function structuredClone<T>(value: T): T;
