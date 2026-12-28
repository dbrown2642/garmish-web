"use client";

import { useConvexConnectionState, useMutation, useQuery } from "convex/react";
import { makeFunctionReference, type FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "~/convex/_generated/api";
import type { Id } from "~/convex/_generated/dataModel";
import { winner, type Action, type Player } from "~/lib/engine";
import { legacyBlocks, type LegacyLockouts } from "~/lib/legacy";
import { NewGameButton } from "./new-game";
import { Play } from "./play";

// The deployed pre-versioning API returns seat and submission state separately.
type SeatArgs = { gameId: Id<"games"> };
const getSeat = makeFunctionReference<"query", SeatArgs, Player | null>("games:getMyPlayer");
const hasSubmitted = makeFunctionReference<"query", SeatArgs, boolean>("games:haveISubmitted");
const submitLegacy = makeFunctionReference<"mutation", SeatArgs & { action: Action }, null>(
  "games:submitAction",
);
type GameView = NonNullable<FunctionReturnType<typeof api.games.getGame>>;
type LegacyView = Omit<
  GameView,
  "player" | "submitted" | "opponentLastSeen" | "blocked" | "needsRecovery"
> & {
  lockouts: LegacyLockouts | null;
  player1LastSeen: number | null;
  player2LastSeen: number | null;
};

function useGame(view: GameView | LegacyView | null | undefined) {
  const legacy = view && !("player" in view) ? view : null;
  const args = legacy ? { gameId: legacy._id } : "skip";
  const player = useQuery(getSeat, args);
  const submitted = useQuery(hasSubmitted, args);
  const submit = useMutation(api.games.submitAction);
  const oldSubmit = useMutation(submitLegacy);

  if (!view) return view;
  if ("player" in view) return { ...view, submit };
  if (player === undefined || submitted === undefined) return undefined;
  return {
    ...view,
    player,
    submitted,
    blocked: legacyBlocks(view.lockouts),
    opponentLastSeen: player === 1 ? view.player2LastSeen : view.player1LastSeen,
    needsRecovery: false,
    submit: ({ gameId, action }: SeatArgs & { action: Action; attemptNumber: number }) =>
      oldSubmit({ gameId, action }),
  };
}

type GameProps = {
  gameId: string;
};

export function Game({ gameId }: GameProps) {
  const connection = useConvexConnectionState();
  const game = useGame(useQuery(api.games.getGame, { gameId }));
  const convexGameId = game?._id;

  const resume = useMutation(api.games.resumeAI);
  const heartbeat = useMutation(api.games.heartbeat);

  const [now, setNow] = useState(() => Date.now());

  const showPresence = game?.mode === "pvp" && game.status === "active" && !!game.player;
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
  if (!game.player) {
    if (game.status !== "waiting_for_p2" || game.mode !== "pvp")
      return (
        <p className="max-w-sm text-center">
          This game is full. If you joined from another browser, return to that browser to play.
        </p>
      );
    return <JoinGame gameId={game._id} connected={connection.isWebSocketConnected} />;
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

  const won = winner(game);
  const { attemptNumber, opponentLastSeen } = game;
  if (attemptNumber === null) return null;
  if (game.needsRecovery)
    return (
      <button
        className="cursor-pointer underline"
        disabled={!connection.isWebSocketConnected}
        onClick={() =>
          void resume({ gameId: game._id, attemptNumber }).catch(() =>
            alert("Could not resume game. Please try again."),
          )
        }
      >
        Resume AI game
      </button>
    );
  return (
    <Play
      key={game._id + ":" + attemptNumber}
      gameState={game}
      currentPlayer={game.player}
      connected={connection.isWebSocketConnected}
      submitted={game.submitted}
      result={
        won ? (
          <div className="flex flex-col items-center gap-4">
            <h2 aria-live="polite" className="font-serif font-semibold uppercase">
              Winner: Player {won}
            </h2>
            <NewGameButton />
          </div>
        ) : null
      }
      opponentOnline={
        game.mode === "ai" ? null : opponentLastSeen !== null && now - opponentLastSeen < 35000
      }
      submit={async (action) => {
        await game.submit({ gameId: game._id, attemptNumber, action });
      }}
    />
  );
}

function JoinGame({ gameId, connected }: { gameId: Id<"games">; connected: boolean }) {
  const join = useMutation(api.games.joinGame);
  const [state, setState] = useState<"idle" | "joining" | "failed">("idle");
  async function claim() {
    setState("joining");
    try {
      await join({ gameId });
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="flex flex-col items-center gap-3">
      {state === "failed" ? (
        <p role="alert">Could not confirm your seat.</p>
      ) : (
        <p>Player 2 seat is available.</p>
      )}
      <button
        className="border px-3 py-1 uppercase disabled:opacity-50"
        disabled={!connected || state === "joining"}
        onClick={claim}
      >
        {state === "joining" ? "Joining game..." : state === "failed" ? "Retry join" : "Join game"}
      </button>
      {!connected && <p role="status">Reconnecting to game service...</p>}
    </div>
  );
}
