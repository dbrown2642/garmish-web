import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import type { Action, GameState, Player, Position, TileId } from "~/lib/game";
import { applyDirection, BOARD_SIZE, positionsEqual } from "~/lib/game";

type ValidMove = {
  position: Position;
  type: "pawn" | "tile";
  tileId?: TileId;
};

type BoardProps = {
  state: GameState;
  currentPlayer: Player;
  validMoves: ValidMove[];
  selectedPiece: "pawn" | TileId | null;
  pendingAction: Action | null;
  onPieceSelect: (piece: "pawn" | TileId) => void;
  onMoveSelect: (position: Position) => void;
};

type CellProps = {
  position: Position;
  isPawn: boolean;
  tile: GameState["tiles"][number] | undefined;
  isValidDestination: boolean;
  isSelected: boolean;
  isPendingDestination: boolean;
  isPendingPawnMove: boolean;
  isSelectingPawn: boolean;
  canSelectPawn: boolean;
  canSelectTile: boolean;
  onClick: () => void;
};

function Cell({
  isPawn,
  tile,
  isValidDestination,
  isSelected,
  isPendingDestination,
  isPendingPawnMove,
  isSelectingPawn,
  canSelectPawn,
  canSelectTile,
  onClick,
}: CellProps) {
  const isClickable = isValidDestination || canSelectPawn || canSelectTile;
  const showPawnHover = isValidDestination && isSelectingPawn && !isPawn;

  const getBgColor = (): string => {
    // Pending tile move destination gets orange background
    if (isPendingDestination && !isPendingPawnMove) return "bg-board-pending";
    if (isSelected) return "bg-board-pending";
    if (isValidDestination) return "bg-board-valid-move";
    if (tile) {
      return tile.player === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile";
    }
    return "bg-background";
  };

  const getHoverColor = (): string | undefined => {
    // No hover change for pawn destinations - we show orange pawn instead
    if (isValidDestination && showPawnHover) return undefined;
    if (isValidDestination) return "hover:bg-board-pending";
    if (canSelectPawn || canSelectTile) return "hover:bg-board-cell-hover";
    return undefined;
  };

  return (
    <div
      onClick={onClick}
      className={twMerge(
        "group relative flex aspect-square cursor-default items-center justify-center border-r border-b border-black",
        getBgColor(),
        isClickable && "cursor-pointer",
        getHoverColor(),
      )}
    >
      {/* Actual pawn */}
      {isPawn && <div className="size-6 rounded-full bg-black" />}

      {/* Pending pawn destination - show orange pawn */}
      {isPendingDestination && isPendingPawnMove && !isPawn && (
        <div className="bg-board-pending size-6 rounded-full border" />
      )}

      {/* Hover preview pawn for valid pawn destinations */}
      {showPawnHover && !isPendingDestination && (
        <div className="bg-board-pending hidden size-6 rounded-full border group-hover:block" />
      )}

      {tile && (
        <div className="absolute text-xs leading-none font-bold">
          {tile.player}
          {tile.id}
        </div>
      )}
    </div>
  );
}

export function Board({
  state,
  currentPlayer,
  validMoves,
  selectedPiece,
  pendingAction,
  onPieceSelect,
  onMoveSelect,
}: BoardProps) {
  // Calculate pending destination position if there's a pending action
  const pendingDestination: Position | null = (() => {
    if (!pendingAction) return null;

    if (pendingAction.type === "vote") {
      return applyDirection(state.pawn, pendingAction.direction);
    }

    const tile = state.tiles.find(
      (t) => t.id === pendingAction.tileId && t.player === currentPlayer && !t.scored,
    );
    if (!tile) return null;
    return applyDirection(tile.position, pendingAction.direction);
  })();

  const isPendingPawnMove = pendingAction?.type === "vote";
  const isSelectingPawn = selectedPiece === "pawn";

  const cells: ReactNode[] = [];

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const pos: Position = { x, y };

      const isPawn = positionsEqual(state.pawn, pos);
      const tile = state.tiles.find((t) => !t.scored && positionsEqual(t.position, pos));

      const isValidDestination = validMoves.some((m) => positionsEqual(m.position, pos));

      const canSelectPawn = isPawn && selectedPiece === null && !pendingAction;
      const canSelectTile =
        !!tile && tile.player === currentPlayer && selectedPiece === null && !pendingAction;

      const isSelected =
        (selectedPiece === "pawn" && isPawn) ||
        (!!tile && selectedPiece === tile.id && tile.player === currentPlayer);

      const isPendingDestination = pendingDestination
        ? positionsEqual(pendingDestination, pos)
        : false;

      const handleClick = () => {
        if (isValidDestination) {
          onMoveSelect(pos);
        } else if (canSelectPawn) {
          onPieceSelect("pawn");
        } else if (canSelectTile && tile) {
          onPieceSelect(tile.id);
        }
      };

      cells.push(
        <Cell
          key={`${x}-${y}`}
          position={pos}
          isPawn={isPawn}
          tile={tile}
          isValidDestination={isValidDestination}
          isSelected={isSelected}
          isPendingDestination={isPendingDestination}
          isPendingPawnMove={isPendingPawnMove}
          isSelectingPawn={isSelectingPawn}
          canSelectPawn={canSelectPawn}
          canSelectTile={canSelectTile}
          onClick={handleClick}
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

      {/* Board with X-axis labels */}
      <div className="flex-1">
        {/* X-axis labels */}
        <div className="mb-1 flex">
          {Array.from({ length: BOARD_SIZE }).map((_, x) => (
            <div key={`x-${x}`} className="flex h-5 flex-1 items-center justify-center text-xs">
              {x}
            </div>
          ))}
        </div>

        {/* Grid */}
        <div
          className="grid border-t border-l border-black"
          style={{ gridTemplateColumns: `repeat(${BOARD_SIZE}, 1fr)` }}
        >
          {cells}
        </div>
      </div>
      <div className="w-6" />
    </div>
  );
}
