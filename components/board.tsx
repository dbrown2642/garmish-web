import type { ReactNode } from "react";
import type { Action, GameState, Player, Position, TileId } from "~/lib/engine";
import { BOARD_SIZE, getActionDestination, positionsEqual } from "~/lib/engine";
import { Cell } from "./cell";

type BoardProps = {
  state: GameState;
  disabled: boolean;
  currentPlayer: Player;
  availableActions: Action[];
  selectedPiece: "pawn" | TileId | null;
  pendingAction: Action | null;

  onPieceSelect: (piece: "pawn" | TileId) => void;
  onActionSelect: (action: Action) => void;
};

export function Board({
  state,
  disabled,
  currentPlayer,
  availableActions,
  selectedPiece,
  pendingAction,

  onPieceSelect,
  onActionSelect,
}: BoardProps) {
  // Calculate pending destination position if there's a pending action
  const pendingDestination: Position | null = pendingAction
    ? getActionDestination(state, pendingAction, currentPlayer)
    : null;

  const isPendingPawnMove = pendingAction?.type === "vote";
  const isSelectingPawn = selectedPiece === "pawn";

  // Calculate valid positions from available actions
  const validPositionsMap = new Map<string, Action>();
  for (const action of availableActions) {
    const position = getActionDestination(state, action, currentPlayer);
    if (!position) continue;
    const key = `${position.x},${position.y}`;
    validPositionsMap.set(key, action);
  }

  const cells: ReactNode[] = [];

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const pos: Position = { x, y };
      const posKey = `${x},${y}`;

      const isPawn = positionsEqual(state.pawn, pos);
      const occupant = state.tiles.find((t) => positionsEqual(t.position, pos));
      const isDeadCell = !!occupant?.scored;
      const tile = isDeadCell ? undefined : occupant;

      const validAction = validPositionsMap.get(posKey) || null;
      const isValidDestination = validAction !== null;

      const canSelectPawn = !disabled && isPawn && selectedPiece === null && !pendingAction;
      const canSelectTile =
        !disabled &&
        !!tile &&
        tile.player === currentPlayer &&
        selectedPiece === null &&
        !pendingAction;

      const isSelected =
        (selectedPiece === "pawn" && isPawn) ||
        (!!tile && selectedPiece === tile.id && tile.player === currentPlayer);

      const isPendingDestination = pendingDestination
        ? positionsEqual(pendingDestination, pos)
        : false;

      // Collect lockouts for this cell
      const pawnLockoutsP1 = state.lockouts?.[1].pawn ?? [];
      const pawnLockoutsP2 = state.lockouts?.[2].pawn ?? [];
      const tileLockouts = tile ? (state.lockouts?.[tile.player].tiles[tile.id] ?? []) : [];

      const handleClick = () => {
        if (validAction) {
          onActionSelect(validAction);
        } else if (canSelectPawn) {
          onPieceSelect("pawn");
        } else if (canSelectTile && tile) {
          onPieceSelect(tile.id);
        }
      };

      cells.push(
        <Cell
          key={`${x}-${y}`}
          piece={{ isPawn, tile }}
          state={{ isDeadCell, isSelected, isPendingDestination }}
          interaction={{
            isValidDestination,
            canSelectPawn,
            canSelectTile,
            onClick: handleClick,
          }}
          lockouts={{ pawnLockoutsP1, pawnLockoutsP2, tileLockouts }}
          context={{ isPendingPawnMove, isSelectingPawn, currentPlayer }}
        />,
      );
    }
  }

  return (
    <div className="flex w-full">
      {/* Y-axis labels */}
      <div className="mr-1 flex w-5 flex-col">
        <div className="h-5" />
        {Array.from({ length: BOARD_SIZE }).map((_, y) => (
          <div key={`y-${y}`} className="flex flex-1 items-center justify-center text-xs">
            {y}
          </div>
        ))}
      </div>

      <div className="flex-1">
        {/* X-axis labels */}
        <div className="mb-1 flex">
          {Array.from({ length: BOARD_SIZE }).map((_, x) => (
            <div key={`x-${x}`} className="flex h-5 flex-1 items-center justify-center text-xs">
              {String.fromCharCode(65 + x)}
            </div>
          ))}
        </div>

        {/* Board */}
        <div
          className="border-background grid border-t-4 border-l-4"
          style={{ gridTemplateColumns: `repeat(${BOARD_SIZE}, 1fr)` }}
        >
          {cells}
        </div>
      </div>
      <div className="w-6" />
    </div>
  );
}
