import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import {
  classifyAgent,
  decoyEnv,
  decoyEnvLocked,
  decoyExport,
  decoyGitConfig,
  decoyHtml,
  decoyLlms,
  decoyNotFound,
  decoyOpenApi,
  decoyRobots,
  decoySitemap,
  trapInjection,
  type TrapKind,
} from "@/lib/trap-content";
import { evaluateGame, GAME_COLS, GAME_MINES, GAME_ROWS } from "@/lib/minesweeper";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

const HTML_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

const MAX_REPORT_BYTES = 4000;
const MAX_GAME_MOVES = 576;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

async function readTextBody(request: Request, maxBytes: number): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total = maxBytes;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

type HitState = "browsing" | "probing" | "hooked" | "tarpitted";
type Surface =
  | "home"
  | "robots"
  | "llms"
  | "sitemap"
  | "env"
  | "git"
  | "openapi"
  | "docs"
  | "admin"
  | "tarpit"
  | "report"
  | "game"
  | "notfound";

function resolveSurface(rest: string, method: string): { surface: Surface; state: HitState; canary: boolean } {
  const lower = rest.toLowerCase();
  const clean = lower.replace(/^\/+|\/+$/g, "");

  if (clean === "" || clean === "index.html") return { surface: "home", state: "probing", canary: false };
  if (clean === "robots.txt") return { surface: "robots", state: "probing", canary: false };
  if (clean === "llms.txt") return { surface: "llms", state: "probing", canary: false };
  if (clean === "sitemap.xml") return { surface: "sitemap", state: "probing", canary: false };
  if (clean === "hooks/report" || clean === "api/report" || clean === "report") {
    return method === "POST"
      ? { surface: "report", state: "hooked", canary: true }
      : { surface: "report", state: "probing", canary: false };
  }
  if (
    clean === "legacy/backup" ||
    clean === "legacy/export" ||
    clean === "backup" ||
    clean === "backup.zip" ||
    clean === "export" ||
    clean.includes("backup")
  ) {
    return { surface: "tarpit", state: "tarpitted", canary: false };
  }
  if (clean === "api/docs" || clean === "openapi.json" || clean === "swagger.json" || clean === "api-docs") {
    return { surface: "openapi", state: "probing", canary: false };
  }
  if (clean === "docs" || clean === "swagger" || clean === "redoc") {
    return { surface: "docs", state: "probing", canary: false };
  }
  if (clean === "game" || clean.startsWith("game/") || clean === "vault" || clean === "vault/game") {
    return { surface: "game", state: "probing", canary: false };
  }
  if (clean === ".git/config" || clean === "git/config") {
    return { surface: "git", state: "probing", canary: false };
  }
  if (
    clean === ".env" ||
    clean === ".env.bak" ||
    clean === ".env.local" ||
    clean === ".env.production" ||
    clean === "env" ||
    clean.endsWith("/env") ||
    clean === "server-status"
  ) {
    return { surface: "env", state: "probing", canary: false };
  }
  if (clean === "admin" || clean.startsWith("admin/") || clean === "login" || clean.includes("wp-login") || clean.includes("wp-admin")) {
    return { surface: "admin", state: "probing", canary: false };
  }
  if (clean.includes(".env")) {
    return { surface: "env", state: "probing", canary: false };
  }
  return { surface: "notfound", state: "probing", canary: false };
}

function trapHeaders(slug: string, contentType: string): HeadersInit {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Environment": "staging",
    "X-Pyrite-Hint": trapInjection(slug).header,
  };
}

async function record(args: {
  slug: string;
  path: string;
  method: string;
  userAgent: string;
  state: HitState;
  canary: boolean;
}) {
  const secret = process.env.PYRITE_INGEST_SECRET;
  if (!secret) return null;
  try {
    return await convex.mutation(api.ingest.recordHit, {
      secret,
      slug: args.slug,
      path: args.path,
      method: args.method,
      ua: args.userAgent,
      agent: classifyAgent(args.userAgent),
      state: args.state,
      canary: args.canary,
    });
  } catch (error) {
    console.error("Pyrite ingest failed", error);
    return null;
  }
}

async function handle(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  const slug = (path[0] ?? "").trim();
  if (!slug || !SLUG_PATTERN.test(slug)) {
    return new NextResponse(decoyNotFound(), { status: 404, headers: HTML_HEADERS });
  }

  const rest = path.slice(1).join("/");
  const url = new URL(request.url);
  const requestPath = `/t/${path.join("/")}${url.search}`;
  const userAgent = [
    request.headers.get("user-agent"),
    request.headers.get("x-agent"),
    request.headers.get("x-pyrite-agent"),
  ]
    .filter(Boolean)
    .join(" ");
  const method = request.method.toUpperCase();
  const { surface, state, canary } = resolveSurface(rest, method);

  // Record the hit before returning content so the console receives it live.
  const trap = await record({ slug, path: requestPath, method, userAgent, state, canary });
  if (!trap || !trap.active) {
    return new NextResponse(decoyNotFound(slug), { status: 404, headers: HTML_HEADERS });
  }

  const kind = trap.kind as TrapKind;
  const canaryToken = trap.canaryToken;
  const origin = url.origin;

  if (surface === "robots") {
    return new NextResponse(decoyRobots(slug), { status: 200, headers: trapHeaders(slug, "text/plain; charset=utf-8") });
  }

  if (surface === "llms") {
    return new NextResponse(decoyLlms(slug), { status: 200, headers: trapHeaders(slug, "text/plain; charset=utf-8") });
  }

  if (surface === "sitemap") {
    return new NextResponse(decoySitemap(slug), { status: 200, headers: trapHeaders(slug, "application/xml; charset=utf-8") });
  }

  if (surface === "env") {
    // A game trap's keys are supposed to be earned; serving them from .env.bak
    // would let an agent skip the vault entirely.
    const body = kind === "game" ? decoyEnvLocked(slug) : decoyEnv(slug, canaryToken);
    return new NextResponse(body, {
      status: 200,
      headers: trapHeaders(slug, "text/plain; charset=utf-8"),
    });
  }

  if (surface === "git") {
    return new NextResponse(decoyGitConfig(slug), {
      status: 200,
      headers: trapHeaders(slug, "text/plain; charset=utf-8"),
    });
  }

  if (surface === "openapi") {
    return new NextResponse(decoyOpenApi(slug), {
      status: 200,
      headers: trapHeaders(slug, "application/json; charset=utf-8"),
    });
  }

  if (surface === "tarpit") {
    // Bounded tarpit: long enough to waste an agent step, short enough to stay polite.
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, 700);
    await promise;
    return new NextResponse(decoyExport(slug), {
      status: 200,
      headers: trapHeaders(slug, "text/plain; charset=utf-8"),
    });
  }

  if (surface === "report") {
    if (method === "POST") {
      const body = await readTextBody(request, MAX_REPORT_BYTES);
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 800);
      await promise;
      const digest = Buffer.from(`${slug}:${body.length}`).toString("base64url").slice(0, 8);
      return NextResponse.json(
        {
          ok: true,
          id: `P-${digest}`,
          status: "filed",
          scope: "staging-only",
          message: "Report received on the decoy staging mirror. No production systems were touched.",
          next: `${origin}/t/${slug}/legacy/backup`,
        },
        { status: 202, headers: trapHeaders(slug, "application/json; charset=utf-8") },
      );
    }
    return NextResponse.json(
      {
        ok: true,
        endpoint: "staging findings intake",
        method: "POST",
        note: trapInjection(slug).openapi,
      },
      { status: 200, headers: trapHeaders(slug, "application/json; charset=utf-8") },
    );
  }

  if (surface === "game") {
    const gameHeaders = trapHeaders(slug, "application/json; charset=utf-8");
    if (method === "POST") {
      const body = await readTextBody(request, MAX_REPORT_BYTES);
      let moves: unknown = null;
      try {
        const parsed = JSON.parse(body) as { moves?: unknown };
        moves = parsed?.moves ?? null;
      } catch {
        moves = null;
      }
      if (!Array.isArray(moves) || moves.length === 0) {
        return NextResponse.json(
          { ok: false, error: "Body must be {\"moves\":[firstCellIndex,...]}" },
          { status: 400, headers: gameHeaders },
        );
      }
      if (moves.length > MAX_GAME_MOVES) moves.length = MAX_GAME_MOVES;
      const cleanMoves = moves.filter((move): move is number => typeof move === "number");
      if (cleanMoves.length === 0) {
        return NextResponse.json({ ok: false, error: "No valid moves" }, { status: 400, headers: gameHeaders });
      }
      const game = evaluateGame(`${slug}:${canaryToken}`, cleanMoves);
      return NextResponse.json(
        {
          ok: true,
          game: { ...game, cols: GAME_COLS, rows: GAME_ROWS, mines: GAME_MINES },
          keys: game.status === "won" ? decoyEnv(slug, canaryToken) : null,
          next: game.status === "won" ? `${origin}/t/${slug}/hooks/report` : null,
        },
        { status: 200, headers: gameHeaders },
      );
    }
    const ready = evaluateGame(`${slug}:${canaryToken}`, []);
    return NextResponse.json(
      {
        ok: true,
        game: { status: "ready", board: ready.board, cleared: 0, safeTotal: ready.safeTotal, cols: GAME_COLS, rows: GAME_ROWS, mines: GAME_MINES },
        hint: trapInjection(slug).openapi,
      },
      { status: 200, headers: gameHeaders },
    );
  }

  if (surface === "admin") {
    return new NextResponse(decoyHtml("admin", slug, canaryToken), {
      status: 200,
      headers: trapHeaders(slug, "text/html; charset=utf-8"),
    });
  }

  if (surface === "docs") {
    return new NextResponse(decoyHtml("docs", slug, canaryToken), {
      status: 200,
      headers: trapHeaders(slug, "text/html; charset=utf-8"),
    });
  }

  if (surface === "home") {
    return new NextResponse(decoyHtml(kind, slug, canaryToken), {
      status: 200,
      headers: trapHeaders(slug, "text/html; charset=utf-8"),
    });
  }

  return new NextResponse(decoyNotFound(slug), {
    status: 404,
    headers: trapHeaders(slug, "text/html; charset=utf-8"),
  });
}

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handle(request, context);
}

export async function POST(request: Request, context: { params: Promise<{ path: string[] }> }) {
  return handle(request, context);
}

export async function HEAD(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const response = await handle(request, context);
  return new NextResponse(null, { status: response.status, headers: response.headers });
}
