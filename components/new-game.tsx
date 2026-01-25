"use client";

import { useRouter } from "next/navigation";

export function NewGameButton() {
  const router = useRouter();

  const handleNewGame = () => {
    const gameId = crypto.randomUUID();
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
