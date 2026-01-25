"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { twJoin, twMerge } from "tailwind-merge";
import type { Action, TileId, TurnState } from "~/lib/engine";
import {
  createInitialState,
  createInitialTurnState,
  getAvailableActions,
  getCurrentPlayer,
  submitAction,
} from "~/lib/engine";
import {
  getServerTurnStateSnapshot,
  getTurnStateSnapshot,
  saveTurnState,
  subscribeTurnState,
} from "~/lib/persistence";
import { Board } from "./board";
import { NewGameButton } from "./new-game";

type GameProps = {
  gameId: string;
};

export function Game({ gameId }: GameProps) {
  // client state
  const [selectedPiece, setSelectedPiece] = useState<"pawn" | TileId | null>(null);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);

  // localstorage state TODO: convex refactor
  const turnStateJson = useSyncExternalStore(
    (callback) => subscribeTurnState(gameId, callback),
    () => getTurnStateSnapshot(gameId),
    () => getServerTurnStateSnapshot(gameId),
  );

  const turnState: TurnState = useMemo(() => {
    return turnStateJson ? JSON.parse(turnStateJson) : createInitialTurnState(createInitialState());
  }, [turnStateJson]);

  const currentPlayer = getCurrentPlayer(turnState);
  const gameState = turnState.gameState;

  const validActionsForSelectedPiece: Action[] = (() => {
    if (!selectedPiece) return [];

    const availableActions = getAvailableActions(turnState, currentPlayer);

    if (selectedPiece === "pawn") {
      return availableActions.filter(
        (a): a is Extract<Action, { type: "vote" }> => a.type === "vote",
      );
    }

    return availableActions.filter(
      (a): a is Extract<Action, { type: "moveTile" }> =>
        a.type === "moveTile" && a.tileId === selectedPiece,
    );
  })();

  const handlePieceSelect = (piece: "pawn" | TileId) => {
    if (pendingAction) return;
    setSelectedPiece(piece);
  };

  const handleActionSelect = (action: Action) => {
    setPendingAction(action);
    setSelectedPiece(null);
  };

  const handleConfirm = () => {
    if (!pendingAction) return;

    const result = submitAction(turnState, currentPlayer, pendingAction);
    saveTurnState(gameId, result.turnState);
    setPendingAction(null);
  };

  const handleClear = () => {
    setPendingAction(null);
    setSelectedPiece(null);
  };

  // Winner screen
  if (gameState.winner) {
    return (
      <div className="flex flex-col items-center">
        <h2 className="mb-5 font-serif font-semibold uppercase">
          Winner: Player {gameState.winner}
        </h2>
        <NewGameButton />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <div className="mb-6 w-md max-w-full">
        <Board
          state={gameState}
          currentPlayer={currentPlayer}
          availableActions={validActionsForSelectedPiece}
          selectedPiece={selectedPiece}
          pendingAction={pendingAction}
          lockouts={gameState.lockouts}
          onPieceSelect={handlePieceSelect}
          onActionSelect={handleActionSelect}
        />
      </div>

      <div className="flex min-h-20 flex-col items-center text-sm uppercase">
        {!pendingAction && !selectedPiece && (
          <div>
            <span
              className={twJoin(
                "text-background px-1 py-0.5",
                currentPlayer === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile",
              )}
            >
              Player {currentPlayer}
            </span>{" "}
            It&apos;s your move
          </div>
        )}

        <div className="flex flex-col gap-2">
          {(pendingAction || selectedPiece) && (
            <button
              onClick={handleClear}
              disabled={!pendingAction && !selectedPiece}
              className={twMerge(
                "border-foreground bg-background hover:text-background cursor-pointer px-2 py-0.5 text-lg",
                currentPlayer === 1
                  ? "text-board-player1-tile hover:bg-board-player1-pending"
                  : "text-board-player2-tile hover:bg-board-player2-pending",
              )}
            >
              RESET
            </button>
          )}
          {pendingAction && (
            <button
              onClick={handleConfirm}
              disabled={!pendingAction}
              className={twMerge(
                "text-background cursor-pointer px-2 py-0.5 text-2xl",
                currentPlayer === 1
                  ? "bg-board-player1-tile hover:bg-board-player1-pending border-board-player1-tile"
                  : "bg-board-player2-tile hover:bg-board-player2-pending border-board-player2-tile",
              )}
            >
              CONFIRM
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
