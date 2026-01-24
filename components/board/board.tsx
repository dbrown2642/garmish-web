import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import type {
  Action,
  CardinalDirection,
  Direction,
  GameState,
  Player,
  PlayerLockouts,
  Position,
  TileId,
} from "~/lib/engine";
import { applyDirection, BOARD_SIZE, getDeadCells, positionsEqual } from "~/lib/engine";

const LOCKOUT_POSITION_CLASSES: Record<Direction, string> = {
  U: "top-0 left-1/2 -translate-x-1/2",
  D: "bottom-0 left-1/2 -translate-x-1/2",
  L: "left-0 top-1/2 -translate-y-1/2",
  R: "right-0 top-1/2 -translate-y-1/2",
  UL: "top-0 left-0",
  UR: "top-0 right-0",
  DL: "bottom-0 left-0",
  DR: "bottom-0 right-0",
};

// SVG triangle points for each direction (pointing inward from edge)
// Cardinal directions use 24x12 viewBox (wider), diagonals use 12x12
const LOCKOUT_TRIANGLES: Record<Direction, string> = {
  U: "0,0 12,12 24,0",
  D: "0,12 12,0 24,12",
  L: "0,0 12,12 0,24",
  R: "12,0 0,12 12,24",
  UL: "0,0 12,0 0,12",
  UR: "0,0 12,0 12,12",
  DL: "0,0 0,12 12,12",
  DR: "12,0 0,12 12,12",
};

const LOCKOUT_VIEWBOX: Record<Direction, string> = {
  U: "0 0 24 12",
  D: "0 0 24 12",
  L: "0 0 12 24",
  R: "0 0 12 24",
  UL: "0 0 12 12",
  UR: "0 0 12 12",
  DL: "0 0 12 12",
  DR: "0 0 12 12",
};

const LOCKOUT_SIZE_CLASSES: Record<Direction, string> = {
  U: "w-5 h-2.5",
  D: "w-5 h-2.5",
  L: "w-2.5 h-5",
  R: "w-2.5 h-5",
  UL: "size-2.5",
  UR: "size-2.5",
  DL: "size-2.5",
  DR: "size-2.5",
};

// Offset to shift SVG outward by 0.5px to account for centered stroke
const LOCKOUT_OFFSETS: Record<Direction, React.CSSProperties> = {
  U: { top: "-0.5px" },
  D: { bottom: "-0.5px" },
  L: { left: "-0.5px" },
  R: { right: "-0.5px" },
  UL: { top: "-0.5px", left: "-0.5px" },
  UR: { top: "-0.5px", right: "-0.5px" },
  DL: { bottom: "-0.5px", left: "-0.5px" },
  DR: { bottom: "-0.5px", right: "-0.5px" },
};

type BoardProps = {
  state: GameState;
  currentPlayer: Player;
  availableActions: Action[];
  selectedPiece: "pawn" | TileId | null;
  pendingAction: Action | null;
  lockouts: PlayerLockouts | null;
  onPieceSelect: (piece: "pawn" | TileId) => void;
  onActionSelect: (action: Action) => void;
};

type CellProps = {
  position: Position;
  isPawn: boolean;
  tile: GameState["tiles"][number] | undefined;
  isDeadCell: boolean;
  isValidDestination: boolean;
  validAction: Action | null;
  isSelected: boolean;
  isPendingDestination: boolean;
  isPendingPawnMove: boolean;
  isSelectingPawn: boolean;
  canSelectPawn: boolean;
  canSelectTile: boolean;
  pawnLockoutsP1: CardinalDirection[];
  pawnLockoutsP2: CardinalDirection[];
  tileLockouts: Direction[];
  currentPlayer: Player;
  onClick: () => void;
};

function Cell({
  isPawn,
  tile,
  isDeadCell,
  isValidDestination,
  isSelected,
  isPendingDestination,
  isPendingPawnMove,
  isSelectingPawn,
  canSelectPawn,
  canSelectTile,
  pawnLockoutsP1,
  pawnLockoutsP2,
  tileLockouts,
  currentPlayer,
  onClick,
}: CellProps) {
  const isClickable = isValidDestination || canSelectPawn || canSelectTile;
  const showPawnHover = isValidDestination && isSelectingPawn && !isPawn;

  const getBgColor = (): string => {
    if (isDeadCell) return "bg-board-dead-cell";
    // Pending tile move destination gets player-specific background
    if (isPendingDestination && !isPendingPawnMove) {
      return currentPlayer === 1 ? "bg-board-player1-pending" : "bg-board-player2-pending";
    }
    if (isSelected) {
      return currentPlayer === 1 ? "bg-board-player1-pending" : "bg-board-player2-pending";
    }
    if (isValidDestination) {
      return currentPlayer === 1 ? "bg-board-player1-valid-move" : "bg-board-player2-valid-move";
    }
    if (tile) {
      return tile.player === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile";
    }
    return "bg-board-cell";
  };

  const getHoverColor = (): string | undefined => {
    // No hover change for pawn destinations - we show player-colored pawn instead
    if (isValidDestination && showPawnHover) return undefined;
    if (isValidDestination) {
      return currentPlayer === 1
        ? "hover:bg-board-player1-pending"
        : "hover:bg-board-player2-pending";
    }
    if (canSelectPawn || canSelectTile) {
      return currentPlayer === 1
        ? "hover:bg-board-player1-cell-hover"
        : "hover:bg-board-player2-cell-hover";
    }
    return undefined;
  };

  return (
    <div
      onClick={onClick}
      className={twMerge(
        "group border-background relative flex aspect-square cursor-default items-center justify-center border-r-4 border-b-4",
        getBgColor(),
        isClickable && "cursor-pointer",
        getHoverColor(),
      )}
    >
      {/* Actual pawn */}
      {isPawn && (
        <div className="bg-background flex size-9 items-center justify-center rounded-full">
          <div className="bg-foreground size-6 rounded-full"></div>
        </div>
      )}

      {/* Pending pawn destination - show player-colored pawn */}
      {isPendingDestination && isPendingPawnMove && !isPawn && (
        <div className="bg-background flex size-9 items-center justify-center rounded-full">
          <div
            className={
              currentPlayer === 1
                ? "bg-board-player1-pending size-6 rounded-full"
                : "bg-board-player2-pending size-6 rounded-full"
            }
          />
        </div>
      )}

      {/* Hover preview pawn for valid pawn destinations */}
      {showPawnHover && !isPendingDestination && (
        <div className="bg-background hidden size-9 items-center justify-center rounded-full group-hover:flex">
          <div
            className={
              currentPlayer === 1
                ? "bg-board-player1-pending size-6 rounded-full"
                : "bg-board-player2-pending size-6 rounded-full"
            }
          />
        </div>
      )}

      {tile && <div className="absolute text-xs leading-none font-bold" />}

      {/* Pawn lockout indicators */}
      {isPawn &&
        (() => {
          // Combine lockouts: shared directions get red, otherwise player color
          const allDirs = new Set([...pawnLockoutsP1, ...pawnLockoutsP2]);
          return Array.from(allDirs).map((dir) => {
            const isShared = pawnLockoutsP1.includes(dir) && pawnLockoutsP2.includes(dir);
            const isP1Only = pawnLockoutsP1.includes(dir) && !pawnLockoutsP2.includes(dir);
            const fillClass = isShared
              ? "fill-board-lockout"
              : isP1Only
                ? "fill-board-player1-tile"
                : "fill-board-player2-tile";

            return (
              <svg
                key={`pawn-lock-${dir}`}
                className={twMerge(
                  "absolute z-10",
                  LOCKOUT_SIZE_CLASSES[dir],
                  LOCKOUT_POSITION_CLASSES[dir],
                )}
                // style={LOCKOUT_OFFSETS[dir]}
                viewBox={LOCKOUT_VIEWBOX[dir]}
              >
                <polygon points={LOCKOUT_TRIANGLES[dir]} className={fillClass} />
              </svg>
            );
          });
        })()}

      {/* Tile lockout indicators */}
      {tile &&
        tileLockouts.map((dir) => (
          <svg
            key={`tile-lock-${dir}`}
            className={twMerge(
              "absolute z-10",
              LOCKOUT_SIZE_CLASSES[dir],
              LOCKOUT_POSITION_CLASSES[dir],
            )}
            // style={LOCKOUT_OFFSETS[dir]}
            viewBox={LOCKOUT_VIEWBOX[dir]}
          >
            <polygon points={LOCKOUT_TRIANGLES[dir]} className="fill-board-lockout" />
          </svg>
        ))}
    </div>
  );
}

export function Board({
  state,
  currentPlayer,
  availableActions,
  selectedPiece,
  pendingAction,
  lockouts,
  onPieceSelect,
  onActionSelect,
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
  const deadCells = getDeadCells(state);

  // Calculate valid positions from available actions
  const validPositionsMap = new Map<string, Action>();
  for (const action of availableActions) {
    let position: Position;
    if (action.type === "vote") {
      position = applyDirection(state.pawn, action.direction);
    } else {
      const tile = state.tiles.find(
        (t) => t.id === action.tileId && t.player === currentPlayer && !t.scored,
      );
      if (!tile) continue;
      position = applyDirection(tile.position, action.direction);
    }
    const key = `${position.x},${position.y}`;
    validPositionsMap.set(key, action);
  }

  const cells: ReactNode[] = [];

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const pos: Position = { x, y };
      const posKey = `${x},${y}`;

      const isPawn = positionsEqual(state.pawn, pos);
      const tile = state.tiles.find((t) => !t.scored && positionsEqual(t.position, pos));
      const isDeadCell = deadCells.some((dead) => positionsEqual(dead, pos));

      const validAction = validPositionsMap.get(posKey) || null;
      const isValidDestination = validAction !== null;

      const canSelectPawn = isPawn && selectedPiece === null && !pendingAction;
      const canSelectTile =
        !!tile && tile.player === currentPlayer && selectedPiece === null && !pendingAction;

      const isSelected =
        (selectedPiece === "pawn" && isPawn) ||
        (!!tile && selectedPiece === tile.id && tile.player === currentPlayer);

      const isPendingDestination = pendingDestination
        ? positionsEqual(pendingDestination, pos)
        : false;

      // Collect lockouts for this cell
      const pawnLockoutsP1: CardinalDirection[] = isPawn && lockouts ? lockouts[1].pawn : [];
      const pawnLockoutsP2: CardinalDirection[] = isPawn && lockouts ? lockouts[2].pawn : [];

      const tileLockouts: Direction[] =
        tile && lockouts ? lockouts[tile.player].tiles[tile.id] : [];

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
          position={pos}
          isPawn={isPawn}
          tile={tile}
          isDeadCell={isDeadCell}
          isValidDestination={isValidDestination}
          validAction={validAction}
          isSelected={isSelected}
          isPendingDestination={isPendingDestination}
          isPendingPawnMove={isPendingPawnMove}
          isSelectingPawn={isSelectingPawn}
          canSelectPawn={canSelectPawn}
          canSelectTile={canSelectTile}
          pawnLockoutsP1={pawnLockoutsP1}
          pawnLockoutsP2={pawnLockoutsP2}
          tileLockouts={tileLockouts}
          currentPlayer={currentPlayer}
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
              {String.fromCharCode(65 + x)}
            </div>
          ))}
        </div>

        {/* Grid */}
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
