"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "~/convex/_generated/api";
import { getOrCreateSessionId } from "~/lib/session";

export function NewGameButton() {
  const router = useRouter();
  const createGame = useMutation(api.games.createGame);

  const handleNewGame = async (mode: "pvp" | "ai") => {
    const sessionId = getOrCreateSessionId();
    const gameId = await createGame({ sessionId, mode });
    router.push(`/game/${gameId}`);
  };

  return (
    <div className="flex flex-col items-start">
      <button
        onClick={() => handleNewGame("pvp")}
        className="hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase"
      >
        Play PVP
      </button>
      <button
        onClick={() => handleNewGame("ai")}
        className="hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase"
      >
        Play LLM
      </button>
    </div>
  );
}
