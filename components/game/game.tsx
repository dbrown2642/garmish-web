"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { twMerge } from "tailwind-merge";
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
    const saved = loadTurnState();
    return saved || createInitialTurnState(createInitialState());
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
      <div className="m-5 flex flex-col items-center">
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
    <div className="flex flex-col items-center p-5">
      <h1 className="mb-5 text-2xl font-bold">Garmish</h1>

      {!hasAnyValidMoves && (
        <div className="border-foreground mb-5 border bg-[#fdd] p-2.5">
          No valid moves available!
        </div>
      )}

      <div className="mb-5 flex gap-6">
        <div>P1: {gameState.scores[1]}/3</div>
        <div>P2: {gameState.scores[2]}/3</div>
      </div>

      <div className="mb-5 w-96 max-w-full">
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

      <div className="flex flex-col items-center">
        <h3 className="mb-2.5 font-bold">
          Player {currentPlayer} {currentPlayer === 1 ? "(Green)" : "(Blue)"}
        </h3>
        <div className="mb-2.5">
          {pendingAction ? (
            <div>
              Selected: {pendingAction.type === "vote" ? "Pawn" : `Tile ${pendingAction.tileId}`} →{" "}
              {pendingAction.direction}
            </div>
          ) : selectedPiece ? (
            <div>Selected: {selectedPiece === "pawn" ? "Pawn" : `Tile ${selectedPiece}`}</div>
          ) : (
            <div>Select a piece to move</div>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleClear}
            disabled={!pendingAction && !selectedPiece}
            className={twMerge(
              "border-foreground bg-background border px-5 py-2",
              pendingAction || selectedPiece
                ? "hover:bg-foreground hover:text-background cursor-pointer"
                : "cursor-not-allowed opacity-30",
            )}
          >
            CLEAR
          </button>
          <button
            onClick={handleConfirm}
            disabled={!pendingAction}
            className={twMerge(
              "border-foreground bg-foreground text-background border px-5 py-2",
              pendingAction
                ? "hover:text-foreground hover:bg-background cursor-pointer"
                : "cursor-not-allowed opacity-30",
            )}
          >
            CONFIRM
          </button>
        </div>
      </div>
    </div>
  );
}
