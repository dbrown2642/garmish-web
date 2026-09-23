import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export default defineSchema({
  ...authTables,
  games: defineTable({
    // Game mode
    mode: v.union(v.literal("pvp"), v.literal("ai")),

    // Player identity
    // Old games remain schema-valid but are retired by the new game API.
    player1SessionId: v.optional(v.string()),
    player2SessionId: v.optional(v.union(v.string(), v.null())),
    player1UserId: v.optional(v.id("users")),
    player2UserId: v.optional(v.union(v.id("users"), v.null())),
    player1LastSeen: v.optional(v.number()),
    player2LastSeen: v.optional(v.number()),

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
    attemptNumber: v.optional(v.number()),
    aiPlan: v.optional(v.object({
      goal: v.union(v.literal("attack"), v.literal("defend"), v.literal("reposition")),
      targetTile: v.union(v.literal("A"), v.literal("B"), v.literal("C"), v.null()),
      opponentStyle: v.union(v.literal("votes"), v.literal("tiles"), v.literal("mixed")),
      createdTurn: v.number(),
    })),

    // Status
    status: v.union(v.literal("waiting_for_p2"), v.literal("active"), v.literal("completed")),
  }),

  actions: defineTable({
    gameId: v.id("games"),
    turnNumber: v.number(),
    attemptNumber: v.optional(v.number()),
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
    .index("by_game_turn_player", ["gameId", "turnNumber", "player"])
    .index("by_game_attempt", ["gameId", "attemptNumber"])
    .index("by_game_attempt_player", ["gameId", "attemptNumber", "player"]),
});
