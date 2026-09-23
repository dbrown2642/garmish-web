import { actionKey, buildMoveMatrix, sampleAction, type Policy } from "../lib/ai-policy";
import { createInitialState, getAvailableActions, resolve, type Action, type GameState, type Player } from "../lib/engine";

type Opponent = Policy | "vote-heavy" | "tile-heavy";
type Result = { winner: Player | null; attempts: number; lockouts: number; repeated: number; scores: [number, number] };

const games = Number(process.argv.find((arg) => arg.startsWith("--games="))?.split("=")[1] ?? 30);
const seed = Number(process.argv.find((arg) => arg.startsWith("--seed="))?.split("=")[1] ?? 7);
const maxAttempts = Number(process.argv.find((arg) => arg.startsWith("--max-attempts="))?.split("=")[1] ?? 100);
if (!Number.isInteger(games) || games < 1 || games > 10000) throw new Error("--games must be 1–10000");
if (!Number.isInteger(seed)) throw new Error("--seed must be an integer");
if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 1000) throw new Error("--max-attempts must be 1–1000");

function randomFromSeed(initial: number): () => number {
  let state = initial >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function stateKey(state: GameState): string {
  return JSON.stringify([state.pawn, state.tiles.map((tile) => [tile.position, tile.scored]), state.lockouts]);
}

function chooseMove(
  state: GameState,
  player: Player,
  opponent: Opponent,
  observed: Record<string, number>,
  random: () => number,
): Action {
  if (opponent === "vote-heavy" || opponent === "tile-heavy") {
    const actions = getAvailableActions({ gameState: state, phase: "p1-action", p1PendingAction: null }, player);
    const preferred = actions.filter((action) => action.type === (opponent === "vote-heavy" ? "vote" : "moveTile"));
    const pool = preferred.length && random() < 0.85 ? preferred : actions;
    return pool[Math.floor(random() * pool.length)];
  }
  return sampleAction(buildMoveMatrix(state, player), opponent, observed, random);
}

function play(p1: Opponent, p2: Opponent, gameSeed: number): Result {
  const p1Random = randomFromSeed(gameSeed ^ 0x1234567);
  const p2Random = randomFromSeed(gameSeed ^ 0x7654321);
  let state = createInitialState();
  let lockouts = 0;
  let repeated = 0;
  const visits = new Map<string, number>();
  const observed: [Record<string, number>, Record<string, number>] = [{}, {}];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const key = stateKey(state);
    if (visits.has(key)) repeated++;
    visits.set(key, (visits.get(key) ?? 0) + 1);
    const p1Move = chooseMove(state, 1, p1, observed[1], p1Random);
    const p2Move = chooseMove(state, 2, p2, observed[0], p2Random);
    const result = resolve(state, p1Move, p2Move);
    if (result.lockout) lockouts++;
    observed[0][actionKey(p1Move)] = (observed[0][actionKey(p1Move)] ?? 0) + 1;
    observed[1][actionKey(p2Move)] = (observed[1][actionKey(p2Move)] ?? 0) + 1;
    state = result.newState;
    if (state.winner) return { winner: state.winner, attempts: attempt + 1, lockouts, repeated, scores: [state.scores[1], state.scores[2]] };
  }
  return { winner: null, attempts: maxAttempts, lockouts, repeated, scores: [state.scores[1], state.scores[2]] };
}

const contenders: Policy[] = ["uniform", "greedy", "safe", "adaptive"];
const opponents: Opponent[] = ["uniform", "vote-heavy", "tile-heavy", "greedy", "safe", "adaptive"];
console.log(`Garmish benchmark: ${games} paired seeds, ${maxAttempts} attempt cap, seed ${seed}`);
console.log("Candidate | Opponent | W-L-D | win% | mean attempts | lockouts/game | repeated states/game | mean score margin");
for (const candidate of contenders) {
  for (const opponent of opponents) {
    if (candidate === opponent) continue;
    let wins = 0, losses = 0, draws = 0, attempts = 0, lockouts = 0, repeated = 0, margin = 0;
    for (let match = 0; match < games; match++) {
      for (const swapped of [false, true]) {
        const result = play(swapped ? opponent : candidate, swapped ? candidate : opponent, seed + match * 104729);
        attempts += result.attempts;
        lockouts += result.lockouts;
        repeated += result.repeated;
        margin += swapped ? result.scores[1] - result.scores[0] : result.scores[0] - result.scores[1];
        if (!result.winner) draws++;
        else if ((result.winner === 1) !== swapped) wins++;
        else losses++;
      }
    }
    const n = games * 2;
    console.log(`${candidate} | ${opponent} | ${wins}-${losses}-${draws} | ${((wins + 0.5 * draws) / n * 100).toFixed(1)} | ${(attempts / n).toFixed(1)} | ${(lockouts / n).toFixed(1)} | ${(repeated / n).toFixed(1)} | ${(margin / n).toFixed(2)}`);
  }
}
