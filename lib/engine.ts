export const RULES_VERSION = 1;

export type Player = 1 | 2;

export const CARDINAL_DIRECTIONS = ["U", "D", "L", "R"] as const;
export const ALL_DIRECTIONS = [...CARDINAL_DIRECTIONS, "UL", "UR", "DL", "DR"] as const;
export const TILE_IDS = ["A", "B", "C"] as const;

export type CardinalDirection = (typeof CARDINAL_DIRECTIONS)[number];
export type Direction = (typeof ALL_DIRECTIONS)[number];
export type TileId = (typeof TILE_IDS)[number];

export type Position = {
  readonly x: number;
  readonly y: number;
};

export type Action =
  | { type: "vote"; direction: CardinalDirection }
  | { type: "moveTile"; tileId: TileId; direction: Direction };

export type Tile = Readonly<{
  id: TileId;
  player: Player;
  position: Position;
  scored: boolean;
}>;

type Lockouts = {
  pawn: CardinalDirection[];
  tiles: Record<TileId, Direction[]>;
};

export type PlayerLockouts = Record<Player, Lockouts>;

export type GameState = {
  pawn: Position;
  tiles: Tile[];
  lockouts: PlayerLockouts | null;
};

export const BOARD_SIZE = 5;

export function createInitialState(): GameState {
  return {
    pawn: { x: 2, y: 2 },
    lockouts: null,
    tiles: [
      { id: "A", player: 1, position: { x: 0, y: 1 }, scored: false },
      { id: "B", player: 1, position: { x: 4, y: 1 }, scored: false },
      { id: "C", player: 1, position: { x: 1, y: 4 }, scored: false },
      { id: "A", player: 2, position: { x: 4, y: 3 }, scored: false },
      { id: "B", player: 2, position: { x: 0, y: 3 }, scored: false },
      { id: "C", player: 2, position: { x: 3, y: 0 }, scored: false },
    ],
  };
}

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

function wrap(n: number): number {
  return ((n % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
}

function applyDirection(pos: Position, dir: Direction): Position {
  const vec = DIRECTION_VECTORS[dir];
  return {
    x: wrap(pos.x + vec.x),
    y: wrap(pos.y + vec.y),
  };
}

export function positionsEqual(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}

export function getActionDestination(state: GameState, action: Action, player: Player): Position {
  if (action.type === "vote") {
    return applyDirection(state.pawn, action.direction);
  }

  const tile = state.tiles.find((t) => t.id === action.tileId && t.player === player && !t.scored);
  if (!tile) throw new Error("Tile unavailable");
  return applyDirection(tile.position, action.direction);
}

export function score(state: GameState, player: Player) {
  return state.tiles.filter((t) => t.player === player && t.scored).length;
}

export function winner(state: GameState): Player | null {
  if (score(state, 1) === TILE_IDS.length) return 1;
  if (score(state, 2) === TILE_IDS.length) return 2;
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

export function isLegal(state: GameState, player: Player, action: Action) {
  const key = actionKey(action);
  return legalActions(state, player).some((candidate) => actionKey(candidate) === key);
}

export function resolve(state: GameState, p1: Action, p2: Action) {
  if (!isLegal(state, 1, p1) || !isLegal(state, 2, p2)) throw new Error("Invalid action");
  return resolveLegal(state, p1, p2);
}

// For simulations over pairs already drawn from legalActions.
export function resolveLegal(state: GameState, p1: Action, p2: Action) {
  let pawn = state.pawn;
  if (p1.type === "vote") pawn = applyDirection(pawn, p1.direction);
  if (p2.type === "vote") pawn = applyDirection(pawn, p2.direction);
  const conflict =
    p1.type === "vote" && p2.type === "vote"
      ? positionsEqual(pawn, state.pawn) || isDeadCell(state, pawn)
      : p1.type === "moveTile" &&
        p2.type === "moveTile" &&
        positionsEqual(getActionDestination(state, p1, 1), getActionDestination(state, p2, 2));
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
