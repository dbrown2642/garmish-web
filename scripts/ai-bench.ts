import { chooseAction, describeOutcome, POLICIES, type Attempt, type Policy } from "../lib/ai";
import {
  actionKey,
  createInitialState,
  legalActions,
  resolve,
  score,
  winner,
  type GameState,
  type Player,
} from "../lib/engine";
import { predictHumanActions } from "../lib/jev";

const opponents = [...POLICIES, "vote-heavy", "tile-heavy"] as const;
type Opponent = (typeof opponents)[number];
function option(key: string) {
  return process.argv.find((arg) => arg.startsWith("--" + key + "="))?.split("=")[1];
}
const candidate = option("candidate");
const live = candidate === "jev";
const games = Number(option("games") ?? (live ? 1 : 30));
const seed = Number(option("seed") ?? 7);
const limit = Number(option("max-attempts") ?? 100);
if (!Number.isInteger(games) || games < 1 || games > 10000) throw Error("Use 1–10000 games");
if (!Number.isSafeInteger(seed)) throw Error("Invalid seed");
if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw Error("Use 1–1000 attempts");
function rng(n: number) {
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

function move(
  state: GameState,
  player: Player,
  policy: Opponent,
  history: Attempt[],
  random: () => number,
  prediction?: Record<string, number>,
) {
  if (policy === "vote-heavy" || policy === "tile-heavy") {
    const actions = legalActions(state, player);
    const preferred = actions.filter(
      (a) => a.type === (policy === "vote-heavy" ? "vote" : "moveTile"),
    );
    const pool = preferred.length && random() < 0.85 ? preferred : actions;
    return pool[Math.floor(random() * pool.length)];
  }
  return chooseAction(
    state,
    player,
    history.map((h) => (player === 1 ? h.p2Action : h.p1Action)),
    random,
    policy,
    prediction,
  );
}

const metrics = { calls: 0, hits: 0, latency: 0, cost: 0, unpriced: 0 };
async function play(p1: Opponent, p2: Opponent, gameSeed: number, trace = false, jev = false) {
  const first = rng(gameSeed ^ 0x1234567),
    second = rng(gameSeed ^ 0x7654321);
  let state = createInitialState(),
    lockouts = 0;
  const history: Attempt[] = [];
  const visited = new Set<string>();
  while (history.length < limit && !winner(state)) {
    visited.add(JSON.stringify(state));
    // Jev predicts P1 before either move is selected. Fail loudly on provider errors.
    const prediction = jev ? await predictHumanActions(state, history) : undefined;
    const a = move(state, 1, p1, history, first);
    const b = move(state, 2, p2, history, second, prediction?.probabilities);
    if (prediction) {
      const { probabilities, latencyMs, costUsd } = prediction;
      const best = Object.keys(probabilities).reduce((x, y) =>
        probabilities[x] >= probabilities[y] ? x : y,
      );
      metrics.calls++;
      metrics.hits += Number(actionKey(a) === best);
      metrics.latency += latencyMs;
      if (costUsd === null) metrics.unpriced++;
      else metrics.cost += costUsd;
    }
    const { newState, lockout } = resolve(state, a, b);
    const outcome = describeOutcome(state, newState, lockout);
    history.push({ p1Action: a, p2Action: b, outcome });
    if (trace) console.log(history.length, actionKey(a), actionKey(b), outcome);
    if (lockout) lockouts++;
    state = newState;
  }
  return {
    winner: winner(state),
    attempts: history.length,
    lockouts,
    repeated: history.length - visited.size,
    margin: score(state, 2) - score(state, 1),
  };
}

async function compare(policy: Policy, opponent: Opponent, jev = false) {
  let wins = 0,
    losses = 0,
    attempts = 0,
    lockouts = 0,
    repeated = 0,
    margin = 0;
  const start = performance.now();
  for (let i = 0; i < games; i++) {
    // The production predictor models P1, so both live and control use P2.
    for (const asFirst of live ? [false] : [false, true]) {
      const result = await play(
        asFirst ? policy : opponent,
        asFirst ? opponent : policy,
        seed + i * 104729,
        false,
        jev,
      );
      attempts += result.attempts;
      lockouts += result.lockouts;
      repeated += result.repeated;
      margin += asFirst ? -result.margin : result.margin;
      if (result.winner === (asFirst ? 1 : 2)) wins++;
      else if (result.winner) losses++;
    }
  }
  const n = games * (live ? 1 : 2);
  console.log(
    [
      jev ? "jev" : policy,
      opponent,
      `${wins}-${losses}-${n - wins - losses}`,
      ((100 * wins) / n).toFixed(1),
      ...[attempts, lockouts, repeated, margin].map((x) => (x / n).toFixed(2)),
      ((performance.now() - start) / attempts).toFixed(2),
    ].join(" | "),
  );
}

async function main() {
  const trace = option("trace-seed");
  if (trace !== undefined) {
    const p1 = opponents.find((p) => p === (option("p1") ?? "adaptive"));
    const p2 = opponents.find((p) => p === (option("p2") ?? "greedy"));
    if (!p1 || !p2 || !Number.isSafeInteger(Number(trace)) || live)
      throw Error("Use a numeric trace seed and local policies");
    console.log(await play(p1, p2, Number(trace), true));
    return;
  }
  console.log(
    "Candidate | Opponent | W-L-D | win% | attempts/game | lockouts/game | repeats/game | margin/game | ms/attempt",
  );
  if (live) {
    if (!process.env.AI_GATEWAY_API_KEY)
      throw Error("Set AI_GATEWAY_API_KEY for the live Jev benchmark");
    console.log(`Up to ${games * limit} gateway requests. Both candidates play as P2.`);
    await compare("adaptive", "adaptive");
    await compare("adaptive", "adaptive", true);
    console.log({
      calls: metrics.calls,
      top1Percent: (100 * metrics.hits) / metrics.calls,
      meanLatencyMs: metrics.latency / metrics.calls,
      totalCostUsd: metrics.unpriced ? null : metrics.cost,
      unpricedCalls: metrics.unpriced,
    });
    return;
  }
  const policies = POLICIES.filter((p) => !candidate || candidate === p);
  if (!policies.length) throw Error("Unknown candidate");
  for (const policy of policies)
    for (const opponent of opponents) if (policy !== opponent) await compare(policy, opponent);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
