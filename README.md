# Garmish

<p align="center"><img src="docs/board.svg" width="360" alt="Garmish board in its starting position"></p>

A two-player game of simultaneous moves on a 5×5 board. Play a friend or the AI at [garmish.io](https://www.garmish.io).

## How to play

Score all three of your tiles before your opponent scores theirs. A tile scores when the pawn lands on it.

The board wraps: moving off one edge brings you onto the opposite edge. The pawn starts in the center, and each player has three tiles.

Each turn, both players secretly choose one action:

- **Vote** to move the pawn up, down, left, or right.
- **Move** one of your tiles one space in any direction, including diagonally.

Then the actions resolve:

| Choices | Result |
| --- | --- |
| Both vote the same direction | Pawn moves 2 spaces |
| Both vote different directions | Pawn moves 1 space diagonally |
| Both vote opposite directions | Nothing moves (lockout) |
| One votes, one moves a tile | Both happen |
| Both move tiles to different spaces | Both tiles move |
| Both move tiles to the same space | Nothing moves (lockout) |

A scored tile leaves the board, and its cell becomes dead: nothing can enter it for the rest of the game.

After a lockout, each player's conflicting move is blocked until a turn resolves cleanly. Lockouts stack. If either player runs out of legal moves, all lockouts clear and both players retry the same turn.

The rules are still changing. Endgames with one tile each tend toward stalemate, and I haven't settled on a fix. Have an idea? Let me know!

## Development

1. Install dependencies with `pnpm install`.
2. Run `pnpm exec convex dev` to set up a Convex development deployment. It writes `NEXT_PUBLIC_CONVEX_URL` to `.env.local` and regenerates `convex/_generated/` when Convex functions change.
3. Run `node scripts/generate-auth-keys.mjs` and set the printed `JWT_PRIVATE_KEY` and `JWKS` on the Convex deployment. Use a separate key pair for production.
4. Run `pnpm dev` and open `http://localhost:3000`.

The UI uses Berkeley Mono, a licensed font not included in this repository. `pnpm build` downloads it from a private Vercel Blob store when `BLOB_READ_WRITE_TOKEN` is set; otherwise the UI uses the system monospace font.

To test multiplayer locally, open a game in two browser profiles and join from the second.

## Checks

```sh
pnpm test              # game-flow tests
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```

## AI player

The AI simulates every legal pair of moves and weighs expected value against worst-case risk. The default adaptive policy learns from up to 12 completed attempts. The server archives every completed pair, including lockouts, with its rules version. Earlier games keep their original action records.

The following options run on the Convex deployment.

- `AI_PLAYER_POLICY=jev` predicts the human's next action with the `typesafe-ai/jev` model, falling back to the human's past actions in that game.
- `AI_PLANNER_ENABLED=1` asks an LLM for a broad plan every four turns. Code still validates every move.

Both use `AI_GATEWAY_API_KEY`. With no key, moves resolve locally. Remote inference starts after submission and receives only the board and completed history. If inference stalls, the server falls back to local play after eight seconds, or 40 seconds with planning enabled.

`pnpm ai:bench` plays seeded matches between AI policies and simple scripted opponents, reporting wins, draws, game length, and lockouts:

```sh
pnpm ai:bench --games=100 --seed=7
pnpm ai:bench --candidate=adaptive --games=30
pnpm ai:bench --trace-seed=104736 --p1=adaptive --p2=greedy   # trace one game move by move
```

To compare Jev and local adaptive play as Player 2 against the same seeded adaptive opponent, set `AI_GATEWAY_API_KEY` in your shell and run `pnpm ai:bench --candidate=jev --games=1 --max-attempts=20`. This example makes up to 20 billable gateway requests. It reports prediction accuracy against the simulated opponent, latency and cost when supplied by the gateway. A provider failure stops the benchmark.
