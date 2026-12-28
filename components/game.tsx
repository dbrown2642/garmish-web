"use client";

import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "~/convex/_generated/api";
import { winner } from "~/lib/engine";
import { NewGameButton } from "./new-game";
import { Play } from "./play";

type GameProps = {
  gameId: string;
};

export function Game({ gameId }: GameProps) {
  const connection = useConvexConnectionState();
  const game = useQuery(api.games.getGame, { gameId });
  const convexGameId = game?._id;
  const myPlayer = game?.player;
  // Convex mutations
  const joinGame = useMutation(api.games.joinGame);
  const submitActionMutation = useMutation(api.games.submitAction);
  const heartbeat = useMutation(api.games.heartbeat);

  const [joinState, setJoinState] = useState<"idle" | "joining" | "joined" | "failed">("idle");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const showPresence = game?.mode === "pvp" && game.status === "active" && !!myPlayer;
  useEffect(() => {
    if (!showPresence || !convexGameId || !connection.isWebSocketConnected) return;
    const pulse = () => void heartbeat({ gameId: convexGameId }).catch(console.error);
    pulse();
    const send = window.setInterval(pulse, 15000);
    const tick = window.setInterval(() => setNow(Date.now()), 5000);
    return () => {
      window.clearInterval(send);
      window.clearInterval(tick);
    };
  }, [showPresence, convexGameId, connection.isWebSocketConnected, heartbeat]);

  useEffect(() => {
    if (joinState !== "joined" || myPlayer !== null) return;
    const timeout = window.setTimeout(() => {
      setJoinState("failed");
      setJoinError(
        "Your seat was claimed, but the game has not updated. Check your connection and retry.",
      );
    }, 10000);
    return () => window.clearTimeout(timeout);
  }, [joinState, myPlayer]);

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
        <p>
          {joinState === "failed" ? "Could not confirm your seat." : "Player 2 seat is available."}
        </p>
        <button
          className="border px-3 py-1 uppercase disabled:opacity-50"
          onClick={handleJoin}
          disabled={!connection.isWebSocketConnected}
        >
          {joinState === "failed" ? "Retry join" : "Join game"}
        </button>
        {!connection.isWebSocketConnected && <p role="status">Reconnecting to game service...</p>}
        {joinError && (
          <p role="alert" className="max-w-sm text-center text-sm">
            {joinError}
          </p>
        )}
      </div>
    );
  }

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
  const won = winner(game);
  if (won) {
    return (
      <div className="flex flex-col items-center gap-4">
        <h2 className="font-serif font-semibold uppercase">Winner: Player {won}</h2>
        <NewGameButton />
      </div>
    );
  }

  const { attemptNumber, opponentLastSeen } = game;
  if (attemptNumber === null) return null;
  return (
    <Play
      key={game._id + ":" + attemptNumber}
      gameState={game}
      currentPlayer={myPlayer}
      connected={connection.isWebSocketConnected}
      submitted={game.submitted}
      opponentOnline={
        game.mode === "ai" ? null : opponentLastSeen !== null && now - opponentLastSeen < 35000
      }
      submit={async (action) => {
        await submitActionMutation({ gameId: game._id, attemptNumber, action });
      }}
    />
  );
}
