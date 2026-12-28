import type { Action, GameState, Player, TileId } from "~/lib/engine";
import { BOARD_SIZE, getActionDestination, positionsEqual } from "~/lib/engine";
import { Cell } from "./cell";

type BoardProps = {
  state: GameState;
  disabled: boolean;
  currentPlayer: Player;
  availableActions: Action[];
  selectedPiece: "pawn" | TileId | null;
  pendingAction: Action | null;

  onSelect: (choice: Action | "pawn" | TileId) => void;
};

export function Board({
  state,
  disabled,
  currentPlayer,
  availableActions,
  selectedPiece,
  pendingAction,
  onSelect,
}: BoardProps) {
  const pending = pendingAction ? getActionDestination(state, pendingAction, currentPlayer) : null;
  const destinations = new Map<number, Action>();
  for (const action of availableActions) {
    const pos = getActionDestination(state, action, currentPlayer);
    if (pos) destinations.set(pos.y * BOARD_SIZE + pos.x, action);
  }
  const cells = Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, index) => {
    const x = index % BOARD_SIZE,
      y = Math.floor(index / BOARD_SIZE);
    const pos = { x, y };
    const isPawn = positionsEqual(state.pawn, pos);
    const tile = state.tiles.find((t) => positionsEqual(t.position, pos));
    const piece = isPawn ? "pawn" : tile?.player === currentPlayer && !tile.scored ? tile.id : null;
    const action = destinations.get(index);
    const choice = selectedPiece ? action : piece;
    const isPending = !!pending && positionsEqual(pending, pos);
    return (
      <Cell
        key={index}
        label={String.fromCharCode(65 + x) + y}
        isPawn={isPawn}
        tile={tile}
        currentPlayer={currentPlayer}
        lockouts={state.lockouts}
        selected={!!piece && piece === selectedPiece}
        pending={isPending}
        destination={!!action}
        previewPawn={action?.type === "vote" || (isPending && pendingAction?.type === "vote")}
        onClick={choice && !disabled && !pendingAction ? () => onSelect(choice) : undefined}
      />
    );
  });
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
