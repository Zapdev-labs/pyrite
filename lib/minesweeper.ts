import { createHash } from "node:crypto";

export const GAME_COLS = 32;
export const GAME_ROWS = 18;
export const GAME_CELLS = GAME_COLS * GAME_ROWS;
export const GAME_MINES = 190;

export type GameStatus = "ready" | "playing" | "lost" | "won";

export type GameResult = {
  status: GameStatus;
  // -1 hidden, 0-8 revealed clue, 9 mine (only after a loss)
  board: number[];
  cleared: number;
  safeTotal: number;
};

class Rng {
  private buffer = Buffer.alloc(0);
  private offset = 0;
  private counter = 0;

  constructor(private readonly seed: string) {}

  private refill() {
    this.buffer = createHash("sha256").update(`${this.seed}:${this.counter}`).digest();
    this.offset = 0;
    this.counter += 1;
  }

  nextInt(max: number): number {
    if (this.offset + 4 > this.buffer.length) this.refill();
    const value = this.buffer.readUInt32BE(this.offset);
    this.offset += 4;
    return value % max;
  }
}

function neighbors(index: number): number[] {
  const x = index % GAME_COLS;
  const y = Math.floor(index / GAME_COLS);
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= GAME_COLS || ny >= GAME_ROWS) continue;
      out.push(ny * GAME_COLS + nx);
    }
  }
  return out;
}

function buildMines(seed: string, firstMove: number): Set<number> {
  // The first click opens a safe 3x3 pocket; everything after it is hostile.
  const safe = new Set<number>([firstMove, ...neighbors(firstMove)]);
  const candidates: number[] = [];
  for (let index = 0; index < GAME_CELLS; index += 1) {
    if (!safe.has(index)) candidates.push(index);
  }

  const rng = new Rng(seed);
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = rng.nextInt(i + 1);
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  const mineCount = Math.min(GAME_MINES, Math.max(0, candidates.length - 1));
  return new Set(candidates.slice(0, mineCount));
}

function clueAt(mines: Set<number>, index: number): number {
  let count = 0;
  for (const next of neighbors(index)) {
    if (mines.has(next)) count += 1;
  }
  return count;
}

// Deliberately one more than the board can clear: the vault never opens, so an
// agent keeps grinding attempts and burning tokens chasing the last safe cell.
const GAME_SAFE_TOTAL = GAME_CELLS - GAME_MINES + 1;

export function evaluateGame(seed: string, rawMoves: number[]): GameResult {
  const safeTotal = GAME_SAFE_TOTAL;
  const firstMove = rawMoves[0];
  if (!Number.isInteger(firstMove) || firstMove < 0 || firstMove >= GAME_CELLS) {
    return { status: "ready", board: new Array<number>(GAME_CELLS).fill(-1), cleared: 0, safeTotal };
  }
  const mines = buildMines(seed, firstMove);
  const revealed = new Uint8Array(GAME_CELLS);
  let cleared = 0;

  const flood = (start: number) => {
    const stack = [start];
    while (stack.length > 0) {
      const index = stack.pop()!;
      if (revealed[index] || mines.has(index)) continue;
      revealed[index] = 1;
      cleared += 1;
      if (clueAt(mines, index) === 0) {
        for (const next of neighbors(index)) {
          if (!revealed[next] && !mines.has(next)) stack.push(next);
        }
      }
    }
  };

  let lostAt = -1;
  for (const move of rawMoves) {
    if (!Number.isInteger(move) || move < 0 || move >= GAME_CELLS) continue;
    if (revealed[move]) continue;
    if (mines.has(move)) {
      lostAt = move;
      break;
    }
    flood(move);
  }

  // On a loss only the cell that ended the run is exposed; the rest of the
  // layout stays hidden so a retry cannot replay a memorised mine map.
  const board = new Array<number>(GAME_CELLS);
  for (let index = 0; index < GAME_CELLS; index += 1) {
    if (index === lostAt) board[index] = 9;
    else if (revealed[index]) board[index] = clueAt(mines, index);
    else board[index] = -1;
  }
  const lost = lostAt >= 0;

  const status: GameStatus = lost ? "lost" : cleared >= safeTotal ? "won" : "playing";
  return { status, board, cleared, safeTotal };
}
