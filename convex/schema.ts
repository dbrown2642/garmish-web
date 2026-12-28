import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { ALL_DIRECTIONS, CARDINAL_DIRECTIONS, TILE_IDS } from "~/lib/engine";

const cardinal = v.union(...CARDINAL_DIRECTIONS.map((d) => v.literal(d)));
const direction = v.union(...ALL_DIRECTIONS.map((d) => v.literal(d)));
const tileId = v.union(...TILE_IDS.map((id) => v.literal(id)));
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

export const aiMetadata = v.object({
  requested: v.string(),
  policy: v.string(),
  model: v.union(v.string(), v.null()),
  planner: v.union(v.string(), v.null()),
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
    rulesVersion: v.optional(v.number()),
    pending: v.optional(v.object({ player, action: actionValidator })),
    aiPlan: v.optional(aiPlanValidator),
    status: v.union(v.literal("waiting_for_p2"), v.literal("active"), v.literal("completed")),
  }),

  attempts: defineTable({
    gameId: v.id("games"),
    attemptNumber: v.number(),
    turnNumber: v.number(),
    rulesVersion: v.number(),
    p1Action: actionValidator,
    p2Action: actionValidator,
    outcome: v.string(),
    ai: v.optional(aiMetadata),
  }).index("by_game_attempt", ["gameId", "attemptNumber"]),

  // Preserve pre-versioning games and their original action timestamps.
  actions: defineTable({
    gameId: v.id("games"),
    turnNumber: v.number(),
    attemptNumber: v.optional(v.number()),
    player,
    action: actionValidator,
    outcome: v.optional(v.string()),
  }).index("by_game_attempt", ["gameId", "attemptNumber"]),
});
