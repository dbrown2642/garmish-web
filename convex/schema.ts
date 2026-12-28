import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const cardinal = v.union(v.literal("U"), v.literal("D"), v.literal("L"), v.literal("R"));
const direction = v.union(
  cardinal,
  v.literal("UL"),
  v.literal("UR"),
  v.literal("DL"),
  v.literal("DR"),
);
const tileId = v.union(v.literal("A"), v.literal("B"), v.literal("C"));
const position = v.object({ x: v.number(), y: v.number() });
const player = v.union(v.literal(1), v.literal(2));
const lockouts = v.object({
  pawn: v.array(cardinal),
  tiles: v.object({ A: v.array(direction), B: v.array(direction), C: v.array(direction) }),
});
export const actionValidator = v.union(
  v.object({ type: v.literal("vote"), direction: cardinal }),
  v.object({ type: v.literal("moveTile"), tileId, direction }),
);
export const aiPlanValidator = v.object({
  goal: v.union(v.literal("attack"), v.literal("defend"), v.literal("reposition")),
  targetTile: v.union(tileId, v.null()),
  opponentStyle: v.union(v.literal("votes"), v.literal("tiles"), v.literal("mixed")),
  createdTurn: v.number(),
});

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

    pawn: position,
    tiles: v.array(v.object({ id: tileId, player, position, scored: v.boolean() })),
    lockouts: v.union(v.null(), v.object({ "1": lockouts, "2": lockouts })),
    // Older games persisted values now derived from tiles.
    scores: v.optional(v.object({ "1": v.number(), "2": v.number() })),
    winner: v.optional(v.union(player, v.null())),
    turnNumber: v.number(),
    attemptNumber: v.optional(v.number()),
    aiPlan: v.optional(aiPlanValidator),
    status: v.union(v.literal("waiting_for_p2"), v.literal("active"), v.literal("completed")),
  }),

  actions: defineTable({
    gameId: v.id("games"),
    turnNumber: v.number(),
    attemptNumber: v.optional(v.number()),
    player,
    action: actionValidator,
    outcome: v.optional(v.string()),
  }).index("by_game_attempt", ["gameId", "attemptNumber"]),
});
