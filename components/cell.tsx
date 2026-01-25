import { twMerge } from "tailwind-merge";
import type {
  Action,
  CardinalDirection,
  Direction,
  GameState,
  Player,
  Position,
} from "~/lib/engine";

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

type CellPiece = {
  isPawn: boolean;
  tile: GameState["tiles"][number] | undefined;
};

type CellState = {
  isDeadCell: boolean;
  isSelected: boolean;
  isPendingDestination: boolean;
};

type CellInteraction = {
  isValidDestination: boolean;
  validAction: Action | null;
  canSelectPawn: boolean;
  canSelectTile: boolean;
  onClick: () => void;
};

type CellLockouts = {
  pawnLockoutsP1: CardinalDirection[];
  pawnLockoutsP2: CardinalDirection[];
  tileLockouts: Direction[];
};

type CellContext = {
  isPendingPawnMove: boolean;
  isSelectingPawn: boolean;
  currentPlayer: Player;
};

export type CellProps = {
  position: Position;
  piece: CellPiece;
  state: CellState;
  interaction: CellInteraction;
  lockouts: CellLockouts;
  context: CellContext;
};

export function Cell({
  piece: { isPawn, tile },
  state: { isDeadCell, isSelected, isPendingDestination },
  interaction: { isValidDestination, canSelectPawn, canSelectTile, onClick },
  lockouts: { pawnLockoutsP1, pawnLockoutsP2, tileLockouts },
  context: { isPendingPawnMove, isSelectingPawn, currentPlayer },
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
