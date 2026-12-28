import { useState, type ReactElement } from "react";
import { legalActions, type Action, type GameState, type Player, type TileId } from "~/lib/engine";
import { Board } from "./board";

type PlayProps = {
  gameState: GameState;
  currentPlayer: Player;
  connected: boolean;
  submitted: boolean;
  result: ReactElement | null;
  opponentOnline: boolean | null;
  submit: (action: Action) => Promise<void>;
};

export function Play({
  gameState,
  currentPlayer,
  connected,
  submitted,
  result,
  opponentOnline,
  submit,
}: PlayProps) {
  const [choice, setChoice] = useState<"pawn" | TileId | Action | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "failed">("idle");
  const submitting = status === "sending";
  const selectedPiece = !submitted && typeof choice === "string" ? choice : null;
  const pendingAction = !submitted && typeof choice === "object" ? choice : null;
  const available = selectedPiece
    ? legalActions(gameState, currentPlayer).filter(
        (a) => (a.type === "vote" ? "pawn" : a.tileId) === selectedPiece,
      )
    : [];
  const handleConfirm = async () => {
    if (!pendingAction || submitting || !connected) return;
    setStatus("sending");
    try {
      await submit(pendingAction);
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <div className="flex w-full flex-col items-center">
      {!connected && (
        <p role="status" className="mb-3 text-sm">
          Connection lost. Reconnecting...
        </p>
      )}
      {/* Status indicators */}
      <div
        className={`text-background mb-4 px-1 py-0.5 text-sm uppercase ${currentPlayer === 1 ? "bg-board-player1-tile" : "bg-board-player2-tile"}`}
      >
        You are Player {currentPlayer}
      </div>

      {!result && opponentOnline !== null && (
        <p className="mb-3 text-sm" role="status">
          Opponent joined · {opponentOnline ? "online" : "offline"}
        </p>
      )}

      <div className="mb-6 w-md max-w-full">
        <Board
          state={gameState}
          currentPlayer={currentPlayer}
          availableActions={available}
          selectedPiece={selectedPiece}
          pendingAction={pendingAction}
          disabled={!!result || submitted || submitting}
          onSelect={setChoice}
        />
      </div>

      {result ?? (
        <div>
          {status === "failed" && <p role="alert">Could not submit. Please try again.</p>}
          {!pendingAction && !selectedPiece && !submitted && (
            <p className="text-foreground cursor-default px-2 py-0.5 text-lg uppercase">
              Make your move
            </p>
          )}

          {submitted && (
            <p className="text-foreground cursor-default px-2 py-0.5 text-lg uppercase">
              {opponentOnline === null ? "AI is thinking..." : "Waiting for opponent"}
            </p>
          )}

          <div className="flex flex-col gap-2">
            {(pendingAction || selectedPiece) && !submitted && (
              <button
                onClick={() => {
                  setChoice(null);
                  setStatus("idle");
                }}
                disabled={submitting}
                className={`border-foreground bg-background hover:text-background cursor-pointer px-2 py-0.5 text-lg ${
                  currentPlayer === 1
                    ? "text-board-player1-tile hover:bg-board-player1-pending"
                    : "text-board-player2-tile hover:bg-board-player2-pending"
                }`}
              >
                RESET
              </button>
            )}
            {pendingAction && !submitted && (
              <button
                onClick={handleConfirm}
                disabled={submitting || !connected}
                className={`text-background cursor-pointer px-2 py-0.5 text-2xl ${
                  currentPlayer === 1
                    ? "bg-board-player1-tile hover:bg-board-player1-pending border-board-player1-tile"
                    : "bg-board-player2-tile hover:bg-board-player2-pending border-board-player2-tile"
                }`}
              >
                CONFIRM
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
