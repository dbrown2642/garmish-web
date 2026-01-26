import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  games: defineTable({
    // Game mode
    mode: v.union(v.literal("pvp"), v.literal("ai")),

    // Player identity
    player1SessionId: v.string(),
    player2SessionId: v.union(v.string(), v.null()),

    // Game state - pawn position
    pawn: v.object({
      x: v.number(),
      y: v.number(),
    }),

    // Game state - tiles
    tiles: v.array(
      v.object({
        id: v.union(v.literal("A"), v.literal("B"), v.literal("C")),
        player: v.union(v.literal(1), v.literal(2)),
        position: v.object({
          x: v.number(),
          y: v.number(),
        }),
        scored: v.boolean(),
      }),
    ),

    // Game state - scores
    // TODO: Tech debt - Use v.array() after migration: [p1Score, p2Score]
    // Convex doesn't allow numeric keys in v.object(), so using v.any()
    // Runtime type is { 1: number, 2: number }
    scores: v.any(),

    // Game state - winner
    winner: v.union(v.literal(1), v.literal(2), v.null()),

    // Game state - lockouts
    // TODO: Tech debt - Use v.array() after migration: [p1Lockouts, p2Lockouts]
    // Convex doesn't allow numeric keys in v.object(), so using v.any()
    // Runtime type is PlayerLockouts | null from engine.ts
    lockouts: v.any(),

    // Turn tracking
    turnNumber: v.number(),

    // Status
    status: v.union(v.literal("waiting_for_p2"), v.literal("active"), v.literal("completed")),
  }),

  actions: defineTable({
    gameId: v.id("games"),
    turnNumber: v.number(),
    player: v.union(v.literal(1), v.literal(2)),
    action: v.union(
      v.object({
        type: v.literal("vote"),
        direction: v.union(v.literal("U"), v.literal("D"), v.literal("L"), v.literal("R")),
      }),
      v.object({
        type: v.literal("moveTile"),
        tileId: v.union(v.literal("A"), v.literal("B"), v.literal("C")),
        direction: v.union(
          v.literal("U"),
          v.literal("D"),
          v.literal("L"),
          v.literal("R"),
          v.literal("UL"),
          v.literal("UR"),
          v.literal("DL"),
          v.literal("DR"),
        ),
      }),
    ),
  })
    .index("by_game", ["gameId"])
    .index("by_game_turn", ["gameId", "turnNumber"])
    .index("by_game_turn_player", ["gameId", "turnNumber", "player"]),
});
