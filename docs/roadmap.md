# Sea Battle Frontend and Backend Roadmap

This roadmap is based on the [API contract](./api-contract.md). Build the game incrementally, keeping the server authoritative and integrating at each milestone rather than completing the full client or server in isolation.

## Delivery order

### Milestone 0 — Contract and shared domain model

**Backend**
- Agree the room phases, player/ship/coordinate types, timer settings, event envelope, error codes, and reconnect behavior from the API contract.
- Define TypeScript types for the server's request, event, and state models from the contract; validate all received JSON at runtime rather than relying on compile-time types.
- Define a room state transition function boundary so HTTP handlers, WebSocket handlers, and timer callbacks use the same rules.

**Frontend**
- Define TypeScript client models for room snapshots, own fleet, public opponent shot history, settings, and server events, aligned with the contract.
- Establish a single room-state store/reducer that applies snapshots and ordered server events.

**Exit criteria**
- FE and BE use identical names/shapes for coordinates, orientation, phases, events, and errors.
- Root `npm run typecheck` and `npm run build` pass; runtime validation rejects malformed or invalid client messages.
- Hidden opponent fleet cells are absent from all client-facing state and fixtures.

### Milestone 1 — Room creation, invite, and joining

**Backend**
- Implement room creation and creator/player credentials.
- Generate an invite link/code and implement an atomic, one-seat join operation.
- Implement authenticated snapshot retrieval and WebSocket authentication/subscription.
- Send a fresh player-specific snapshot after every successful WebSocket authentication.
- Add an origin allowlist for HTTP CORS and WebSocket handshakes; construct invite URLs from configured client origin, not request headers.

**Frontend**
- Build create-room controls for display name and optional placement/turn timers.
- Display/copy the invite link and provide a join-by-link flow with a display-name prompt. The link carries the invite code in `/join/{inviteCode}` and the non-secret room ID in a query parameter required by the room-scoped join endpoint.
- Store the opaque player credential across reloads; show clear invalid/full/expired room errors.
- Read the public REST and WebSocket base URLs from the frontend host's build environment variables and verify direct loading of invite routes.
- Build a waiting room with player connection/join status.

**Exit criteria**
- Creator and one opponent can enter the same waiting room on separate clients.
- A third client cannot join, including when two join requests race.
- Refreshing either client restores the same player's room state.

### Milestone 2 — Ship placement and readiness

**Backend**
- Add complete-fleet submission and atomic validation for fleet composition, bounds, orientation, and overlap.
- Start the placement phase and optional placement deadline when the second player joins.
- Keep each fleet private; publish only whether each player has completed placement.
- When a placement deadline expires, generate legal positions for that player's missing ships and publish completion.
- Start battle automatically after both fleets are complete.

**Frontend**
- Implement the 10 × 10 placement grid and render all five ships.
- Support rotate, drag/click placement, local previews, and useful validation feedback.
- Submit the whole fleet; show each player's readiness without revealing the opponent's placement.
- Show the server's placement countdown when enabled.

**Exit criteria**
- Both players can place or rotate all ships, submit valid fleets, and enter battle only after both submissions.
- Invalid placements are rejected without partial server state changes.
- The configured placement timeout fills remaining ships and allows the game to proceed.

### Milestone 3 — Turn-based battle

**Backend**
- Implement legal shot validation, hit/miss resolution, turn switching, sunk/win detection, and room event sequencing.
- Add optional server-side turn deadlines.
- On expiry, choose one unshot opponent cell uniformly, resolve it exactly like a player shot, and advance once.
- Return stable rejections for wrong-turn, repeated-cell, paused, and finished-game actions.

**Frontend**
- Render the player's own fleet and damage plus the opponent target grid and public shot outcomes.
- Enable firing only during the player's turn and disable already-fired cells.
- Display current player and optional server-deadline countdown.
- Render hit/miss, sunk, and game-over feedback from server events.

**Exit criteria**
- Two clients see the same ordered shots and turn changes.
- An invalid shot never changes state; a valid shot is applied once.
- A turn timeout creates a visible server shot and the same turn transition as a manual shot.

### Milestone 4 — Pause and disconnect recovery

**Backend**
- Implement pause/resume; either player may perform either action.
- Freeze the turn clock while paused; do not extend the disconnect grace period because of pause.
- Detect socket loss/heartbeat timeout, freeze remaining phase/turn time, and publish a 15-second grace deadline.
- Allow credential-based reconnect, cancel the grace deadline, and return a current snapshot with timers restored.
- Forfeit to the remaining player when grace expires or a player explicitly leaves.

**Frontend**
- Add pause/resume controls and paused-state rendering.
- Handle transient socket loss/retry and show the reconnect countdown.
- On reconnect, discard stale local state and rebuild from the server snapshot.
- Distinguish reconnectable disconnect from an explicit game forfeit.

**Exit criteria**
- Either player can pause/resume; no turn time elapses while paused.
- Reloading a page can reconnect within 15 seconds and continue from authoritative state.
- After 15 seconds, the connected player receives a forfeit result; reconnecting afterward cannot restore the finished game.

### Milestone 5 — Reliability, accessibility, and release readiness

**Backend**
- Add focused tests for state transitions, room capacity races, timer races, command idempotency, privacy, and reconnect/forfeit boundaries.
- Add structured logs/metrics without credentials, invite secrets, or hidden fleet data.
- Configure the Render service to bind to its provided `PORT`, expose a health check, and handle WebSocket keepalive/reconnects.
- Decide and implement shared room persistence and timer-deadline recovery before promising recovery across server restarts or running multiple instances. The existing in-memory room map is prototype-only.
- Decide room cleanup/expiry, timer bounds, production/preview origin allowlists, and deployment settings.

**Frontend**
- Add responsive layouts, keyboard-accessible board interaction, clear loading/error states, and mobile testing.
- Verify reconnect behavior under reload, network interruption, and delayed event delivery.
- Configure the selected static frontend host (Cloudflare Pages or Vercel) to build from `client/`, publish Vite's `dist/` output, set production/preview API URLs, and serve invite routes on direct navigation.

**Exit criteria**
- End-to-end tests cover a complete game, timer expirations, pause/resume, reload recovery, and forfeit.
- No client-side action can bypass a server rule; no private fleet data leaks to the opponent.
- The hosted client can reach the Render API over HTTPS/WSS from approved origins; unauthorized HTTP and WebSocket origins are rejected.
- Health checks pass, and the behavior of active rooms during Render restarts is either recovered from shared storage or explicitly documented as a prototype limitation.
- The product's production choices for storage, limits, and room expiry are documented.

## Work dependencies

```text
Contract + shared model
    └── Room/invite/join + authenticated snapshots
          └── Fleet placement + automatic battle start
                └── Shots/turns/win + turn timer
                      └── Pause + reconnect grace/forfeit
                            └── End-to-end hardening and release
```

Frontend and backend can proceed in parallel within each milestone once the event/request shapes for that milestone are agreed. Keep a small pair of FE/BE integration checks at every exit criterion; do not defer all integration until the end.

## Initial implementation order

1. Model the room state and write unit tests for legal transitions before wiring network handlers.
2. Implement create/join/snapshot and test two clients plus a rejected third join.
3. Build the client waiting-room flow against those endpoints.
4. Add placement validation and UI, then automatic battle start.
5. Add manual shots and alternate turns before adding timeout-driven shots.
6. Add pause and reconnect/forfeit, then test timer races and reload behavior.
7. Add persistence/deployment choices and complete end-to-end testing.
