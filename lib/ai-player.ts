import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod/v4";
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

type OutcomeType = "you_score" | "opp_score" | "lockout" | "neutral";

type Outcome = {
  opponentAction: Action;
  type: OutcomeType;
  pawnPosition: Position;
  scoredTileId?: TileId;
  scoredTilePlayer?: 1 | 2;
};

type MoveAnalysis = {
  move: Action;
  outcomes: Outcome[];
};

type TacticalAnalysis = {
  moveAnalyses: MoveAnalysis[];
};

type OpponentIntent = {
  topMoves: string[]; // Formatted actions like "Vote L", "Move A U"
};

// ============================================================================
// TACTICAL ANALYSIS
// ============================================================================

function analyzeTacticalSituation(turnState: TurnState): TacticalAnalysis {
  return analyzeTacticalSituationForPlayer(turnState, 2);
}

function analyzeTacticalSituationForPlayer(turnState: TurnState, player: 1 | 2): TacticalAnalysis {
  const state = turnState.gameState;
  const opponent = player === 1 ? 2 : 1;
  const myMoves = getAvailableActions(turnState, player);
  const oppMoves = getAvailableActions(turnState, opponent);

  const moveAnalyses: MoveAnalysis[] = [];

  // For each of this player's available moves, check all opponent responses
  for (const myMove of myMoves) {
    const outcomes: Outcome[] = [];

    for (const oppMove of oppMoves) {
      // Resolve based on player order
      const result =
        player === 1 ? resolve(state, myMove, oppMove) : resolve(state, oppMove, myMove);

      // Check for lockout
      if (result.lockout) {
        outcomes.push({
          opponentAction: oppMove,
          type: "lockout",
          pawnPosition: state.pawn, // Pawn doesn't move on lockout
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
        const outcomeType = scoredTile.player === player ? "you_score" : "opp_score";
        outcomes.push({
          opponentAction: oppMove,
          type: outcomeType,
          pawnPosition: newState.pawn,
          scoredTileId: scoredTile.id,
          scoredTilePlayer: scoredTile.player,
        });
      } else {
        // Neutral outcome - no scoring, no lockout
        outcomes.push({
          opponentAction: oppMove,
          type: "neutral",
          pawnPosition: newState.pawn,
        });
      }
    }

    moveAnalyses.push({
      move: myMove,
      outcomes,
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

      // Group outcomes by type for better readability
      const youScore = ma.outcomes.filter((o) => o.type === "you_score");
      const oppScore = ma.outcomes.filter((o) => o.type === "opp_score");
      const lockouts = ma.outcomes.filter((o) => o.type === "lockout");
      const neutral = ma.outcomes.filter((o) => o.type === "neutral");

      const parts: string[] = [];

      if (youScore.length > 0) {
        parts.push(
          `   ✓ YOU SCORE (${youScore.length}): ${youScore.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      if (oppScore.length > 0) {
        parts.push(
          `   ✗ OPP SCORES (${oppScore.length}): ${oppScore.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      if (lockouts.length > 0) {
        parts.push(
          `   ⊗ LOCKOUT (${lockouts.length}): ${lockouts.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      if (neutral.length > 0) {
        parts.push(
          `   → Neutral (${neutral.length}): ${neutral.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      return `${idx + 1}. ${moveDesc}\n${parts.join("\n")}`;
    })
    .join("\n\n");

  // Build history section (last 8 turns)
  const historyText =
    history && history.length > 0
      ? `\n\nRECENT HISTORY (last ${Math.min(history.length, 8)} turns)\n` +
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

CRITICAL: You and your opponent submit moves SIMULTANEOUSLY. You cannot see their move before choosing. You must predict what they are likely to do and choose accordingly. The outcomes shown are what happens IF the opponent makes each move - you cannot react after seeing their choice.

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
    .join(", ")}${
    state.tiles.filter((t) => t.scored).length > 0
      ? `\nDead cells: ${state.tiles
          .filter((t) => t.scored)
          .map((t) => `(${t.position.x},${t.position.y})`)
          .join(", ")}`
      : ""
  }${historyText}

STAKES
Scoring opportunities occur almost every turn for both players. **Your opponent is either playing a scoring move or exploiting the move you're likely to make!!!!!!!**

**I REPEAT, YOUR OPPONENT IS EAGER TO SCORE. DON'T CHOOSE A MOVE THAT RESULTS IN THEM SCORING UNLESS YOU'RE CONFIDENT YOU CAN EXPLOIT SOMETHING.

EVEN IF A MOVE RESULTS IN ADVANTAGEOUS POSITION FOR YOU IN THE MAJORITY OF COMBINATIONS, IF IT CAN ALSO RESULT IN AN OPPONENT SCORE YOU SHOULD BE EXCEEDINGLY CAUTIOUS.

YOUR AVAILABLE MOVES (only scoring/lockout outcomes shown)
${moveAnalysisText}`;
}

// ============================================================================
// MOVE EVALUATION
// ============================================================================

function checkImmediateThreat(state: GameState, player: 1 | 2): boolean {
  const pawn = state.pawn;
  const opponent = player === 1 ? 2 : 1;
  const oppTiles = state.tiles.filter((t) => t.player === opponent && !t.scored);

  // Check if any opponent tile is adjacent to pawn (distance 1)
  for (const tile of oppTiles) {
    const dx = Math.abs(tile.position.x - pawn.x);
    const dy = Math.abs(tile.position.y - pawn.y);

    // Consider wrapping
    const wrapDx = Math.min(dx, 5 - dx);
    const wrapDy = Math.min(dy, 5 - dy);

    if (wrapDx <= 1 && wrapDy <= 1 && wrapDx + wrapDy > 0) {
      return true;
    }
  }

  return false;
}

function objectiveHeuristics(outcomes: Outcome[], state: GameState, player: 1 | 2): number {
  let score = 0;

  // Raw counting
  const iScore = outcomes.filter((o) => o.type === "you_score").length;
  const oppScores = outcomes.filter((o) => o.type === "opp_score").length;
  const lockouts = outcomes.filter((o) => o.type === "lockout").length;

  // Basic outcome values
  score += iScore * 10; // Any scoring opportunity is good
  score -= oppScores * 100; // Any opponent score is bad
  score += lockouts * 5; // Lockouts can deny opponent

  // Opponent has immediate threat (adjacent to pawn)?
  const oppHasImmediateThreat = checkImmediateThreat(state, player);
  if (oppHasImmediateThreat && oppScores > 0) {
    score -= 200; // Extra penalty if allowing opponent to score when they're adjacent
  }

  // Bonus for guaranteed scoring (no opponent responses result in opp_score)
  if (iScore > 0 && oppScores === 0) {
    score += 50;
  }

  return score;
}

function evaluateMoveWithPrediction(
  move: Action,
  outcomes: Outcome[],
  opponentIntent: OpponentIntent,
  state: GameState,
  player: 1 | 2,
): number {
  let score = 0;

  for (const outcome of outcomes) {
    const formattedOppAction = formatAction(outcome.opponentAction);
    const isLLMPredicted = opponentIntent.topMoves.includes(formattedOppAction);

    // Value each outcome type
    let value = 0;

    if (outcome.type === "you_score") {
      value = isLLMPredicted ? 300 : 100; // Bonus for scoring against predicted moves
    } else if (outcome.type === "opp_score") {
      value = isLLMPredicted ? -2000 : -200; // MASSIVE penalty for predicted opponent scoring
    } else if (outcome.type === "lockout") {
      value = isLLMPredicted ? 60 : 20; // Bonus for denying predicted moves
    } else {
      value = 0; // neutral
    }

    score += value;
  }

  // Add objective heuristics
  score += objectiveHeuristics(outcomes, state, player);

  return score;
}

// ============================================================================
// OPPONENT PREDICTION
// ============================================================================

async function predictOpponentMoves(
  turnState: TurnState,
  history?: GameHistory,
): Promise<OpponentIntent> {
  const state = turnState.gameState;

  // Analyze from Player 1's perspective
  const p1Analysis = analyzeTacticalSituationForPlayer(turnState, 1);

  const yourScore = state.tiles.filter((t) => t.player === 1 && t.scored).length;
  const oppScore = state.tiles.filter((t) => t.player === 2 && t.scored).length;

  // Build move analysis for Player 1
  const moveAnalysisText = p1Analysis.moveAnalyses
    .map((ma, idx) => {
      const moveDesc = formatAction(ma.move);

      const youScore = ma.outcomes.filter((o) => o.type === "you_score");
      const oppScore = ma.outcomes.filter((o) => o.type === "opp_score");
      const lockouts = ma.outcomes.filter((o) => o.type === "lockout");
      const neutral = ma.outcomes.filter((o) => o.type === "neutral");

      const parts: string[] = [];

      if (youScore.length > 0) {
        parts.push(
          `   ✓ YOU SCORE (${youScore.length}): ${youScore.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      if (oppScore.length > 0) {
        parts.push(
          `   ✗ OPP SCORES (${oppScore.length}): ${oppScore.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      if (lockouts.length > 0) {
        parts.push(
          `   ⊗ LOCKOUT (${lockouts.length}): ${lockouts.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      if (neutral.length > 0) {
        parts.push(
          `   → Neutral (${neutral.length}): ${neutral.map((o) => formatAction(o.opponentAction)).join(", ")}`,
        );
      }

      return `${idx + 1}. ${moveDesc}\n${parts.join("\n")}`;
    })
    .join("\n\n");

  const historyText =
    history && history.length > 0
      ? `\n\nRECENT HISTORY (last ${Math.min(history.length, 8)} turns)\n` +
        history
          .slice(-8)
          .map((turn) => {
            const youAction = formatAction(turn.p1Action);
            const oppAction = formatAction(turn.p2Action);
            return `T${turn.turnNumber}: You ${youAction}, Opp ${oppAction} → ${turn.outcome}`;
          })
          .join("\n")
      : "";

  const prompt = `GARMISH - You are Player 1

RULES
- 5×5 board, edges wrap (toroidal)
- Win: Score all 3 of your tiles (tile and pawn occupy same cell)
  - This can occur by either movement of the pawn or movement of the tile, both should be considered
- Each turn: Both players simultaneously choose to either vote pawn direction (U/D/L/R) OR move one of their tiles (8 directions)
- Resolution:
  * Both vote: same direction = pawn moves 2 spaces, opposite = lockout (no movement), different = diagonal (1 space)
  * One votes, one moves tile: pawn moves 1 space in vote direction, tile moves
  * Both move tiles: both tiles move, pawn doesn't move
- Scored tiles become dead cells (block all movement)

CURRENT STATE
Score: You ${yourScore}/3 | Opponent ${oppScore}/3
Pawn: (${state.pawn.x},${state.pawn.y})
Your tiles: ${state.tiles
    .filter((t) => t.player === 1 && !t.scored)
    .map((t) => `${t.id}(${t.position.x},${t.position.y})`)
    .join(", ")}
Opponent tiles: ${state.tiles
    .filter((t) => t.player === 2 && !t.scored)
    .map((t) => `${t.id}(${t.position.x},${t.position.y})`)
    .join(", ")}${
    state.tiles.filter((t) => t.scored).length > 0
      ? `\nDead cells: ${state.tiles
          .filter((t) => t.scored)
          .map((t) => `(${t.position.x},${t.position.y})`)
          .join(", ")}`
      : ""
  }${historyText}

YOUR AVAILABLE MOVES
${moveAnalysisText}

Select your top 3-5 moves in order of preference. Focus on scoring opportunities and denying opponent threats.`;

  try {
    const { output } = await generateText({
      model: anthropic("claude-haiku-4-5"),
      output: Output.object({
        schema: z.object({
          topMoves: z
            .array(z.string())
            .describe(
              'Your top 3-5 preferred moves in order, formatted like "Vote L" or "Move A U"',
            ),
        }),
      }),
      prompt,
    });

    // Validate we got at least some moves
    const moves = output.topMoves.slice(0, 5); // Take max 5
    return { topMoves: moves.length > 0 ? moves : [] };
  } catch (error) {
    console.error("Opponent prediction failed:", error);
    // Fallback: return empty predictions
    return { topMoves: [] };
  }
}

// ============================================================================
// MAIN AI MOVE GENERATION
// ============================================================================

async function selectBotMove(
  turnState: TurnState,
  history?: GameHistory,
): Promise<{ move: Action; score: number; opponentPrediction: string[] }> {
  const startTime = Date.now();

  // Step 1: Predict opponent's likely moves
  const opponentIntent = await predictOpponentMoves(turnState, history);
  console.log(`Opponent prediction: ${opponentIntent.topMoves.join(", ")}`);

  // Step 2: Analyze our available moves
  const analysis = analyzeTacticalSituation(turnState);

  // Step 3: Evaluate each move with hybrid scoring
  let bestMove = analysis.moveAnalyses[0].move;
  let bestScore = -Infinity;

  for (const ma of analysis.moveAnalyses) {
    const score = evaluateMoveWithPrediction(
      ma.move,
      ma.outcomes,
      opponentIntent,
      turnState.gameState,
      2, // We are Player 2
    );

    if (score > bestScore) {
      bestScore = score;
      bestMove = ma.move;
    }
  }

  console.log(`Bot selected: ${formatAction(bestMove)} (score: ${bestScore})`);
  console.log(`AI move generated in ${Date.now() - startTime}ms`);

  return {
    move: bestMove,
    score: bestScore,
    opponentPrediction: opponentIntent.topMoves,
  };
}

export async function generateAIMove(
  turnState: TurnState,
  history?: GameHistory,
  gameId?: string,
): Promise<Action> {
  try {
    const { move } = await selectBotMove(turnState, history);
    return move;
  } catch (error) {
    console.error("AI move generation failed:", error);
    // Fallback to random valid move
    const analysis = analyzeTacticalSituation(turnState);
    const availableMoves = analysis.moveAnalyses.map((ma) => ma.move);
    return availableMoves[Math.floor(Math.random() * availableMoves.length)];
  }
}
