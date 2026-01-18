// Types

export type Player = 1 | 2;

export type CardinalDirection = "U" | "D" | "L" | "R";
export type DiagonalDirection = "UL" | "UR" | "DL" | "DR";
export type Direction = CardinalDirection | DiagonalDirection;

export type TileId = "A" | "B" | "C";

export type Position = {
  x: number;
  y: number;
};

export type Action =
  | { type: "vote"; direction: CardinalDirection }
  | { type: "moveTile"; tileId: TileId; direction: Direction };

export type Tile = {
  id: TileId;
  player: Player;
  position: Position;
  scored: boolean;
};

export type TileLockouts = Record<TileId, Direction[]>;

export type Lockouts = {
  pawn: CardinalDirection[];
  tiles: TileLockouts;
};

export type GameState = {
  pawn: Position;
  tiles: Tile[];
  scores: { 1: number; 2: number };
  winner: Player | null;
  lockouts: { 1: Lockouts; 2: Lockouts };
};

// Constants

export const BOARD_SIZE = 5;

export const INITIAL_PAWN: Position = { x: 2, y: 2 };

export const INITIAL_TILES: Tile[] = [
  { id: "A", player: 1, position: { x: 0, y: 1 }, scored: false },
  { id: "B", player: 1, position: { x: 4, y: 1 }, scored: false },
  { id: "C", player: 1, position: { x: 1, y: 4 }, scored: false },
  { id: "A", player: 2, position: { x: 4, y: 3 }, scored: false },
  { id: "B", player: 2, position: { x: 0, y: 3 }, scored: false },
  { id: "C", player: 2, position: { x: 3, y: 0 }, scored: false },
];

export const CARDINAL_DIRECTIONS: CardinalDirection[] = ["U", "D", "L", "R"];
export const ALL_DIRECTIONS: Direction[] = ["U", "D", "L", "R", "UL", "UR", "DL", "DR"];

const DIRECTION_VECTORS: Record<Direction, Position> = {
  U: { x: 0, y: -1 },
  D: { x: 0, y: 1 },
  L: { x: -1, y: 0 },
  R: { x: 1, y: 0 },
  UL: { x: -1, y: -1 },
  UR: { x: 1, y: -1 },
  DL: { x: -1, y: 1 },
  DR: { x: 1, y: 1 },
};

// Helpers

export function wrap(n: number): number {
  return ((n % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
}

export function applyDirection(pos: Position, dir: Direction): Position {
  const vec = DIRECTION_VECTORS[dir];
  return {
    x: wrap(pos.x + vec.x),
    y: wrap(pos.y + vec.y),
  };
}

export function positionsEqual(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}

export function createInitialState(): GameState {
  return {
    pawn: { ...INITIAL_PAWN },
    tiles: INITIAL_TILES.map((t) => ({ ...t, position: { ...t.position } })),
    scores: { 1: 0, 2: 0 },
    winner: null,
    lockouts: {
      1: { pawn: [], tiles: { A: [], B: [], C: [] } },
      2: { pawn: [], tiles: { A: [], B: [], C: [] } },
    },
  };
}

// Valid moves

export function getValidPawnDirections(state: GameState, player: Player): CardinalDirection[] {
  return CARDINAL_DIRECTIONS.filter((dir) => !state.lockouts[player].pawn.includes(dir));
}

export function getValidTileMoves(
  state: GameState,
  player: Player,
): { tileId: TileId; direction: Direction; destination: Position }[] {
  const playerTiles = state.tiles.filter((t) => t.player === player && !t.scored);

  const moves: { tileId: TileId; direction: Direction; destination: Position }[] = [];

  for (const tile of playerTiles) {
    const lockedDirections = state.lockouts[player].tiles[tile.id];
    for (const dir of ALL_DIRECTIONS) {
      if (lockedDirections.includes(dir)) continue;
      const destination = applyDirection(tile.position, dir);
      moves.push({ tileId: tile.id, direction: dir, destination });
    }
  }

  return moves;
}

// Resolution

function areOppositeDirections(a: CardinalDirection, b: CardinalDirection): boolean {
  return (
    (a === "U" && b === "D") ||
    (a === "D" && b === "U") ||
    (a === "L" && b === "R") ||
    (a === "R" && b === "L")
  );
}

function addVectors(a: Position, b: Position): Position {
  return { x: a.x + b.x, y: a.y + b.y };
}

type ResolutionResult = {
  newState: GameState;
  lockout: boolean;
};

export function resolve(state: GameState, p1Action: Action, p2Action: Action): ResolutionResult {
  const newState: GameState = {
    pawn: { ...state.pawn },
    tiles: state.tiles.map((t) => ({ ...t, position: { ...t.position } })),
    scores: { ...state.scores },
    winner: state.winner,
    lockouts: {
      1: {
        pawn: [...state.lockouts[1].pawn],
        tiles: {
          A: [...state.lockouts[1].tiles.A],
          B: [...state.lockouts[1].tiles.B],
          C: [...state.lockouts[1].tiles.C],
        },
      },
      2: {
        pawn: [...state.lockouts[2].pawn],
        tiles: {
          A: [...state.lockouts[2].tiles.A],
          B: [...state.lockouts[2].tiles.B],
          C: [...state.lockouts[2].tiles.C],
        },
      },
    },
  };

  let lockout = false;

  // Case A: Both voted
  if (p1Action.type === "vote" && p2Action.type === "vote") {
    const dir1 = p1Action.direction;
    const dir2 = p2Action.direction;

    if (dir1 === dir2) {
      // Same direction: move 2 spaces
      const vec = DIRECTION_VECTORS[dir1];
      newState.pawn = {
        x: wrap(state.pawn.x + vec.x * 2),
        y: wrap(state.pawn.y + vec.y * 2),
      };
    } else if (areOppositeDirections(dir1, dir2)) {
      // Opposite: lockout
      lockout = true;
      newState.lockouts[1].pawn.push(dir1);
      newState.lockouts[2].pawn.push(dir2);
    } else {
      // Different: diagonal (vector sum)
      const vec1 = DIRECTION_VECTORS[dir1];
      const vec2 = DIRECTION_VECTORS[dir2];
      const sum = addVectors(vec1, vec2);
      newState.pawn = {
        x: wrap(state.pawn.x + sum.x),
        y: wrap(state.pawn.y + sum.y),
      };
    }
  }

  // Case B: Both moved tiles
  else if (p1Action.type === "moveTile" && p2Action.type === "moveTile") {
    const tile1 = newState.tiles.find((t) => t.player === 1 && t.id === p1Action.tileId)!;
    const tile2 = newState.tiles.find((t) => t.player === 2 && t.id === p2Action.tileId)!;

    const dest1 = applyDirection(tile1.position, p1Action.direction);
    const dest2 = applyDirection(tile2.position, p2Action.direction);

    if (positionsEqual(dest1, dest2)) {
      // Same destination: lockout
      lockout = true;
      newState.lockouts[1].tiles[p1Action.tileId].push(p1Action.direction);
      newState.lockouts[2].tiles[p2Action.tileId].push(p2Action.direction);
    } else {
      // Check blocking for each tile
      // Tile is blocked if destination has opponent tile that didn't move
      const tile1Blocked = newState.tiles.some(
        (t) =>
          t.player === 2 &&
          !t.scored &&
          positionsEqual(t.position, dest1) &&
          !(t.id === p2Action.tileId),
      );

      const tile2Blocked = newState.tiles.some(
        (t) =>
          t.player === 1 &&
          !t.scored &&
          positionsEqual(t.position, dest2) &&
          !(t.id === p1Action.tileId),
      );

      if (!tile1Blocked) {
        tile1.position = dest1;
      }
      if (!tile2Blocked) {
        tile2.position = dest2;
      }
    }
  }

  // Case C: One voted, one moved tile
  else if (p1Action.type === "vote" && p2Action.type === "moveTile") {
    // Pawn moves 1 space in voted direction
    newState.pawn = applyDirection(state.pawn, p1Action.direction);

    // Tile attempts to move
    const tile = newState.tiles.find((t) => t.player === 2 && t.id === p2Action.tileId)!;
    const dest = applyDirection(tile.position, p2Action.direction);

    // Blocked if destination has opponent tile
    const blocked = newState.tiles.some(
      (t) => t.player === 1 && !t.scored && positionsEqual(t.position, dest),
    );

    if (!blocked) {
      tile.position = dest;
    }
  } else if (p1Action.type === "moveTile" && p2Action.type === "vote") {
    // Pawn moves 1 space in voted direction
    newState.pawn = applyDirection(state.pawn, p2Action.direction);

    // Tile attempts to move
    const tile = newState.tiles.find((t) => t.player === 1 && t.id === p1Action.tileId)!;
    const dest = applyDirection(tile.position, p1Action.direction);

    // Blocked if destination has opponent tile
    const blocked = newState.tiles.some(
      (t) => t.player === 2 && !t.scored && positionsEqual(t.position, dest),
    );

    if (!blocked) {
      tile.position = dest;
    }
  }

  // Scoring phase (only if no lockout)
  if (!lockout) {
    for (const tile of newState.tiles) {
      if (!tile.scored && positionsEqual(newState.pawn, tile.position)) {
        tile.scored = true;
        newState.scores[tile.player]++;
      }
    }

    // Check win condition
    if (newState.scores[1] === 3) {
      newState.winner = 1;
    } else if (newState.scores[2] === 3) {
      newState.winner = 2;
    }

    // Clear lockouts on successful resolution
    newState.lockouts = {
      1: { pawn: [], tiles: { A: [], B: [], C: [] } },
      2: { pawn: [], tiles: { A: [], B: [], C: [] } },
    };
  }

  return { newState, lockout };
}
