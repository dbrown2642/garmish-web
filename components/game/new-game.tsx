"use client";

import { clearTurnState } from "~/lib/persistence";

export function NewGameButton() {
  const handleReset = () => {
    clearTurnState();
    window.location.reload();
  };

  return (
    <button
      onClick={handleReset}
      className="hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase"
    >
      New Game
    </button>
  );
}
