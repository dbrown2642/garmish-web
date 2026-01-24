"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { twJoin, twMerge } from "tailwind-merge";
import { Board } from "~/components/board";
import type { Action, Player, TileId, TurnState } from "~/lib/engine";
import {
  createInitialState,
  createInitialTurnState,
  getAvailableActions,
  getCurrentPlayer,
  submitAction,
} from "~/lib/engine";
import { clearTurnState, loadTurnState, saveTurnState } from "~/lib/persistence";

export function Game() {
  const [turnState, setTurnState] = useState<TurnState>(() => {
    // Only load from localStorage on client side
    if (typeof window !== "undefined") {
      const saved = loadTurnState();
      if (saved) return saved;
    }
    return createInitialTurnState(createInitialState());
  });
  const [selectedPiece, setSelectedPiece] = useState<"pawn" | TileId | null>(null);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);

  const currentPlayer: Player = getCurrentPlayer(turnState);
  const gameState = turnState.gameState;

  // Auto-save to localStorage whenever turn state changes
  useEffect(() => {
    saveTurnState(turnState);
  }, [turnState]);

  const validActionsForSelectedPiece = useMemo((): Action[] => {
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
  }, [selectedPiece, turnState, currentPlayer]);

  const handlePieceSelect = useCallback(
    (piece: "pawn" | TileId) => {
      if (pendingAction) return;
      setSelectedPiece(piece);
    },
    [pendingAction],
  );

  const handleActionSelect = useCallback((action: Action) => {
    setPendingAction(action);
    setSelectedPiece(null);
  }, []);

  const handleConfirm = useCallback(() => {
    if (!pendingAction) return;

    const result = submitAction(turnState, currentPlayer, pendingAction);
    setTurnState(result.turnState);
    setPendingAction(null);
  }, [turnState, currentPlayer, pendingAction]);

  const handleClear = useCallback(() => {
    setPendingAction(null);
    setSelectedPiece(null);
  }, []);

  // Winner screen
  if (gameState.winner) {
    return (
      <div className="flex flex-col items-center">
        <h1 className="mb-5 text-2xl font-bold">Garmish</h1>
        <h2 className="mb-5 text-xl font-bold">Winner: Player {gameState.winner}!</h2>
        <div className="mb-5">
          <div>P1 Score: {gameState.scores[1]}/3</div>
          <div>P2 Score: {gameState.scores[2]}/3</div>
        </div>
        <button
          onClick={() => {
            const newInitialState = createInitialState();
            setTurnState(createInitialTurnState(newInitialState));
            clearTurnState();
            setPendingAction(null);
            setSelectedPiece(null);
          }}
          className="border-foreground hover:bg-foreground bg-background hover:text-background border px-5 py-2.5"
        >
          Reset Game
        </button>
      </div>
    );
  }

  // Check if current player has any valid actions
  const availableActions = getAvailableActions(turnState, currentPlayer);
  const hasAnyValidMoves = availableActions.length > 0;

  return (
    <div className="flex flex-col items-center">
      <h1 className="mb-4 font-serif text-2xl font-medium uppercase">Garmish</h1>

      {!hasAnyValidMoves && (
        <div className="border-foreground mb-5 border bg-[#fdd] p-2.5">
          No valid moves available!
        </div>
      )}

      <div className="mb-6 w-96 max-w-full">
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
