import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import type {
  Action,
  CardinalDirection,
  GameState,
  Player,
  Position,
  TileId,
  TurnState,
} from "./engine";
import { getAvailableActions, resolve } from "./engine";

// ============================================================================
// TYPES
// ============================================================================

type ScoringOutcome = {
  player: Player;
  tileId: TileId;
  position: Position;
};

type OffensiveOpportunity = {
  myMove: Action;
  opponentMove: Action | null;
  outcome: ScoringOutcome;
  description: string;
  confidence: "guaranteed" | "conditional";
};

type DefensiveThread = {
  opponentMove: Action;
  myMove: Action | null;
  outcome: ScoringOutcome;
  description: string;
  severity: "critical" | "moderate";
};

type VoteCombination = {
  iVote: CardinalDirection;
  opponentVotes: CardinalDirection;
  pawnLandsAt: Position;
  scoring: ScoringOutcome | null;
  lockout: boolean;
};

type TacticalAnalysis = {
  myAvailableMoves: Action[];
  opponentAvailableMoves: Action[];
  offensiveOpportunities: OffensiveOpportunity[];
  defensiveThreats: DefensiveThread[];
  voteCombinations: VoteCombination[];
};

type GameHistory = Array<{
  turnNumber: number;
  p1Action: Action;
  p2Action: Action;
}>;

// ============================================================================
// TACTICAL ANALYSIS
// ============================================================================

function analyzeTacticalSituation(turnState: TurnState): TacticalAnalysis {
  const state = turnState.gameState;
  const p1Moves = getAvailableActions(turnState, 1);
  const p2Moves = getAvailableActions(turnState, 2);

  const offensiveOpportunities: OffensiveOpportunity[] = [];
  const defensiveThreats: DefensiveThread[] = [];
  const voteCombinations: VoteCombination[] = [];

  // Helper to check if a move scores
  const checkScoring = (
    p1Action: Action,
    p2Action: Action,
  ): { scored: boolean; outcome: ScoringOutcome | null } => {
    const result = resolve(state, p1Action, p2Action);
    if (result.lockout) return { scored: false, outcome: null };

    const newState = result.newState;
    const scoredTile = newState.tiles.find(
      (t) =>
        t.scored &&
        !state.tiles.find((oldT) => oldT.id === t.id && oldT.player === t.player && oldT.scored),
    );

    if (scoredTile) {
      return {
        scored: true,
        outcome: {
          player: scoredTile.player,
          tileId: scoredTile.id,
          position: newState.pawn,
        },
      };
    }

    return { scored: false, outcome: null };
  };

  // ============================================================================
  // OFFENSIVE OPPORTUNITIES (P2 can score)
  // ============================================================================

  for (const myMove of p2Moves) {
    // Check if this move scores regardless of what opponent does
    let scoresRegardless = true;
    let scoringOutcome: ScoringOutcome | null = null;

    for (const oppMove of p1Moves) {
      const { scored, outcome } = checkScoring(oppMove, myMove);
      if (scored && outcome?.player === 2) {
        scoringOutcome = outcome;
      } else if (!scored || outcome?.player === 1) {
        scoresRegardless = false;
        break;
      }
    }

    if (scoresRegardless && scoringOutcome) {
      offensiveOpportunities.push({
        myMove,
        opponentMove: null,
        outcome: scoringOutcome,
        description: `Guaranteed: ${myMove.type === "vote" ? `Vote ${myMove.direction}` : `Move ${myMove.tileId} ${myMove.direction}`} scores tile ${scoringOutcome.tileId} at (${scoringOutcome.position.x},${scoringOutcome.position.y})`,
        confidence: "guaranteed",
      });
    }

    // Check conditional scoring opportunities (scores if opponent does specific things)
    for (const oppMove of p1Moves) {
      const { scored, outcome } = checkScoring(oppMove, myMove);
      if (scored && outcome?.player === 2 && !scoresRegardless) {
        offensiveOpportunities.push({
          myMove,
          opponentMove: oppMove,
          outcome,
          description: `If opponent ${oppMove.type === "vote" ? `votes ${oppMove.direction}` : `moves ${oppMove.tileId} ${oppMove.direction}`} and I ${myMove.type === "vote" ? `vote ${myMove.direction}` : `move ${myMove.tileId} ${myMove.direction}`}, I score ${outcome.tileId}`,
          confidence: "conditional",
        });
      }
    }
  }

  // ============================================================================
  // DEFENSIVE THREATS (P1 can score)
  // ============================================================================

  for (const oppMove of p1Moves) {
    // Check if opponent scores with this move regardless of what P2 does
    let scoresRegardless = true;
    let scoringOutcome: ScoringOutcome | null = null;

    for (const myMove of p2Moves) {
      const { scored, outcome } = checkScoring(oppMove, myMove);
      if (scored && outcome?.player === 1) {
        scoringOutcome = outcome;
      } else if (!scored || outcome?.player === 2) {
        scoresRegardless = false;
        break;
      }
    }

    if (scoresRegardless && scoringOutcome) {
      defensiveThreats.push({
        opponentMove: oppMove,
        myMove: null,
        outcome: scoringOutcome,
        description: `CRITICAL: Opponent ${oppMove.type === "vote" ? `votes ${oppMove.direction}` : `moves ${oppMove.tileId} ${oppMove.direction}`} scores ${scoringOutcome.tileId} regardless of my action`,
        severity: "critical",
      });
    }

    // Check conditional threats (opponent scores if P2 does specific things)
    for (const myMove of p2Moves) {
      const { scored, outcome } = checkScoring(oppMove, myMove);
      if (scored && outcome?.player === 1 && !scoresRegardless) {
        defensiveThreats.push({
          opponentMove: oppMove,
          myMove,
          outcome,
          description: `If opponent ${oppMove.type === "vote" ? `votes ${oppMove.direction}` : `moves ${oppMove.tileId} ${oppMove.direction}`} and I ${myMove.type === "vote" ? `vote ${myMove.direction}` : `move ${myMove.tileId} ${myMove.direction}`}, opponent scores ${outcome.tileId}`,
          severity: "moderate",
        });
      }
    }
  }

  // ============================================================================
  // VOTE COMBINATIONS (all pawn vote scenarios)
  // ============================================================================

  const p2VoteMoves = p2Moves.filter(
    (m): m is { type: "vote"; direction: CardinalDirection } => m.type === "vote",
  );
  const p1VoteMoves = p1Moves.filter(
    (m): m is { type: "vote"; direction: CardinalDirection } => m.type === "vote",
  );

  for (const myVote of p2VoteMoves) {
    for (const oppVote of p1VoteMoves) {
      const result = resolve(state, oppVote, myVote);
      const { outcome } = checkScoring(oppVote, myVote);

      voteCombinations.push({
        iVote: myVote.direction,
        opponentVotes: oppVote.direction,
        pawnLandsAt: result.newState.pawn,
        scoring: outcome || null,
        lockout: result.lockout,
      });
    }
  }

  return {
    myAvailableMoves: p2Moves,
    opponentAvailableMoves: p1Moves,
    offensiveOpportunities,
    defensiveThreats,
    voteCombinations,
  };
}

// ============================================================================
// HISTORY FORMATTING
// ============================================================================

function formatHistory(history: GameHistory): string {
  if (history.length === 0) {
    return "No previous turns";
  }

  return history
    .map((turn) => {
      const p1Str =
        turn.p1Action.type === "vote"
          ? `Vote ${turn.p1Action.direction}`
          : `Move ${turn.p1Action.tileId} ${turn.p1Action.direction}`;
      const p2Str =
        turn.p2Action.type === "vote"
          ? `Vote ${turn.p2Action.direction}`
          : `Move ${turn.p2Action.tileId} ${turn.p2Action.direction}`;
      return `T${turn.turnNumber}: You ${p2Str} | Opp ${p1Str}`;
    })
    .join("\n");
}

// ============================================================================
// PROMPT BUILDING
// ============================================================================

function buildPrompt(state: GameState, analysis: TacticalAnalysis, history?: GameHistory): string {
  const importantVotes = analysis.voteCombinations.filter(
    (vc) => vc.scoring !== null || vc.lockout,
  );

  const historySection =
    history && history.length > 0
      ? `
GAME HISTORY (${history.length} turns)
${formatHistory(history)}
`
      : "";

  return `GARMISH - You are Player 2

RULES
- 5×5 board, edges wrap (toroidal)
- Win: Score all 3 of your tiles (when pawn lands on them OR tile lands on pawn)
- Each turn: Both players simultaneously vote pawn direction (U/D/L/R) OR move a tile (cardinal directions or diagonals)
- Vote outcomes: Same direction = 2 spaces, opposite = lockout, different = diagonal
- Scored tiles become dead cells that block movement

CURRENT STATE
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
}
${historySection}
TACTICAL ANALYSIS
Offensive (you score):
${analysis.offensiveOpportunities.length === 0 ? "- None" : analysis.offensiveOpportunities.map((o) => `- [${o.confidence.toUpperCase()}] ${o.description}`).join("\n")}

Defensive (opponent threatens):
${analysis.defensiveThreats.length === 0 ? "- None" : analysis.defensiveThreats.map((t) => `- [${t.severity.toUpperCase()}] ${t.description}`).join("\n")}

${importantVotes.length > 0 ? `Key vote outcomes:\n${importantVotes.map((v) => `- You:${v.iVote} Opp:${v.opponentVotes} → (${v.pawnLandsAt.x},${v.pawnLandsAt.y})${v.lockout ? " LOCKOUT" : ""}${v.scoring ? ` P${v.scoring.player} SCORES` : ""}`).join("\n")}` : ""}

YOUR AVAILABLE MOVES
${analysis.myAvailableMoves.map((m, i) => `${i + 1}. ${m.type === "vote" ? `Vote ${m.direction}` : `Move ${m.tileId} ${m.direction}`}`).join("\n")}

DECISION FRAMEWORK:
1. ANALYZE RISK/REWARD: For each available move, identify:
   - Which opponent moves result in YOU scoring (from Offensive section)
   - Which opponent moves result in OPPONENT scoring (from Defensive section)
   - Which opponent moves result in neutral positioning

2. PREDICT OPPONENT: Based on game history and current board state:
   - Is opponent in scoring position? (likely to be aggressive)
   - Is opponent defending? (likely to block your threats)
   - What patterns have they shown? (aggressive vs defensive player style)

3. CHOOSE BASED ON EXPECTED VALUE:
   - If opponent likely blocks you: choose positioning/defensive move
   - If opponent likely goes for their own score: choose the counter that blocks them OR go for mutual scoring race
   - If opponent pattern is unclear: balance offense and defense

4. SCORING URGENCY: Consider score state - if you're behind, take more risks; if ahead, play safer

CRITICAL: Both Offensive and Defensive sections may reference the SAME move of yours. A move isn't "safe" or "dangerous" in isolation - it depends on what you predict the opponent will do. Use game history to infer opponent tendencies.

Respond with ONLY the move number (1-${analysis.myAvailableMoves.length}).`;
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

export async function generateAIMove(turnState: TurnState, history?: GameHistory): Promise<Action> {
  // Generate tactical analysis
  const analysis = analyzeTacticalSituation(turnState);

  // Format for LLM
  const prompt = buildPrompt(turnState.gameState, analysis, history);

  try {
    const startTime = Date.now();
    const { text } = await generateText({
      model: google("gemini-3-flash-preview"),
      prompt,
      temperature: 0.7,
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
    return parseAIResponse(text, analysis.myAvailableMoves);
  } catch (error) {
    console.error("AI move generation failed:", error);
    // Fallback to random valid move
    return analysis.myAvailableMoves[Math.floor(Math.random() * analysis.myAvailableMoves.length)];
  }
}
