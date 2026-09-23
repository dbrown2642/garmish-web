# Garmish

A two-player 5×5 board game built with Next.js, Convex, and anonymous Convex Auth. Games can also be played against an AI opponent.

## Development

1. Install dependencies with `pnpm install`.
2. Configure a Convex development deployment with `pnpm exec convex dev`. This creates `.env.local` with `NEXT_PUBLIC_CONVEX_URL`.
3. Generate an RSA key pair with `node scripts/generate-auth-keys.mjs`. Set its `JWT_PRIVATE_KEY` and `JWKS` values as environment variables on the **development Convex deployment**. Keep the private key out of Git. Generate a separate pair for production.
4. Run `pnpm dev` and open `http://localhost:3000`.

`pnpm exec convex dev` regenerates `convex/_generated/` after Convex functions change. Production deployment needs the same two auth environment variables before the new code is deployed. Existing games created with browser-supplied session IDs are displayed as retired; new games use authenticated anonymous identities.

## Checks

- `pnpm test` runs backend game-flow tests in `convex-test`.
- `pnpm lint` checks style.
- `pnpm exec tsc --noEmit` checks types.
- `pnpm build` checks the production Next.js build.

For a manual join check, open the local app in two different browser profiles. Create a PvP game in one, open its link in the other, and press **Join game**. Refresh both, try a third profile, then disconnect and reconnect one player. The UI distinguishes a claimed seat from recent online presence.
