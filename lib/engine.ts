// ============================================================================
// TYPES
// ============================================================================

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

export type PlayerLockouts = { 1: Lockouts; 2: Lockouts };

export type GameState = {
  pawn: Position;
  tiles: Tile[];
  scores: { 1: number; 2: number };
  winner: Player | null;
  lockouts: PlayerLockouts | null;
};

/**
 * TODO: Tech debt - Remove after localStorage migration to Convex is complete.
 * TurnState is only needed for localStorage-based sequential turn flow (P1 submits, then P2).
 * Convex uses simultaneous submission and doesn't need phase tracking or pending actions.
 */
export type TurnState = {
  gameState: GameState;
  phase: "p1-action" | "p2-action";
  p1PendingAction: Action | null;
};

export type SubmitActionResult = {
  turnState: TurnState;
  turnCompleted: boolean;
};

type ResolutionResult = {
  newState: GameState;
  lockout: boolean;
};

// ============================================================================
// CONSTANTS
// ============================================================================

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

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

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

function createEmptyLockouts(): PlayerLockouts {
  return {
    1: { pawn: [], tiles: { A: [], B: [], C: [] } },
    2: { pawn: [], tiles: { A: [], B: [], C: [] } },
  };
}

function cloneLockouts(lockouts: PlayerLockouts): PlayerLockouts {
  return {
    1: {
      pawn: [...lockouts[1].pawn],
      tiles: {
        A: [...lockouts[1].tiles.A],
        B: [...lockouts[1].tiles.B],
        C: [...lockouts[1].tiles.C],
      },
    },
    2: {
      pawn: [...lockouts[2].pawn],
      tiles: {
        A: [...lockouts[2].tiles.A],
        B: [...lockouts[2].tiles.B],
        C: [...lockouts[2].tiles.C],
      },
    },
  };
}

// ============================================================================
// INITIALIZATION
// ============================================================================

export function createInitialState(): GameState {
  return {
    pawn: { ...INITIAL_PAWN },
    tiles: INITIAL_TILES.map((t) => ({ ...t, position: { ...t.position } })),
    scores: { 1: 0, 2: 0 },
    winner: null,
    lockouts: null,
  };
}

/**
 * TODO: Tech debt - Remove after localStorage migration.
 * Only needed for localStorage sequential turn management.
 */
export function createInitialTurnState(gameState: GameState): TurnState {
  return {
    gameState,
    phase: "p1-action",
    p1PendingAction: null,
  };
}

// ============================================================================
// DEAD CELLS
// ============================================================================

export function getDeadCells(state: GameState): Position[] {
  return state.tiles.filter((t) => t.scored).map((t) => t.position);
}

export function isDeadCell(state: GameState, pos: Position): boolean {
  return getDeadCells(state).some((dead) => positionsEqual(dead, pos));
}

// ============================================================================
// VALIDATION & AVAILABLE MOVES
// ============================================================================

export function getActionDestination(
  state: GameState,
  action: Action,
  player: Player,
): Position | null {
  if (action.type === "vote") {
    return applyDirection(state.pawn, action.direction);
  }

  const tile = state.tiles.find((t) => t.id === action.tileId && t.player === player && !t.scored);
  if (!tile) return null;
  return applyDirection(tile.position, action.direction);
}

export function getLockoutsForCell(
  state: GameState,
  pos: Position,
  tile: Tile | undefined,
): {
  pawnLockoutsP1: CardinalDirection[];
  pawnLockoutsP2: CardinalDirection[];
  tileLockouts: Direction[];
} {
  const isPawn = positionsEqual(state.pawn, pos);
  const lockouts = state.lockouts;

  return {
    pawnLockoutsP1: isPawn && lockouts ? lockouts[1].pawn : [],
    pawnLockoutsP2: isPawn && lockouts ? lockouts[2].pawn : [],
    tileLockouts: tile && lockouts ? lockouts[tile.player].tiles[tile.id] : [],
  };
}

export function getValidPawnDirections(state: GameState, player: Player): CardinalDirection[] {
  const deadCells = getDeadCells(state);
  return CARDINAL_DIRECTIONS.filter((dir) => {
    if (state.lockouts?.[player].pawn.includes(dir)) return false;
    const dest = applyDirection(state.pawn, dir);
    if (deadCells.some((dead) => positionsEqual(dead, dest))) return false;
    return true;
  });
}

export function getValidTileMoves(
  state: GameState,
  player: Player,
): { tileId: TileId; direction: Direction; destination: Position }[] {
  const playerTiles = state.tiles.filter((t) => t.player === player && !t.scored);
  const opponentTiles = state.tiles.filter((t) => t.player !== player && !t.scored);
  const moves: { tileId: TileId; direction: Direction; destination: Position }[] = [];
  const deadCells = getDeadCells(state);

  for (const tile of playerTiles) {
    const lockedDirections = state.lockouts?.[player].tiles[tile.id] ?? [];
    for (const dir of ALL_DIRECTIONS) {
      if (lockedDirections.includes(dir)) continue;
      const destination = applyDirection(tile.position, dir);
      if (deadCells.some((dead) => positionsEqual(dead, destination))) continue;
      const ownTileAtDest = playerTiles.some(
        (t) => t.id !== tile.id && positionsEqual(t.position, destination),
      );
      if (ownTileAtDest) continue;
      const opponentTileAtDest = opponentTiles.some((t) => positionsEqual(t.position, destination));
      if (opponentTileAtDest) continue;
      moves.push({ tileId: tile.id, direction: dir, destination });
    }
  }

  return moves;
}

export function getAvailableActions(turnState: TurnState, player: Player): Action[] {
  const actions: Action[] = [];

  const validPawnDirs = getValidPawnDirections(turnState.gameState, player);
  for (const dir of validPawnDirs) {
    actions.push({ type: "vote", direction: dir });
  }

  const validTileMoves = getValidTileMoves(turnState.gameState, player);
  for (const move of validTileMoves) {
    actions.push({
      type: "moveTile",
      tileId: move.tileId,
      direction: move.direction,
    });
  }

  return actions;
}

export function isValidAction(turnState: TurnState, player: Player, action: Action): boolean {
  const availableActions = getAvailableActions(turnState, player);

  return availableActions.some((a) => {
    if (a.type !== action.type) return false;

    if (a.type === "vote" && action.type === "vote") {
      return a.direction === action.direction;
    }

    if (a.type === "moveTile" && action.type === "moveTile") {
      return a.tileId === action.tileId && a.direction === action.direction;
    }

    return false;
  });
}

// ============================================================================
// CORE GAME RULES - RESOLUTION
// ============================================================================

export function resolve(state: GameState, p1Action: Action, p2Action: Action): ResolutionResult {
  const newState: GameState = {
    pawn: { ...state.pawn },
    tiles: state.tiles.map((t) => ({ ...t, position: { ...t.position } })),
    scores: { ...state.scores },
    winner: state.winner,
    lockouts: state.lockouts ? cloneLockouts(state.lockouts) : null,
  };

  let lockout = false;

  // Case A: Both voted
  if (p1Action.type === "vote" && p2Action.type === "vote") {
    const dir1 = p1Action.direction;
    const dir2 = p2Action.direction;

    if (dir1 === dir2) {
      // Same direction: move 2 spaces
      const vec = DIRECTION_VECTORS[dir1];
      const dest = {
        x: wrap(state.pawn.x + vec.x * 2),
        y: wrap(state.pawn.y + vec.y * 2),
      };
      if (isDeadCell(state, dest)) {
        lockout = true;
        if (!newState.lockouts) newState.lockouts = createEmptyLockouts();
        newState.lockouts[1].pawn.push(dir1);
        newState.lockouts[2].pawn.push(dir2);
      } else {
        newState.pawn = dest;
      }
    } else if (areOppositeDirections(dir1, dir2)) {
      // Opposite: lockout
      lockout = true;
      if (!newState.lockouts) newState.lockouts = createEmptyLockouts();
      newState.lockouts[1].pawn.push(dir1);
      newState.lockouts[2].pawn.push(dir2);
    } else {
      // Different: diagonal (vector sum)
      const vec1 = DIRECTION_VECTORS[dir1];
      const vec2 = DIRECTION_VECTORS[dir2];
      const sum = addVectors(vec1, vec2);
      const dest = {
        x: wrap(state.pawn.x + sum.x),
        y: wrap(state.pawn.y + sum.y),
      };
      if (isDeadCell(state, dest)) {
        lockout = true;
        if (!newState.lockouts) newState.lockouts = createEmptyLockouts();
        newState.lockouts[1].pawn.push(dir1);
        newState.lockouts[2].pawn.push(dir2);
      } else {
        newState.pawn = dest;
      }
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
      if (!newState.lockouts) newState.lockouts = createEmptyLockouts();
      newState.lockouts[1].tiles[p1Action.tileId].push(p1Action.direction);
      newState.lockouts[2].tiles[p2Action.tileId].push(p2Action.direction);
    } else {
      // Check blocking for each tile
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

      if (tile1Blocked && tile2Blocked && state.lockouts !== null) {
        lockout = true;
      }
    }
  }

  // Case C: One voted, one moved tile
  else if (p1Action.type === "vote" && p2Action.type === "moveTile") {
    newState.pawn = applyDirection(state.pawn, p1Action.direction);

    const tile = newState.tiles.find((t) => t.player === 2 && t.id === p2Action.tileId)!;
    const dest = applyDirection(tile.position, p2Action.direction);

    const blocked = newState.tiles.some(
      (t) => t.player === 1 && !t.scored && positionsEqual(t.position, dest),
    );

    if (!blocked) {
      tile.position = dest;
    }
  } else if (p1Action.type === "moveTile" && p2Action.type === "vote") {
    newState.pawn = applyDirection(state.pawn, p2Action.direction);

    const tile = newState.tiles.find((t) => t.player === 1 && t.id === p1Action.tileId)!;
    const dest = applyDirection(tile.position, p1Action.direction);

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

    if (newState.scores[1] === 3) {
      newState.winner = 1;
    } else if (newState.scores[2] === 3) {
      newState.winner = 2;
    }

    newState.lockouts = null;
  }

  return { newState, lockout };
}

// ============================================================================
// TURN MANAGEMENT
// ============================================================================
// TODO: Tech debt - Remove this entire section after localStorage migration.
// These functions (getCurrentPlayer, submitAction) are only needed for
// localStorage sequential turn flow. Convex handles turn management in mutations.

export function getCurrentPlayer(turnState: TurnState): Player {
  return turnState.phase === "p1-action" ? 1 : 2;
}

export function submitAction(
  turnState: TurnState,
  player: Player,
  action: Action,
): SubmitActionResult {
  const currentPlayer = getCurrentPlayer(turnState);
  if (player !== currentPlayer) {
    throw new Error(`Not ${player === 1 ? "player 1" : "player 2"}'s turn`);
  }

  if (!isValidAction(turnState, player, action)) {
    throw new Error("Invalid action");
  }

  if (turnState.phase === "p1-action") {
    return {
      turnState: {
        gameState: turnState.gameState,
        phase: "p2-action",
        p1PendingAction: action,
      },
      turnCompleted: false,
    };
  }

  if (turnState.phase === "p2-action" && turnState.p1PendingAction) {
    const { newState } = resolve(turnState.gameState, turnState.p1PendingAction, action);

    return {
      turnState: {
        gameState: newState,
        phase: "p1-action",
        p1PendingAction: null,
      },
      turnCompleted: true,
    };
  }

  throw new Error("Invalid turn state");
}
