// Architecture guardrails: the rules in CLAUDE.md, checked by reading the source.
// Not an end-to-end test — it lives in e2e/ only because this is the server's Node-typed
// test folder (src/ gets Workers types, and this test needs node:fs).
//
// 1. packages/* are pure: no Cloudflare, React, Node or HTTP imports, and no ambient
//    randomness or time (they come in through `ctx`).
// 2. The room layer (apps/server, @fg/room) reaches games only through the registry (@fg/games).
// 3. The registry, @fg/games' dependencies and the folders under packages/games agree.
// 4. Habits from the M36–M41 review: no source file grows past a size limit, only
//    storage.ts touches localStorage, and boards get quick play from their props.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../../..");
const GAMES_DIR = join(ROOT, "packages/games");

/** Every non-test .ts file under `dir`, skipping node_modules. */
function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Code lines only: comment lines (`//`, ` * `, `/*`) can mention a rule without breaking it. */
function codeLines(file: string): { line: number; text: string }[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((text, i) => ({ line: i + 1, text }))
    .filter(({ text }) => !/^\s*(\/\/|\/?\*)/.test(text));
}

/** "path:line  code" for every code line in `files` that matches `pattern`. */
function violations(files: string[], pattern: RegExp): string[] {
  return files.flatMap((file) =>
    codeLines(file)
      .filter(({ text }) => pattern.test(text))
      .map(({ line, text }) => `${relative(ROOT, file)}:${line}  ${text.trim()}`),
  );
}

/** Folders under packages/games that are game packages (have their own package.json). */
const gameDirs = readdirSync(GAMES_DIR).filter(
  (name) => name !== "node_modules" && existsSync(join(GAMES_DIR, name, "package.json")),
);

const pureFiles = [
  ...sourceFiles(join(ROOT, "packages/engine/src")),
  ...sourceFiles(join(ROOT, "packages/cards/src")),
  ...sourceFiles(join(ROOT, "packages/protocol/src")),
  ...sourceFiles(join(ROOT, "packages/room/src")),
  join(GAMES_DIR, "registry.ts"),
  ...gameDirs.flatMap((dir) => sourceFiles(join(GAMES_DIR, dir, "src"))),
];

describe("packages/* stay pure (CLAUDE.md rule 1)", () => {
  it("finds the package sources", () => {
    expect(gameDirs.length).toBeGreaterThan(0);
    expect(pureFiles.length).toBeGreaterThan(gameDirs.length);
  });

  it("never reads ambient randomness or time (use ctx.random and ctx.now)", () => {
    expect(violations(pureFiles, /\bMath\.random\s*\(|\bDate\.now\s*\(|\bnew Date\s*\(/)).toEqual(
      [],
    );
  });

  it("never imports Cloudflare, React, Node or server/web libraries", () => {
    const banned =
      /(from\s+|import\s*\(\s*|import\s+)["'](cloudflare:|react(-dom)?(\/|["'])|node:|hono(\/|["'])|zustand(\/|["']))/;
    expect(violations(pureFiles, banned)).toEqual([]);
  });

  it("never touches browser globals (window, document, localStorage…)", () => {
    const dom = /\b(window|document|localStorage|sessionStorage|navigator)\.\w/;
    expect(violations(pureFiles, dom)).toEqual([]);
  });
});

describe("the room layer is game-agnostic (CLAUDE.md rule 3)", () => {
  it("apps/server and @fg/room import games only through @fg/games", () => {
    const serverFiles = [
      ...sourceFiles(join(ROOT, "apps/server/src")),
      ...sourceFiles(join(ROOT, "packages/room/src")),
    ];
    expect(serverFiles.length).toBeGreaterThan(0);
    expect(violations(serverFiles, /["']@fg\/game-[^"']*["']/)).toEqual([]);
  });
});

describe("the game registry matches the game packages", () => {
  const registry = readFileSync(join(GAMES_DIR, "registry.ts"), "utf8");
  const imported = [...registry.matchAll(/from\s+["'](@fg\/game-[^"']+)["']/g)]
    .map((m) => m[1])
    .sort();
  const deps = Object.keys(
    JSON.parse(readFileSync(join(GAMES_DIR, "package.json"), "utf8")).dependencies ?? {},
  )
    .filter((d) => d.startsWith("@fg/game-"))
    .sort();
  const packages = gameDirs
    .map((dir) => JSON.parse(readFileSync(join(GAMES_DIR, dir, "package.json"), "utf8")).name)
    .sort();

  it("registry.ts imports every game package, and nothing else", () => {
    expect(imported).toEqual(packages);
  });

  it("@fg/games depends on every game package it registers", () => {
    expect(deps).toEqual(packages);
  });
});

describe("habits from the architecture review (CLAUDE.md, Design rules)", () => {
  const web = sourceFiles(join(ROOT, "apps/web/src"));
  const rest = [
    ...sourceFiles(join(ROOT, "apps/server/src")),
    ...sourceFiles(join(ROOT, "packages")),
  ];
  const longerThan = (files: string[], max: number) =>
    files
      .map((f) => ({ f, n: readFileSync(f, "utf8").split("\n").length }))
      .filter(({ n }) => n > max)
      .map(({ f, n }) => `${relative(ROOT, f)}: ${n} lines`);

  it("keeps files small enough to read: web ≤ 500 lines, the rest ≤ 700 (split, don't grow)", () => {
    expect(web.length).toBeGreaterThan(0);
    expect([...longerThan(web, 500), ...longerThan(rest, 700)]).toEqual([]);
  });

  it("touches localStorage only in apps/web/src/storage.ts (one typed KEYS table)", () => {
    const others = web.filter((f) => !f.endsWith("/storage.ts"));
    expect(violations(others, /\blocalStorage\b/)).toEqual([]);
  });

  it("gives boards quick play through their props, not the global switch", () => {
    const boards = sourceFiles(join(ROOT, "apps/web/src/games"));
    expect(violations(boards, /hooks\/use-quick-play/)).toEqual([]);
  });
});
