"use client";

import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { twJoin, twMerge } from "tailwind-merge";
import { api } from "~/convex/_generated/api";
import type { Action, GameState, TileId } from "~/lib/engine";
import { getAvailableActions } from "~/lib/engine";
import { Board } from "./board";
import { NewGameButton } from "./new-game";

type GameProps = {
  gameId: string;
};

export function Game({ gameId }: GameProps) {
  const connection = useConvexConnectionState();
  const game = useQuery(api.games.getGame, { gameId });
  const convexGameId = game?._id;
  const playerQuery = convexGameId ? { gameId: convexGameId } : "skip";
  const myPlayer = useQuery(api.games.getMyPlayer, playerQuery);
  const opponentSubmitted = useQuery(api.games.hasOpponentSubmitted, playerQuery);
  const iSubmitted = useQuery(api.games.haveISubmitted, playerQuery);

  // Convex mutations
  const joinGame = useMutation(api.games.joinGame);
  const submitActionMutation = useMutation(api.games.submitAction);
  const heartbeat = useMutation(api.games.heartbeat);

  // Local UI state
  const [choice, setChoice] = useState<{
    attempt: number | null;
    selectedPiece: "pawn" | TileId | null;
    pendingAction: Action | null;
  }>({ attempt: null, selectedPiece: null, pendingAction: null });
  const selectedPiece = choice.attempt === game?.attemptNumber ? choice.selectedPiece : null;
  const pendingAction = choice.attempt === game?.attemptNumber ? choice.pendingAction : null;
  const setSelectedPiece = (piece: "pawn" | TileId | null) =>
    setChoice((current) => ({ ...current, attempt: game?.attemptNumber ?? null, selectedPiece: piece }));
  const setPendingAction = (action: Action | null) =>
    setChoice((current) => ({ ...current, attempt: game?.attemptNumber ?? null, pendingAction: action }));
  const [submitting, setSubmitting] = useState(false);
  const [joinState, setJoinState] = useState<"idle" | "joining" | "joined" | "failed">("idle");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const wasConnected = useRef(false);

  useEffect(() => {
    if (wasConnected.current && !connection.isWebSocketConnected) {
      console.warn("Game connection lost", { gameId });
    }
    if (connection.isWebSocketConnected) wasConnected.current = true;
  }, [connection.isWebSocketConnected, gameId]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (joinState !== "joined" || myPlayer !== null) return;
    const timeout = window.setTimeout(() => {
      setJoinState("failed");
      setJoinError("Your seat was claimed, but the game has not updated. Check your connection and retry.");
    }, 10000);
    return () => window.clearTimeout(timeout);
  }, [joinState, myPlayer]);

  useEffect(() => {
    if (!convexGameId || !myPlayer || !connection.isWebSocketConnected) return;
    void heartbeat({ gameId: convexGameId }).catch((error) =>
      console.error("Presence update failed:", error),
    );
    const interval = window.setInterval(() => {
      void heartbeat({ gameId: convexGameId }).catch((error) =>
        console.error("Presence update failed:", error),
      );
    }, 15000);
    return () => window.clearInterval(interval);
  }, [convexGameId, myPlayer, connection.isWebSocketConnected, heartbeat]);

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

  const handleJoin = async () => {
    if (!convexGameId || joinState === "joining" || !connection.isWebSocketConnected) return;
    setJoinState("joining");
    setJoinError(null);
    try {
      await joinGame({ gameId: convexGameId });
      setJoinState("joined");
    } catch (error) {
      console.warn("Game join failed", { gameId, error });
      setJoinState("failed");
      setJoinError(error instanceof Error ? error.message : "Could not join the game");
    }
  };

  if (game === undefined) {
    return (
      <div className="flex flex-col items-center">
        <p className="text-sm uppercase">
          {connection.isWebSocketConnected ? "Loading game..." : "Connecting to game service..."}
        </p>
      </div>
    );
  }

  if (game === null) return <p className="text-center">Game not found. Check the link.</p>;
  if (game.status === "retired") {
    return <p className="text-center">This older game has ended. Start a new game to play.</p>;
  }
  if (myPlayer === undefined) return <p className="text-center">Loading game...</p>;
  if (!gameState) return <p className="text-center">Loading game...</p>;

  if (myPlayer === null) {
    if (joinState === "joining" || joinState === "joined") {
      return <p className="text-center">Joining game...</p>;
    }
    if ((game.status !== "waiting_for_p2" && joinState !== "failed") || game.mode !== "pvp") {
      return (
        <p className="max-w-sm text-center">
          This game is full. If you joined from another browser, return to that browser to play.
        </p>
      );
    }
    return (
      <div className="flex flex-col items-center gap-3">
        <p>{joinState === "failed" ? "Could not confirm your seat." : "Player 2 seat is available."}</p>
        <button
          className="border px-3 py-1 uppercase disabled:opacity-50"
          onClick={handleJoin}
          disabled={!connection.isWebSocketConnected}
        >
          {joinState === "failed" ? "Retry join" : "Join game"}
        </button>
        {!connection.isWebSocketConnected && <p role="status">Reconnecting to game service...</p>}
        {joinError && <p role="alert" className="max-w-sm text-center text-sm">{joinError}</p>}
      </div>
    );
  }

  // After the check above, myPlayer is now guaranteed to be 1 | 2
  const currentPlayer = myPlayer;
  const opponentLastSeen = currentPlayer === 1 ? game.player2LastSeen : game.player1LastSeen;
  const opponentOnline = opponentLastSeen !== null && now - opponentLastSeen < 35000;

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
    if (!pendingAction || submitting || game.attemptNumber === null || !connection.isWebSocketConnected) return;
    setSubmitting(true);

    try {
      await submitActionMutation({
        gameId: game._id,
        attemptNumber: game.attemptNumber,
        action: pendingAction,
      });
      setPendingAction(null);
    } catch (err) {
      console.error("Failed to submit action:", err);
      alert("Failed to submit action. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClear = () => {
    if (iSubmitted) return;
    setPendingAction(null);
    setSelectedPiece(null);
  };

  // Waiting for P2
  if (game.status === "waiting_for_p2") {
    return (
      <div className="flex flex-col items-center gap-4">
        <p className="text-sm uppercase">Waiting for Player 2 to join...</p>
        <p className="text-xs">Share this URL with your opponent</p>
        {!connection.isWebSocketConnected && <p role="status">Reconnecting to game service...</p>}
      </div>
    );
  }

  // Winner screen
  if (gameState.winner) {
    return (
      <div className="flex flex-col items-center gap-4">
        <h2 className="font-serif font-semibold uppercase">Winner: Player {gameState.winner}</h2>
        <NewGameButton />
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-center">
      {!connection.isWebSocketConnected && (
        <p role="status" className="mb-3 text-sm">Connection lost. Reconnecting...</p>
      )}
      {/* Status indicators */}
      <div
        className={twJoin(
          "text-background mb-4 px-1 py-0.5 text-sm uppercase",
          currentPlayer === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile",
        )}
      >
        You are Player {currentPlayer}
      </div>

      {game.mode === "pvp" && (
        <p className="mb-3 text-sm" role="status">
          Opponent joined · {opponentOnline ? "online" : "offline"}
        </p>
      )}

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
              disabled={submitting}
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
              disabled={submitting || !connection.isWebSocketConnected}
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
