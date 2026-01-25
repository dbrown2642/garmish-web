"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "~/convex/_generated/api";
import { getOrCreateSessionId } from "~/lib/session";

export function NewGameButton() {
  const router = useRouter();
  const createGame = useMutation(api.games.createGame);

  const handleNewGame = async () => {
    const sessionId = getOrCreateSessionId();
    const gameId = await createGame({ sessionId });
    router.push(`/game/${gameId}`);
  };

  return (
    <button
      onClick={handleNewGame}
      className="hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase"
    >
      New Game
    </button>
  );
}
