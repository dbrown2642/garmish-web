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

      const validMove = validMoves.find((m) => positionsEqual(m.position, pos));
      const isValidDestination = !!validMove;

      const canSelectPawn = isPawn && selectedPiece === null;
      const canSelectTile = tile && tile.player === currentPlayer && selectedPiece === null;

      const isSelected =
        (selectedPiece === "pawn" && isPawn) ||
        (tile && selectedPiece === tile.id && tile.player === currentPlayer);

      const handleClick = () => {
        if (isValidDestination) {
          onMoveSelect(pos);
        } else if (canSelectPawn) {
          onPieceSelect("pawn");
        } else if (canSelectTile && tile) {
          onPieceSelect(tile.id);
        }
      };

      const isClickable = isValidDestination || canSelectPawn || canSelectTile;

      let bgColor = "bg-white";
      if (tile) {
        bgColor = tile.player === 1 ? "bg-[#9f9]" : "bg-[#99f]";
      }
      if (isValidDestination) {
        bgColor = "bg-[#ff9]";
      }
      if (isSelected) {
        bgColor = "bg-[#ddd]";
      }

      cells.push(
        <div
          key={`${x}-${y}`}
          onClick={handleClick}
          className={twMerge(
            "relative flex h-10 w-10 items-center justify-center border-r border-b border-black",
            bgColor,
            isClickable && "cursor-pointer",
            isValidDestination && "hover:bg-[#ffdd99]",
            canSelectPawn && "hover:bg-[#eee]",
            canSelectTile && "hover:bg-[#eee]",
          )}
          style={{
            fontSize: isPawn ? 20 : tile && isPawn ? 14 : tile ? 14 : 20,
          }}
        >
          {isPawn && <div className="leading-none">●</div>}
          {tile && (
            <div className="absolute text-xs leading-none font-bold">
              {tile.player}
              {tile.id}
            </div>
          )}
        </div>,
      );
    }
  }

  return (
    <div className="inline-flex">
      {/* Y-axis labels */}
      <div className="mr-1 flex flex-col">
        <div className="h-5" />
        {[...Array(BOARD_SIZE)].map((_, y) => (
          <div key={`y-${y}`} className="flex h-10 w-5 items-center justify-center text-xs">
            {y}
          </div>
        ))}
      </div>

      {/* Board with X-axis labels */}
      <div>
        {/* X-axis labels */}
        <div className="mb-1 flex">
          {[...Array(BOARD_SIZE)].map((_, x) => (
            <div key={`x-${x}`} className="flex h-5 w-10 items-center justify-center text-xs">
              {x}
            </div>
          ))}
        </div>

        {/* 5x5 Grid */}
        <div className="grid grid-cols-5 border-t border-l border-black">{cells}</div>
      </div>
    </div>
  );
}
