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
  lockouts: PlayerLockouts | null;
};
export const BOARD_SIZE = 5;

const INITIAL_PAWN: Position = { x: 2, y: 2 };

const INITIAL_TILES: Tile[] = [
  { id: "A", player: 1, position: { x: 0, y: 1 }, scored: false },
  { id: "B", player: 1, position: { x: 4, y: 1 }, scored: false },
  { id: "C", player: 1, position: { x: 1, y: 4 }, scored: false },
  { id: "A", player: 2, position: { x: 4, y: 3 }, scored: false },
  { id: "B", player: 2, position: { x: 0, y: 3 }, scored: false },
  { id: "C", player: 2, position: { x: 3, y: 0 }, scored: false },
];

const CARDINAL_DIRECTIONS: CardinalDirection[] = ["U", "D", "L", "R"];
const ALL_DIRECTIONS: Direction[] = ["U", "D", "L", "R", "UL", "UR", "DL", "DR"];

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

export function createInitialState(): GameState {
  return {
    pawn: { ...INITIAL_PAWN },
    tiles: INITIAL_TILES.map((t) => ({ ...t, position: { ...t.position } })),
    lockouts: null,
  };
}

export function score(state: GameState, player: Player) {
  return state.tiles.filter((t) => t.player === player && t.scored).length;
}

export function winner(state: GameState): Player | null {
  if (score(state, 1) === 3) return 1;
  if (score(state, 2) === 3) return 2;
  return null;
}

function isDeadCell(state: GameState, pos: Position) {
  return state.tiles.some((t) => t.scored && positionsEqual(t.position, pos));
}

export function legalActions(state: GameState, player: Player): Action[] {
  if (winner(state)) return [];
  const actions: Action[] = [];
  const locked = state.lockouts?.[player];
  for (const direction of CARDINAL_DIRECTIONS) {
    if (locked?.pawn.includes(direction)) continue;
    if (!isDeadCell(state, applyDirection(state.pawn, direction)))
      actions.push({ type: "vote", direction });
  }
  for (const tile of state.tiles) {
    if (tile.player !== player || tile.scored) continue;
    for (const direction of ALL_DIRECTIONS) {
      if (locked?.tiles[tile.id].includes(direction)) continue;
      const dest = applyDirection(tile.position, direction);
      if (!state.tiles.some((t) => positionsEqual(t.position, dest)))
        actions.push({ type: "moveTile", tileId: tile.id, direction });
    }
  }
  return actions;
}

export function actionKey(action: Action) {
  return action.type === "vote"
    ? `vote:${action.direction}`
    : `tile:${action.tileId}:${action.direction}`;
}

function block(
  action: Action,
  previous: Lockouts = { pawn: [], tiles: { A: [], B: [], C: [] } },
): Lockouts {
  if (action.type === "vote") return { ...previous, pawn: [...previous.pawn, action.direction] };
  const { tileId, direction } = action;
  return {
    ...previous,
    tiles: { ...previous.tiles, [tileId]: [...previous.tiles[tileId], direction] },
  };
}

export function clearExhaustedLockouts(state: GameState): GameState {
  if (state.lockouts && (!legalActions(state, 1).length || !legalActions(state, 2).length))
    return { ...state, lockouts: null };
  return state;
}

// Both actions must be legal on the same starting board.
export function resolve(state: GameState, p1: Action, p2: Action) {
  let pawn = state.pawn;
  if (p1.type === "vote") pawn = applyDirection(pawn, p1.direction);
  if (p2.type === "vote") pawn = applyDirection(pawn, p2.direction);
  const conflict =
    p1.type === "vote" && p2.type === "vote"
      ? positionsEqual(pawn, state.pawn) || isDeadCell(state, pawn)
      : p1.type === "moveTile" &&
        p2.type === "moveTile" &&
        positionsEqual(getActionDestination(state, p1, 1)!, getActionDestination(state, p2, 2)!);
  if (conflict) {
    const lockouts = { 1: block(p1, state.lockouts?.[1]), 2: block(p2, state.lockouts?.[2]) };
    return { newState: clearExhaustedLockouts({ ...state, lockouts }), lockout: true };
  }
  const tiles = state.tiles.map((tile) => {
    const action = tile.player === 1 ? p1 : p2;
    const position =
      action.type === "moveTile" && action.tileId === tile.id
        ? applyDirection(tile.position, action.direction)
        : tile.position;
    return { ...tile, position, scored: tile.scored || positionsEqual(position, pawn) };
  });
  return { newState: { pawn, tiles, lockouts: null }, lockout: false };
}
