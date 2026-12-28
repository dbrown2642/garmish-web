import { twMerge } from "tailwind-merge";
import type { Direction, Player, PlayerLockouts, Tile } from "~/lib/engine";

const arrows: Record<Direction, { style: string; viewBox: string; points: string }> = {
  U: {
    style: "top-0 left-1/2 -translate-x-1/2 w-5 h-2.5",
    viewBox: "0 0 24 12",
    points: "0,0 12,12 24,0",
  },
  D: {
    style: "bottom-0 left-1/2 -translate-x-1/2 w-5 h-2.5",
    viewBox: "0 0 24 12",
    points: "0,12 12,0 24,12",
  },
  L: {
    style: "left-0 top-1/2 -translate-y-1/2 w-2.5 h-5",
    viewBox: "0 0 12 24",
    points: "0,0 12,12 0,24",
  },
  R: {
    style: "right-0 top-1/2 -translate-y-1/2 w-2.5 h-5",
    viewBox: "0 0 12 24",
    points: "12,0 0,12 12,24",
  },
  UL: { style: "top-0 left-0 size-2.5", viewBox: "0 0 12 12", points: "0,0 12,0 0,12" },
  UR: { style: "top-0 right-0 size-2.5", viewBox: "0 0 12 12", points: "0,0 12,0 12,12" },
  DL: { style: "bottom-0 left-0 size-2.5", viewBox: "0 0 12 12", points: "0,0 0,12 12,12" },
  DR: { style: "bottom-0 right-0 size-2.5", viewBox: "0 0 12 12", points: "12,0 0,12 12,12" },
};

type CellProps = {
  label: string;
  isPawn: boolean;
  tile?: Tile;
  selected: boolean;
  pending: boolean;
  destination: boolean;
  previewPawn: boolean;
  currentPlayer: Player;
  lockouts: PlayerLockouts | null;
  onClick?: () => void;
};

export function Cell({
  label,
  isPawn,
  tile,
  selected,
  pending,
  destination,
  previewPawn,
  currentPlayer,
  lockouts,
  onClick,
}: CellProps) {
  const pawnLockoutsP1 = lockouts?.[1].pawn ?? [];
  const pawnLockoutsP2 = lockouts?.[2].pawn ?? [];
  const tileLockouts = tile && !tile.scored ? (lockouts?.[tile.player].tiles[tile.id] ?? []) : [];
  const indicators = isPawn
    ? [...new Set([...pawnLockoutsP1, ...pawnLockoutsP2])].map((dir) => ({
        dir,
        fill: !pawnLockoutsP1.includes(dir)
          ? "fill-board-player2-tile"
          : !pawnLockoutsP2.includes(dir)
            ? "fill-board-player1-tile"
            : "fill-board-lockout",
      }))
    : tileLockouts.map((dir) => ({ dir, fill: "fill-board-lockout" }));

  const highlight = currentPlayer === 1 ? "bg-board-player1-pending" : "bg-board-player2-pending";
  const background = () => {
    if (tile?.scored) return "bg-board-dead-cell";
    if (selected || (pending && !previewPawn)) return highlight;
    if (destination)
      return currentPlayer === 1 ? "bg-board-player1-valid-move" : "bg-board-player2-valid-move";
    if (tile) return tile.player === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile";
    return "bg-board-cell";
  };
  const hover = () => {
    if (!onClick || previewPawn) return;
    if (destination)
      return currentPlayer === 1
        ? "hover:bg-board-player1-pending"
        : "hover:bg-board-player2-pending";
    return currentPlayer === 1
      ? "hover:bg-board-player1-cell-hover"
      : "hover:bg-board-player2-cell-hover";
  };
  const piece = isPawn
    ? "pawn"
    : tile?.scored
      ? "dead cell"
      : tile
        ? "player " + tile.player + " tile " + tile.id
        : "";
  return (
    <button
      type="button"
      aria-label={[label, piece, destination ? "destination" : ""].filter(Boolean).join(", ")}
      disabled={!onClick}
      onClick={onClick}
      className={twMerge(
        "group border-background relative flex aspect-square cursor-default items-center justify-center border-r-4 border-b-4",
        background(),
        onClick && "cursor-pointer",
        hover(),
      )}
    >
      {(isPawn || previewPawn) && (
        <span
          className={twMerge(
            "bg-background size-9 items-center justify-center rounded-full",
            isPawn || pending ? "flex" : "hidden group-hover:flex group-focus-visible:flex",
          )}
        >
          <span className={twMerge("size-6 rounded-full", isPawn ? "bg-foreground" : highlight)} />
        </span>
      )}
      {indicators.map(({ dir, fill }) => (
        <svg
          key={dir}
          className={twMerge("absolute z-10", arrows[dir].style)}
          viewBox={arrows[dir].viewBox}
        >
          <polygon points={arrows[dir].points} className={fill} />
        </svg>
      ))}
    </button>
  );
}
