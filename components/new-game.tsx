"use client";

import { clearTurnState } from "~/lib/persistence";

export function NewGameButton() {
  return (
    <button
      onClick={() => clearTurnState()}
      className="hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase"
    >
      New Game
    </button>
  );
}
