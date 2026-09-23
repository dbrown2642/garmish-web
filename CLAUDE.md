# Garmish - Technical Specification

## Board Setup

- **Grid**: 5×5 with toroidal topology (edges wrap: left↔right, top↔bottom)
- **Coordinates**: (0,0) = top-left, (4,4) = bottom-right
- **Pawn**: Starts at (2,2) - center square
- **Player 1 Tiles**:
    - A: (0,1)
    - B: (4,1)
    - C: (1,4)
- **Player 2 Tiles**:
    - A: (4,3)
    - B: (0,3)
    - C: (3,0)
- **Symmetry**: All tile positions have 180° rotational symmetry around (2,2)

## Win Condition

First player to score all 3 of their tiles wins. Tiles are scored when the pawn lands on them.

## Dead Cells

When a tile is scored, that cell becomes a **dead cell**:

- Dead cells are permanently blocked for the rest of the game
- Neither tiles nor the pawn can move into a dead cell
- Dead cells are not available as destinations when selecting moves
- The pawn remains inside the dead cell until it is moved by one or both players
- If both players vote same direction and the 2-space destination is a dead cell: **lockout occurs**
- If votes produce a diagonal and the diagonal destination is a dead cell: **lockout occurs**

## Turn Structure

### 1. Selection Phase

Both players simultaneously and secretly select one action:

- **Vote**: Choose cardinal direction (U/D/L/R) to move pawn
- **Move Tile**: Choose one unscored tile and direction (U/D/L/R/UL/UR/DL/DR) to move it 1 space

### 2. Resolution Phase

#### Case A: Both players voted

Calculate vector sum of votes:

- **Same direction**: Pawn moves 2 spaces in that direction
- **Opposite directions**: No movement, **lockout occurs**
- **Different directions**: Pawn moves 1 space diagonally (sum of vectors)

#### Case B: Both players moved tiles

- If tiles move to **same destination**: Neither moves, **lockout occurs**
- If tiles move to **different destinations**: Both tiles move to their destinations

#### Case C: One voted, one moved tile

- Pawn moves 1 space in voted direction
- Tile moves to its destination

### 3. Scoring Phase

After all movement resolves:

- If pawn occupies same square as any tile, that tile is **scored**
- Scored tiles are removed from board
- Scored tiles cannot be moved

### 4. Lockout System

When lockout occurs:

- **Pawn vote lockout**: Each player adds their chosen direction to their own personal pawn lockout list
- **Tile move lockout**: Each player adds their chosen direction to their own personal tile lockout list for that tile
- Players must select again with their locked directions disabled
- Lockout directions **accumulate** for each player until turn successfully resolves
- **Turn does not advance** - board state is unchanged except accumulated lockouts; the attempt number advances
- All lockouts clear when turn successfully resolves

## Special Rules

### Tile Blocking

- Tiles cannot occupy same space (no stacking)
- Moving into space occupied by own tile: **not a valid move**
- Moving into space occupied by opponent tile: **not a valid move**

### Movement Wrapping

All coordinates wrap:

```
wrap(x) = ((x % 5) + 5) % 5
```

### Lockout Accumulation Example

1. P1 votes L, P2 votes R → lockout, P1 locks L, P2 locks R
2. P1 votes U, P2 votes D → lockout, P1 locks U (now locked: L, U), P2 locks D (now locked: R, D)
3. P1 can still vote D or R; P2 can still vote L or U
4. Turn resolves → all lockouts clear for both players

## Action Space

- **Pawn voting**: 4 options (U/D/L/R), reduced by active lockouts
- **Tile movement**: Up to 3 tiles × 8 directions = 24 options, reduced by scored tiles and active lockouts
- **Total per player**: 4-28 options depending on game state

# Technical Architecture

## Stack

- **Next.js 16** (App Router) with server/client components
- **Convex** - Real-time backend and database
- **TypeScript** - Strict mode enabled
- **Tailwind CSS** - Utility-first styling

## Project Structure

```
/app
  /game/[id]/page.tsx           # Dynamic route for game instances
  /convex-client-provider.tsx   # Convex React client wrapper
  layout.tsx                    # Root layout with Convex Auth provider

/components
  game.tsx                      # Main game orchestration component
  board.tsx                     # 5×5 grid renderer
  cell.tsx                      # Individual cell with hover states
  new-game.tsx                  # Game creation button

/lib
  engine.ts                     # Pure game logic (framework-agnostic)

/convex
  schema.ts                     # Database schema (games, actions tables)
  games.ts                      # Mutations and queries for game state
```

## Architecture Decisions

### Game Logic Separation
- **`lib/engine.ts`** contains all game rules as pure functions
- Framework-agnostic - can be used by any frontend or backend
- All validation, movement, lockout, and scoring logic lives here
- No side effects or I/O operations

### Multiplayer Model
- **Simultaneous submission** - both players submit actions independently
- Turn resolves when both players have submitted
- Players can change their action before opponent submits
- Real-time updates via Convex subscriptions

### State Management
- **Server-authoritative** - Convex backend is source of truth
- Client uses `useQuery` for reactive reads
- Client uses `useMutation` for writes (validated server-side)
- No client-side state persistence

### Player Identity
- Convex Auth creates a verified anonymous identity before game actions are available
- Game records store authenticated user IDs, and Convex functions derive the caller's ID from the auth context
- Browser storage preserves anonymous identity across refreshes in the same browser
- Public game queries exclude player identities and credentials

### Routing
- Dynamic route: `/game/[id]`
- Game IDs are Convex-generated document IDs
- Player 1 creates game → gets ID → shares URL
- Player 2 visits URL → chooses **Join game** to claim the seat

## Data Flow

```
User Action
    ↓
Game Component (client)
    ↓
useMutation(api.games.submitAction)
    ↓
Convex Backend
    ↓
engine.ts validation
    ↓
Store in actions table
    ↓
Both players submitted?
    ↓ Yes
engine.ts resolution
    ↓
Update game state
    ↓
useQuery subscribes (both clients)
    ↓
React re-renders
```

# Writing Code For This Project

## Code Style Guidelines

- **Imports**: Use path aliases (`~/`). No wildcard exports.
- **Components**: Each component module in `./components/` must have an index.ts that exports its public interface.
- **Types**: Use TypeScript with strict mode. Explicit function return types required in server actions. Use types over interfaces.
- **Naming**: Use kebab-case for files/directories, PascalCase for components, camelCase for functions/variables.
- **Styling**: Use Tailwind CSS with tailwind-merge for conditional class names.

## Git Rules

**NEVER** push a git commit. You do not have permission to push changes to remote.

Prefix commit titles with:

- `feat:` for new functionality is created
- `fix:` for bugs or improvements
- `chore:` for tech debt or housekeeping

Commit titles should be short. Ideally no more than 60 characters roughly. No commit descriptions.

## Instructions

This codebase will outlive you. Every shortcut becomes someone else's burden. Every hack compounds into technical debt that slows the whole team down.

You are helping shape the future of this project, a product that users depend on. The patterns you perpetuate will be copied.

Fight entropy. Hold your work to a high standard.
