import {
  ALL_DIRECTIONS,
  CARDINAL_DIRECTIONS,
  TILE_IDS,
  type BlockedMove,
  type Player,
  type TileId,
} from "./engine";

export type LegacyLockouts = Record<Player, { pawn: string[]; tiles: Record<TileId, string[]> }>;

export function legacyBlocks(lockouts: LegacyLockouts | null) {
  const moves: BlockedMove[] = [];
  for (const player of [1, 2] as const) {
    const locks = lockouts?.[player];
    if (!locks) continue;
    for (const direction of CARDINAL_DIRECTIONS) {
      if (locks.pawn?.includes(direction))
        moves.push({ player, action: { type: "vote", direction } });
    }
    for (const tileId of TILE_IDS)
      for (const direction of ALL_DIRECTIONS) {
        if (locks.tiles?.[tileId]?.includes(direction))
          moves.push({ player, action: { type: "moveTile", tileId, direction } });
      }
  }
  return moves;
}
