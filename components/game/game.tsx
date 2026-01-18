"use client";

import { useCallback, useMemo, useState } from "react";
import { twMerge } from "tailwind-merge";
import { Board } from "~/components/board";
import type {
  Action,
  CardinalDirection,
  Direction,
  GameState,
  Player,
  Position,
  TileId,
} from "~/lib/game";
import {
  applyDirection,
  createInitialState,
  getValidPawnDirections,
  getValidTileMoves,
  resolve,
} from "~/lib/game";

type Phase = "p1-select" | "p2-select";

type ValidMove =
  | {
      type: "pawn";
      position: Position;
      direction: CardinalDirection;
    }
  | {
      type: "tile";
      position: Position;
      tileId: TileId;
      direction: Direction;
    };

export function Game() {
  const [gameState, setGameState] = useState<GameState>(createInitialState);
  const [phase, setPhase] = useState<Phase>("p1-select");
  const [p1Action, setP1Action] = useState<Action | null>(null);
  const [selectedPiece, setSelectedPiece] = useState<"pawn" | TileId | null>(null);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);

  const currentPlayer: Player = phase.startsWith("p1") ? 1 : 2;

  const validMoves = useMemo((): ValidMove[] => {
    if (!selectedPiece) return [];

    if (selectedPiece === "pawn") {
      const validDirs = getValidPawnDirections(gameState, currentPlayer);
      return validDirs.map((dir) => ({
        position: applyDirection(gameState.pawn, dir),
        type: "pawn" as const,
        direction: dir,
      }));
    }

    const tileMoves = getValidTileMoves(gameState, currentPlayer);
    return tileMoves
      .filter((m) => m.tileId === selectedPiece)
      .map((m) => ({
        position: m.destination,
        type: "tile" as const,
        tileId: m.tileId,
        direction: m.direction,
      }));
  }, [selectedPiece, gameState, currentPlayer]);

  const handlePieceSelect = useCallback(
    (piece: "pawn" | TileId) => {
      if (pendingAction) return;
      setSelectedPiece(piece);
    },
    [pendingAction],
  );

  const handleMoveSelect = useCallback(
    (position: Position) => {
      const move = validMoves.find(
        (m) => m.position.x === position.x && m.position.y === position.y,
      );
      if (!move) return;

      if (move.type === "pawn") {
        setPendingAction({
          type: "vote",
          direction: move.direction,
        });
      } else {
        setPendingAction({
          type: "moveTile",
          tileId: move.tileId,
          direction: move.direction,
        });
      }
      setSelectedPiece(null);
    },
    [validMoves],
  );

  const handleConfirm = useCallback(() => {
    if (!pendingAction) return;

    if (phase === "p1-select") {
      setP1Action(pendingAction);
      setPendingAction(null);
      setPhase("p2-select");
    } else if (phase === "p2-select" && p1Action) {
      const { newState } = resolve(gameState, p1Action, pendingAction);
      setGameState(newState);
      setP1Action(null);
      setPendingAction(null);
      setPhase("p1-select");
    }
  }, [phase, pendingAction, gameState, p1Action]);

  const handleClear = useCallback(() => {
    setPendingAction(null);
    setSelectedPiece(null);
  }, []);

  // Winner screen
  if (gameState.winner) {
    return (
      <div className="m-5 flex flex-col items-center">
        <h1 className="mb-5 text-2xl font-bold">Gridlock</h1>
        <h2 className="mb-5 text-xl font-bold">Winner: Player {gameState.winner}!</h2>
        <div className="mb-5">
          <div>P1 Score: {gameState.scores[1]}/3</div>
          <div>P2 Score: {gameState.scores[2]}/3</div>
        </div>
        <button
          onClick={() => {
            setGameState(createInitialState());
            setPhase("p1-select");
            setP1Action(null);
            setPendingAction(null);
            setSelectedPiece(null);
          }}
          className="border border-black bg-white px-5 py-2.5 hover:bg-black hover:text-white"
        >
          Reset Game
        </button>
      </div>
    );
  }

  // Check if current player has any valid actions
  const hasValidPawnMoves = getValidPawnDirections(gameState, currentPlayer).length > 0;
  const hasValidTileMoves = getValidTileMoves(gameState, currentPlayer).length > 0;
  const hasAnyValidMoves = hasValidPawnMoves || hasValidTileMoves;

  return (
    <div className="flex flex-col items-center px-5 pt-5">
      <h1 className="mb-5 text-2xl font-bold">Gridlock</h1>

      {!hasAnyValidMoves && (
        <div className="mb-5 border border-black bg-[#fdd] p-2.5">No valid moves available!</div>
      )}

      <div className="mb-5 flex gap-6">
        <div>P1: {gameState.scores[1]}/3</div>
        <div>P2: {gameState.scores[2]}/3</div>
      </div>

      <div className="mb-5 w-96 max-w-full">
        <Board
          state={gameState}
          currentPlayer={currentPlayer}
          validMoves={validMoves}
          selectedPiece={selectedPiece}
          pendingAction={pendingAction}
          onPieceSelect={handlePieceSelect}
          onMoveSelect={handleMoveSelect}
        />
      </div>

      <div className="flex flex-col items-center">
        <h3 className="mb-2.5 font-bold">
          Player {currentPlayer} {currentPlayer === 1 ? "(Green)" : "(Blue)"}
        </h3>
        <div className="mb-2.5">
          {pendingAction ? (
            <div>
              Selected: {pendingAction.type === "vote" ? "Pawn" : `Tile ${pendingAction.tileId}`} →{" "}
              {pendingAction.direction}
            </div>
          ) : selectedPiece ? (
            <div>Selected: {selectedPiece === "pawn" ? "Pawn" : `Tile ${selectedPiece}`}</div>
          ) : (
            <div>Select a piece to move</div>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleClear}
            disabled={!pendingAction && !selectedPiece}
            className={twMerge(
              "border border-black bg-white px-5 py-2",
              pendingAction || selectedPiece
                ? "cursor-pointer hover:bg-black hover:text-white"
                : "cursor-not-allowed opacity-30",
            )}
          >
            CLEAR
          </button>
          <button
            onClick={handleConfirm}
            disabled={!pendingAction}
            className={twMerge(
              "border border-black bg-black px-5 py-2 text-white",
              pendingAction
                ? "cursor-pointer hover:bg-white hover:text-black"
                : "cursor-not-allowed opacity-30",
            )}
          >
            CONFIRM
          </button>
        </div>
      </div>

      {(gameState.lockouts[currentPlayer].pawn.length > 0 ||
        gameState.lockouts[currentPlayer].tile.length > 0) && (
        <div className="border border-black bg-[#fdd] p-2.5 text-sm">
          Locked directions:{" "}
          {[
            ...gameState.lockouts[currentPlayer].pawn,
            ...gameState.lockouts[currentPlayer].tile,
          ].join(", ")}
        </div>
      )}
    </div>
  );
}
