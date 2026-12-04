# Garmish

A two-player 5×5 board game built with Next.js, Convex, and anonymous Convex Auth. Games can also be played against an AI opponent.

## Development

1. Install dependencies with `pnpm install`.
2. Configure a Convex development deployment with `pnpm exec convex dev`. This creates `.env.local` with `NEXT_PUBLIC_CONVEX_URL`.
3. Generate an RSA key pair with `node scripts/generate-auth-keys.mjs`. Set its `JWT_PRIVATE_KEY` and `JWKS` values as environment variables on the **development Convex deployment**. Keep the private key out of Git. Generate a separate pair for production.
4. Run `pnpm dev` and open `http://localhost:3000`.

`pnpm exec convex dev` regenerates `convex/_generated/` after Convex functions change. Production deployment needs the same two auth environment variables before the new code is deployed. Existing games created with browser-supplied session IDs are displayed as retired; new games use authenticated anonymous identities.

The UI uses Berkeley Mono, a licensed font that is not included in this repository. `pnpm build` runs `scripts/fetch-fonts.mjs`, which downloads it from a private Vercel Blob store when `BLOB_READ_WRITE_TOKEN` is set. Without the token, the UI falls back to the system monospace font.

## Checks

- `pnpm test` runs backend game-flow tests in `convex-test`.
- `pnpm lint` checks style.
- `pnpm exec tsc --noEmit` checks types.
- `pnpm build` checks the production Next.js build.

For a manual join check, open the local app in two different browser profiles. Create a PvP game in one, open its link in the other, and press **Join game**. Refresh both, try a third profile, then disconnect and reconnect one player. The UI distinguishes a claimed seat from recent online presence.

## AI player

The default AI simulates every legal move pair and balances predicted value against worst-case risk. Set `AI_PLAYER_POLICY=jev` on the Convex deployment to use Jev's prediction of the human's next action. If Jev fails or no Gateway key is available, the AI uses observed human actions from that game. Set `AI_PLANNER_ENABLED=1` to request a broad plan from `openai/gpt-6-luna` every four turns. The planner is optional and code validates each actual move. Both services use `AI_GATEWAY_API_KEY` set on the Convex deployment; keep it out of Git.

Use `pnpm ai:bench --games=100 --seed=7` for seeded, seat-swapped policy matches against random, vote-heavy, tile-heavy, greedy, and defensive opponents. It reports wins, draws, game length, lockouts, repeated states, and score margin. A capped game counts as a draw. This is a regression tool, not a measure of human-level play. In the first small run, adaptive play beat simple opponents but often stalled against greedy play. Judge Jev with held-out human actions and prediction calibration, and judge the whole AI with human matches, win rate, game length, latency, error rate, and Gateway spend. Include ablations with the planner and Jev independently disabled. Do not tune and report final results on the same games.

To inspect one matchup, use `pnpm ai:bench --candidate=adaptive --games=30`. To trace each move and detect loops, use `pnpm ai:bench --trace-seed=104736 --p1=adaptive --p2=greedy`. The benchmark also has an experimental `adaptive-conditional` candidate, which remembers opponent actions for exact repeated board states; it is not used in live games. In a small comparison it reduced some draws, but did not reliably stop late-game cycles. The next policy candidate should address multi-turn endgames before it replaces the deployed policy.
