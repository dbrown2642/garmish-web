"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { twJoin, twMerge } from "tailwind-merge";
import { api } from "~/convex/_generated/api";
import type { Id } from "~/convex/_generated/dataModel";
import type { Action, GameState, TileId } from "~/lib/engine";
import { getAvailableActions } from "~/lib/engine";
import { getOrCreateSessionId } from "~/lib/session";
import { Board } from "./board";
import { NewGameButton } from "./new-game";

type GameProps = {
  gameId: string;
};

export function Game({ gameId }: GameProps) {
  const sessionId = getOrCreateSessionId();
  const convexGameId = gameId as Id<"games">;

  // Convex queries
  const game = useQuery(api.games.getGame, { gameId: convexGameId });
  const myPlayer = useQuery(api.games.getMyPlayer, { gameId: convexGameId, sessionId });
  const opponentSubmitted = useQuery(api.games.hasOpponentSubmitted, {
    gameId: convexGameId,
    sessionId,
  });
  const iSubmitted = useQuery(api.games.haveISubmitted, { gameId: convexGameId, sessionId });

  // Convex mutations
  const joinGame = useMutation(api.games.joinGame);
  const submitActionMutation = useMutation(api.games.submitAction);
  const rematch = useMutation(api.games.rematch);

  // Local UI state
  const [selectedPiece, setSelectedPiece] = useState<"pawn" | TileId | null>(null);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);
  const [hasJoined, setHasJoined] = useState(false);

  // Convert Convex game to GameState (or null if loading)
  const gameState: GameState | null = useMemo(() => {
    if (!game) return null;
    return {
      pawn: game.pawn,
      tiles: game.tiles,
      scores: game.scores as { 1: number; 2: number },
      winner: game.winner,
      lockouts: game.lockouts,
    };
  }, [game]);

  const validActionsForSelectedPiece: Action[] = useMemo(() => {
    if (!selectedPiece || !gameState || !myPlayer) return [];
    if (iSubmitted) return []; // Can't select new action after submitting

    const availableActions = getAvailableActions(
      { gameState, phase: "p1-action", p1PendingAction: null },
      myPlayer,
    );

    if (selectedPiece === "pawn") {
      return availableActions.filter(
        (a): a is Extract<Action, { type: "vote" }> => a.type === "vote",
      );
    }

    return availableActions.filter(
      (a): a is Extract<Action, { type: "moveTile" }> =>
        a.type === "moveTile" && a.tileId === selectedPiece,
    );
  }, [selectedPiece, myPlayer, iSubmitted, gameState]);

  // Auto-join as P2 if not in game yet
  useEffect(() => {
    if (game && myPlayer === null && !hasJoined && game.status === "waiting_for_p2") {
      joinGame({ gameId: convexGameId, sessionId })
        .then(() => setHasJoined(true))
        .catch((err) => console.error("Failed to join game:", err));
    }
  }, [game, myPlayer, hasJoined, convexGameId, sessionId, joinGame]);

  // Loading state
  if (!game || myPlayer === null || myPlayer === undefined || !gameState) {
    return (
      <div className="flex flex-col items-center">
        <p className="text-sm uppercase">Loading game...</p>
      </div>
    );
  }

  // After the check above, myPlayer is now guaranteed to be 1 | 2
  const currentPlayer = myPlayer;

  const handlePieceSelect = (piece: "pawn" | TileId) => {
    if (pendingAction || iSubmitted) return;
    setSelectedPiece(piece);
  };

  const handleActionSelect = (action: Action) => {
    if (iSubmitted) return;
    setPendingAction(action);
    setSelectedPiece(null);
  };

  const handleConfirm = async () => {
    if (!pendingAction) return;

    try {
      await submitActionMutation({
        gameId: convexGameId,
        sessionId,
        action: pendingAction,
      });
      setPendingAction(null);
    } catch (err) {
      console.error("Failed to submit action:", err);
      alert("Failed to submit action. Please try again.");
    }
  };

  const handleClear = () => {
    if (iSubmitted) return;
    setPendingAction(null);
    setSelectedPiece(null);
  };

  const handleRematch = async () => {
    try {
      await rematch({ gameId: convexGameId, sessionId });
    } catch (err) {
      console.error("Failed to rematch:", err);
    }
  };

  // Waiting for P2
  if (game.status === "waiting_for_p2") {
    return (
      <div className="flex flex-col items-center gap-4">
        <p className="text-sm uppercase">Waiting for Player 2 to join...</p>
        <p className="text-xs">Share this URL with your opponent</p>
      </div>
    );
  }

  // Winner screen
  if (gameState.winner) {
    return (
      <div className="flex flex-col items-center gap-4">
        <h2 className="font-serif font-semibold uppercase">Winner: Player {gameState.winner}</h2>
        <button
          onClick={handleRematch}
          className="hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase"
        >
          Rematch
        </button>
        <NewGameButton />
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-center">
      {/* Status indicators */}
      <div
        className={twJoin(
          "text-background mb-4 px-1 py-0.5 text-sm uppercase",
          currentPlayer === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile",
        )}
      >
        You are Player {currentPlayer}
      </div>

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

      <div className="">
        {!pendingAction && !selectedPiece && !iSubmitted && (
          <p className="text-foreground cursor-default px-2 py-0.5 text-lg uppercase">
            Make your move
          </p>
        )}

        {!opponentSubmitted && iSubmitted && (
          <p className="text-foreground cursor-default px-2 py-0.5 text-lg uppercase">
            {game.mode === "ai" ? "AI is thinking..." : "Waiting for opponent"}
          </p>
        )}

        <div className="flex flex-col gap-2">
          {(pendingAction || selectedPiece) && !iSubmitted && (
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
          {pendingAction && !iSubmitted && (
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
