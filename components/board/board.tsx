import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import type { GameState, Player, Position, TileId } from "~/lib/game";
import { BOARD_SIZE, positionsEqual } from "~/lib/game";

interface ValidMove {
  position: Position;
  type: "pawn" | "tile";
  tileId?: TileId;
}

interface BoardProps {
  state: GameState;
  currentPlayer: Player;
  validMoves: ValidMove[];
  selectedPiece: "pawn" | TileId | null;
  onPieceSelect: (piece: "pawn" | TileId) => void;
  onMoveSelect: (position: Position) => void;
}

interface CellProps {
  position: Position;
  isPawn: boolean;
  tile: GameState["tiles"][number] | undefined;
  isValidDestination: boolean;
  isSelected: boolean;
  canSelectPawn: boolean;
  canSelectTile: boolean;
  onClick: () => void;
}

function Cell({
  isPawn,
  tile,
  isValidDestination,
  isSelected,
  canSelectPawn,
  canSelectTile,
  onClick,
}: CellProps) {
  const isClickable = isValidDestination || canSelectPawn || canSelectTile;

  const getBgColor = (): string => {
    if (isSelected) return "bg-board-selected";
    if (isValidDestination) return "bg-board-valid-move";
    if (tile) {
      return tile.player === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile";
    }
    return "bg-board-cell";
  };

  const getHoverColor = (): string | undefined => {
    if (isValidDestination) return "hover:bg-board-valid-move-hover";
    if (canSelectPawn || canSelectTile) return "hover:bg-board-cell-hover";
    return undefined;
  };

  return (
    <div
      onClick={onClick}
      className={twMerge(
        "relative flex aspect-square cursor-default items-center justify-center border-r border-b border-black",
        getBgColor(),
        isClickable && "cursor-pointer",
        getHoverColor(),
      )}
    >
      {isPawn && <div className="size-6 rounded-full bg-black" />}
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
  onPieceSelect,
  onMoveSelect,
}: BoardProps) {
  const cells: ReactNode[] = [];

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const pos: Position = { x, y };

      const isPawn = positionsEqual(state.pawn, pos);
      const tile = state.tiles.find((t) => !t.scored && positionsEqual(t.position, pos));

      const isValidDestination = validMoves.some((m) => positionsEqual(m.position, pos));

      const canSelectPawn = isPawn && selectedPiece === null;
      const canSelectTile = !!tile && tile.player === currentPlayer && selectedPiece === null;

      const isSelected =
        (selectedPiece === "pawn" && isPawn) ||
        (!!tile && selectedPiece === tile.id && tile.player === currentPlayer);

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
    </div>
  );
}
