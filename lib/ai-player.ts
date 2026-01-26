import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import type { Action, GameState, Position, TileId, TurnState } from "./engine";
import { getAvailableActions, resolve } from "./engine";

// ============================================================================
// HELPERS
// ============================================================================

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash);
}

// ============================================================================
// TYPES
// ============================================================================

type GameHistory = Array<{
  turnNumber: number;
  p1Action: Action;
  p2Action: Action;
  outcome: string;
}>;

type OutcomeType = "you_score" | "opp_score" | "lockout";

type CriticalOutcome = {
  opponentAction: Action;
  type: OutcomeType;
  pawnPosition?: Position;
  tileId?: TileId;
  tilePosition?: Position;
};

type MoveAnalysis = {
  move: Action;
  criticalOutcomes: CriticalOutcome[];
};

type TacticalAnalysis = {
  moveAnalyses: MoveAnalysis[];
};

// ============================================================================
// TACTICAL ANALYSIS
// ============================================================================

function analyzeTacticalSituation(turnState: TurnState): TacticalAnalysis {
  const state = turnState.gameState;
  const p1Moves = getAvailableActions(turnState, 1);
  const p2Moves = getAvailableActions(turnState, 2);

  const moveAnalyses: MoveAnalysis[] = [];

  // For each of P2's available moves, check all opponent responses
  for (const myMove of p2Moves) {
    const criticalOutcomes: CriticalOutcome[] = [];

    for (const oppMove of p1Moves) {
      const result = resolve(state, oppMove, myMove);

      // Check for lockout
      if (result.lockout) {
        criticalOutcomes.push({
          opponentAction: oppMove,
          type: "lockout",
        });
        continue;
      }

      // Check for scoring
      const newState = result.newState;
      const scoredTile = newState.tiles.find(
        (t) =>
          t.scored &&
          !state.tiles.find((oldT) => oldT.id === t.id && oldT.player === t.player && oldT.scored),
      );

      if (scoredTile) {
        const outcomeType = scoredTile.player === 2 ? "you_score" : "opp_score";
        criticalOutcomes.push({
          opponentAction: oppMove,
          type: outcomeType,
          pawnPosition: newState.pawn,
          tileId: scoredTile.id,
          tilePosition: scoredTile.position,
        });
      }
    }

    moveAnalyses.push({
      move: myMove,
      criticalOutcomes,
    });
  }

  return { moveAnalyses };
}

// ============================================================================
// PROMPT BUILDING
// ============================================================================

function formatAction(action: Action): string {
  if (action.type === "vote") {
    return `Vote ${action.direction}`;
  }
  return `Move ${action.tileId} ${action.direction}`;
}

function buildPrompt(state: GameState, analysis: TacticalAnalysis, history?: GameHistory): string {
  const yourScore = state.tiles.filter((t) => t.player === 2 && t.scored).length;
  const oppScore = state.tiles.filter((t) => t.player === 1 && t.scored).length;

  // Build move analysis section
  const moveAnalysisText = analysis.moveAnalyses
    .map((ma, idx) => {
      const moveDesc = formatAction(ma.move);

      if (ma.criticalOutcomes.length === 0) {
        return `${idx + 1}. ${moveDesc}\n   No critical outcomes`;
      }

      const outcomes = ma.criticalOutcomes
        .map((outcome) => {
          const oppAction = formatAction(outcome.opponentAction);
          if (outcome.type === "lockout") {
            return `   - Opp ${oppAction}: LOCKOUT`;
          } else if (outcome.type === "you_score") {
            return `   - Opp ${oppAction}: YOU SCORE ${outcome.tileId}`;
          } else {
            return `   - Opp ${oppAction}: OPP SCORES ${outcome.tileId}`;
          }
        })
        .join("\n");

      return `${idx + 1}. ${moveDesc}\n${outcomes}`;
    })
    .join("\n\n");

  // Build history section (last 8 turns)
  const historyText =
    history && history.length > 0
      ? `\nRECENT HISTORY (last ${Math.min(history.length, 8)} turns)\n` +
        history
          .slice(-8)
          .map((turn) => {
            const youAction = formatAction(turn.p2Action);
            const oppAction = formatAction(turn.p1Action);
            return `T${turn.turnNumber}: You ${youAction}, Opp ${oppAction} → ${turn.outcome}`;
          })
          .join("\n")
      : "";

  return `GARMISH - You are Player 2

RULES
- 5×5 board, edges wrap (toroidal)
- Win: Score all 3 of your tiles (tile and pawn occupy same cell)
- Each turn: Both players simultaneously choose to either vote pawn direction (U/D/L/R) OR move one of their tiles (8 directions)
- Resolution:
  * Both vote: same direction = pawn moves 2 spaces, opposite = lockout (no movement), different = diagonal (1 space)
  * One votes, one moves tile: pawn moves 1 space in vote direction, tile moves
  * Both move tiles: both tiles move, pawn doesn't move
- Scored tiles become dead cells (block all movement)

STAKES
This is a simultaneous move prediction game. Scoring opportunities occur almost every turn for both players. Both you and your opponent are constantly threatening to score. The player who better predicts their opponent's moves wins. You must engage with the tactical situation every turn - this is a race.

CURRENT STATE
Score: You ${yourScore}/3 | Opponent ${oppScore}/3
Pawn: (${state.pawn.x},${state.pawn.y})
Your tiles: ${state.tiles
    .filter((t) => t.player === 2 && !t.scored)
    .map((t) => `${t.id}(${t.position.x},${t.position.y})`)
    .join(", ")}
Opponent tiles: ${state.tiles
    .filter((t) => t.player === 1 && !t.scored)
    .map((t) => `${t.id}(${t.position.x},${t.position.y})`)
    .join(", ")}
${
  state.tiles.filter((t) => t.scored).length > 0
    ? `Dead cells: ${state.tiles
        .filter((t) => t.scored)
        .map((t) => `(${t.position.x},${t.position.y})`)
        .join(", ")}`
    : ""
}${historyText}

YOUR MOVES (only scoring/lockout outcomes shown)
${moveAnalysisText}

Respond with ONLY the move number (1-${analysis.moveAnalyses.length}).`;
}

// ============================================================================
// RESPONSE PARSING
// ============================================================================

function parseAIResponse(text: string, availableMoves: Action[]): Action {
  // Extract number from response
  const match = text.match(/\b(\d+)\b/);
  if (!match) {
    console.warn("AI response invalid, choosing random move:", text);
    return availableMoves[Math.floor(Math.random() * availableMoves.length)];
  }

  const choice = parseInt(match[1], 10) - 1; // Convert to 0-indexed

  if (choice >= 0 && choice < availableMoves.length) {
    return availableMoves[choice];
  }

  // Fallback to random
  console.warn("AI chose invalid move number, falling back to random");
  return availableMoves[Math.floor(Math.random() * availableMoves.length)];
}

// ============================================================================
// MAIN AI MOVE GENERATION
// ============================================================================

export async function generateAIMove(
  turnState: TurnState,
  history?: GameHistory,
  gameId?: string,
): Promise<Action> {
  // Generate tactical analysis
  const analysis = analyzeTacticalSituation(turnState);

  // Format for LLM
  const prompt = buildPrompt(turnState.gameState, analysis, history);

  try {
    const startTime = Date.now();
    const { text } = await generateText({
      model: google("gemini-3-flash-preview"),
      prompt,
      seed: gameId ? hashString(gameId) : undefined,
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      },
    });
    console.log(`AI move generated in ${Date.now() - startTime}ms`);

    // Parse response into valid Action
    const availableMoves = analysis.moveAnalyses.map((ma) => ma.move);
    return parseAIResponse(text, availableMoves);
  } catch (error) {
    console.error("AI move generation failed:", error);
    // Fallback to random valid move
    const availableMoves = analysis.moveAnalyses.map((ma) => ma.move);
    return availableMoves[Math.floor(Math.random() * availableMoves.length)];
  }
}
