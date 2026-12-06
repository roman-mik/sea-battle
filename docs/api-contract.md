# Sea Battle API Contract

This document defines the first implementation contract for the two-player game. It is language-neutral: its JSON payloads and protocol semantics are the source of truth regardless of the TypeScript types used by the client and server. It is intentionally transport- and framework-light at the message level, but assumes HTTP for room management and WebSocket for live gameplay. The server is authoritative: clients send player intent and render server-confirmed state.

## 1. Game rules and lifecycle

### Board and fleet

- Each player has a 10 × 10 board. Coordinates are zero-based: `x` and `y` are integers from `0` through `9`.
- Each fleet contains `carrier` (length 5), `battleship` (4), `cruiser` (3), `submarine` (3), and `destroyer` (2). The IDs and lengths are fixed.
- A ship occupies a straight horizontal or vertical line. Ships may not overlap or extend outside the board. Ships may touch.
- A placement submitted to the server includes a stable ship ID, starting cell, and orientation (`horizontal` or `vertical`). Rotation is a client-side placement action represented in the submitted orientation.

### Room lifecycle

`waiting_for_opponent` → `placement` → `battle` → `finished`

- A room has exactly two player slots. Its creator occupies the first slot; only one other player can join.
- When the second player joins, the room enters `placement`. Placement clocks start at this point, if configured.
- The battle starts automatically once both players have submitted complete, valid fleets. No separate start command is needed.
- A placement timer is optional and is configured by the room creator. When it expires, the server fills any missing ships for that player with a randomly generated legal placement.
- A turn timer is optional and is configured by the room creator. When it expires, the server fires at a uniformly selected unshot cell in the current player's opponent board. The automatic shot consumes the turn.
- Players strictly alternate. One accepted shot is one turn. A shot may be made only at a cell that has not already been fired upon.
- A player wins when every cell occupied by the opponent's fleet has been hit.
- Either player may pause or resume a battle. A pause suspends the turn clock; either player may resume. Pause does not stop the 15-second disconnect grace clock.
- On a detected disconnect during placement or battle, the server starts a 15-second reconnect grace period and freezes the current phase/turn timer. A valid reconnect before expiry restores the player's state and remaining phase/turn time. If the player does not reconnect in time, the other player wins by forfeit.
- An explicit `room.leave` command forfeits immediately. A browser close, reload, or lost connection is not an explicit leave.
- Timers and grace periods use server timestamps. The client countdown is display-only.

Timer settings are integer seconds from 1 through 60 or `null` (disabled). Settings are fixed when the room is created. The room-creation endpoint also requires a nonblank display name of at most 255 characters.

## 2. Identity, invite, and privacy

- No registered account is required for this contract. On room creation and successful joining, the server issues an opaque, high-entropy player credential scoped to that room and player.
- The client must retain its credential across reloads and send it for authenticated HTTP requests and WebSocket authentication. Never put the player credential in an invite URL.
- The creator receives a separate invite URL/code. The invite is usable only to fill the second player slot; the server must enforce capacity atomically so concurrent join attempts cannot create a third seat.
- Credentials must be sent only over HTTPS/WSS in deployed environments. Do not write credentials or invite codes to server logs.
- Each player sees their own full fleet and board, but only their shot history and public hit/miss outcomes on the opponent's board. Do not send opponent ship locations, including unhit cells, in snapshots or events.
- A reconnect uses the same player's credential. It cancels the grace deadline and returns an authoritative room snapshot; stale client state is replaced by that snapshot.

### Cloudflare Pages (or Vercel) client and Render server

- The frontend host is not finalized. Cloudflare Pages is a natural option for the Vite static client; Vercel also works. Deploy `server/` as a Node web service on Render. The browser connects directly to Render for HTTP and WebSocket traffic; do not depend on either frontend host proxying WebSockets.
- Configure public client build variables such as `VITE_API_BASE_URL` (for example, `https://<render-service>/apiV1`) and `VITE_WS_URL` (the corresponding `wss://<render-service>/apiV1/ws`) in whichever host is selected. They are public URLs, not secrets. Avoid hard-coding deployment hosts in source.
- Configure the server with a canonical `CLIENT_BASE_URL` and an exact allowlist of production, preview (if enabled), and local development client origins. Development defaults `CLIENT_BASE_URL` to `http://localhost:5173`; production requires it explicitly. Use the canonical client URL to build invite links; do not trust an incoming `Host` header to choose the invite origin.
- The server reads this comma-separated exact-origin allowlist from `CLIENT_ALLOWED_ORIGINS` (for example, `https://game.example.test,http://localhost:5173`). Production startup must fail if it is missing or malformed; development may default to `http://localhost:5173`.
- Apply the origin allowlist to HTTP CORS and separately validate the WebSocket handshake `Origin`. CORS headers alone do not protect WebSocket upgrades. Keep player credentials out of URLs and logs.
- Use HTTPS/WSS in deployed environments. Configure the selected frontend host to serve direct navigation to invite routes such as `/join/{inviteCode}?roomId={roomId}` (including after a page reload).
- The Render service must listen on its provided `PORT` and expose a health-check path suitable for the platform. Keep WebSocket connections alive with ping/pong and reconnect on closure; deploys and service restarts can interrupt active sockets.
- The current server's in-memory `games` map is not durable or shared across instances. A restart/redeploy loses rooms, and multiple server instances would not share room state. Use a shared persistent store and recover timer deadlines before promising game recovery across restarts or running more than one instance. A single-instance, in-memory prototype must explicitly accept that restarts can end active games.
- Persist absolute timer deadlines with room state and re-evaluate expired deadlines after restart. Do not rely only on process-local `setTimeout` callbacks for game correctness.

## 3. HTTP API

Base path: `/apiV1`. Requests and responses use JSON with `Content-Type: application/json`. Authenticated requests use:

```http
Authorization: Bearer <playerCredential>
```

### `POST /apiV1/rooms` — create a room

Request:

```json
{
  "displayName": "Captain",
  "settings": {
    "placementTimerSeconds": 60,
    "turnTimerSeconds": null
  }
}
```

Both timer fields are required; use `null` to disable a timer. The server validates positive integer values against the configured bounds.

Response `201 Created`:

```json
{
  "roomId": "room_opaque_id",
  "playerId": "player_opaque_id",
  "playerCredential": "opaque_secret",
  "inviteUrl": "https://example.test/join/invite_opaque_code",
  "room": {
    "phase": "waiting_for_opponent",
    "players": [
      { "playerId": "player_opaque_id", "displayName": "Captain", "connected": true }
    ],
    "settings": {
      "placementTimerSeconds": 300,
      "turnTimerSeconds": null
    }
  }
}
```

The invite URL is a web-client route, not a credential. It contains the invite code in `/join/{inviteCode}` and the non-secret `roomId` as a query parameter so the client can call the room-scoped join endpoint. Its origin comes from the configured canonical client URL. The server should store only a non-reversible representation of secrets where practical.

### `POST /apiV1/rooms/{roomId}/join` — join with invite

Request:

```json
{
  "inviteCode": "invite_opaque_code",
  "displayName": "Admiral"
}
```

Response `200 OK`:

```json
{
  "roomId": "room_opaque_id",
  "playerId": "player_2_opaque_id",
  "playerCredential": "another_opaque_secret",
  "room": {
    "phase": "placement",
    "players": [
      { "playerId": "player_opaque_id", "displayName": "Captain", "connected": true },
      { "playerId": "player_2_opaque_id", "displayName": "Admiral", "connected": true }
    ],
    "settings": {
      "placementTimerSeconds": 60,
      "turnTimerSeconds": null
    }
  }
}
```

Joining is atomic. Reusing an invite after the second slot is filled, or joining after the room no longer accepts players, fails with `409 ROOM_FULL` or `409 ROOM_NOT_JOINABLE`. An invalid invite code returns `403 INVALID_INVITE_CODE`.

When a placement timer is configured, the server records its deadline when the second player joins. The current implementation does not yet execute timer expiry or automatically complete missing fleets; that behavior depends on WebSocket fleet submission and remains pending.

### `GET /apiV1/rooms/{roomId}` — fetch an authoritative snapshot

Requires `Authorization: Bearer <playerCredential>` for a player in the requested room. Response `200 OK` is the same player-specific room snapshot sent over WebSocket after authentication (see below). Missing or invalid credentials return `401 INVALID_CREDENTIAL`; a valid credential scoped to another room returns `403 NOT_A_ROOM_PLAYER`. The server must not return the other player's ship locations.

### Standard HTTP errors

Errors use one shape:

```json
{
  "error": {
    "code": "ROOM_FULL",
    "message": "This room already has two players."
  }
}
```

Use `400 INVALID_REQUEST` for malformed input, `500 SERVER_CONFIGURATION_ERROR` when required server configuration such as `CLIENT_BASE_URL` is invalid or missing, `401 INVALID_CREDENTIAL` for missing/invalid player credentials, `403 INVALID_INVITE_CODE` for an incorrect room invite and `403 NOT_A_ROOM_PLAYER` for a credential scoped to a different room, `404 ROOM_NOT_FOUND` for an unknown room, `409` for capacity/state conflicts, and `422 INVALID_PLACEMENT` for a well-formed but illegal fleet. Include field-level details for validation errors when useful. Never return success-shaped data for a rejected action.

## 4. WebSocket protocol

Connect to `wss://<host>/apiV1/ws`. The client sends JSON messages; the first message must authenticate and select a room. Do not place credentials in the WebSocket URL.

Every client command has this envelope:

```json
{
  "type": "room.authenticate",
  "requestId": "client-generated-unique-id",
  "roomId": "room_opaque_id",
  "payload": {
    "playerCredential": "opaque_secret"
  }
}
```

After authentication, server messages for that connection are scoped to that room. Every server message contains `type`, `roomId`, and a monotonically increasing room `seq`. Snapshots include the latest `seq`. Clients ignore duplicate/older sequence numbers and use a new snapshot after reconnect instead of assuming they received every event during disconnection.

### Client commands

| Type | Payload | Accepted when |
|---|---|---|
| `room.authenticate` | `playerCredential` | First message on a connection; credential must belong to `roomId` |
| `room.submit_fleet` | `ships: [{ shipId, length, x, y, orientation }]` | Player is in placement and has not submitted a fleet |
| `game.fire` | `x`, `y` | Battle is active, not paused, caller owns the turn, and target is unshot |
| `room.pause` | none | Battle is active and not already paused |
| `room.resume` | none | Battle is paused |
| `room.leave` | none | Player wants to forfeit immediately |

Commands other than `room.authenticate` include a unique `requestId`. Retrying a command with the same `requestId` must not apply it twice; return the original result or a duplicate acknowledgement. The client rotates ships locally while arranging them and submits the final full fleet. The server validates the whole fleet atomically.

Example `room.submit_fleet`:

```json
{
  "type": "room.submit_fleet",
  "requestId": "req-101",
  "roomId": "room_opaque_id",
  "payload": {
    "ships": [
      { "shipId": "carrier", "length": 5, "x": 0, "y": 0, "orientation": "horizontal" },
      { "shipId": "battleship", "length": 4, "x": 0, "y": 2, "orientation": "horizontal" },
      { "shipId": "cruiser", "length": 3, "x": 0, "y": 4, "orientation": "horizontal" },
      { "shipId": "submarine", "length": 3, "x": 0, "y": 6, "orientation": "horizontal" },
      { "shipId": "destroyer", "length": 2, "x": 0, "y": 8, "orientation": "horizontal" }
    ]
  }
}
```

Example `game.fire`:

```json
{
  "type": "game.fire",
  "requestId": "req-102",
  "roomId": "room_opaque_id",
  "payload": { "x": 4, "y": 7 }
}
```

### Server messages

| Type | Meaning and payload |
|---|---|
| `room.authenticated` | Credential accepted; includes `playerId`. The server then sends a player-specific `room.snapshot` |
| `room.snapshot` | Authoritative phase, settings, players/connection flags, caller's own fleet, public shot history, current turn, pause state, server deadlines, and `seq` |
| `room.player_joined` | Public player identity/display name; never includes credentials |
| `room.phase_changed` | New phase and relevant server deadline |
| `room.fleet_status` | Which players have submitted; no ship coordinates |
| `room.fleet_accepted` | Private confirmation to the submitting player, followed by that player's fresh authoritative snapshot (including their own accepted fleet) |
| `game.turn_changed` | Active player and `turnDeadlineAt` or `null` |
| `game.shot_resolved` | Shooter, target coordinate, `hit`/`miss`, and `sunkShipId` (`null` unless that shot sinks a ship); publish the same public outcome for manual and timeout shots |
| `room.paused` / `room.resumed` | Pause state and current active player; resume includes the server-computed turn deadline |
| `room.player_disconnected` | Player identity and `reconnectDeadlineAt` |
| `room.player_reconnected` | Sent to the other player. The reconnecting player receives their own authoritative snapshot |
| `room.game_finished` | Winner player ID and reason: `fleet_destroyed`, `disconnect_forfeit`, or `player_forfeit` |
| `room.game_error` | `NO_LEGAL_SHOTS` and an explanatory message when an invariant leaves the active player without an unshot cell; the server pauses rather than scheduling repeated timeout shots |
| `command.rejected` | `requestId`, stable error `code`, message, and optional field details |

### Snapshot shape

The following is illustrative; implementations may add fields while preserving these semantics:

```json
{
  "type": "room.snapshot",
  "roomId": "room_opaque_id",
  "seq": 17,
  "phase": "battle",
  "paused": false,
  "players": [
    { "playerId": "player_opaque_id", "displayName": "Captain", "connected": true, "fleetSubmitted": true },
    { "playerId": "player_2_opaque_id", "displayName": "Admiral", "connected": true, "fleetSubmitted": true }
  ],
  "settings": { "placementTimerSeconds": 300, "turnTimerSeconds": null },
  "placementDeadlineAt": null,
  "placementTimeRemainingMs": null,
  "you": {
    "playerId": "player_opaque_id",
    "ownShips": [{ "shipId": "carrier", "length": 5, "x": 0, "y": 0, "orientation": "horizontal", "hits": [] }],
    "shotsAtOpponent": [{ "x": 4, "y": 7, "result": "miss" }]
  },
  "activePlayerId": "player_2_opaque_id",
  "turnDeadlineAt": null,
  "turnTimeRemainingMs": null,
  "reconnectDeadlineAt": null
}
```

`ownShips` is always scoped to the authenticated player. The opponent's fleet is never serialized into that player's snapshot. Deadlines are ISO-8601 UTC timestamps from the server. A `null` deadline means the timer is disabled or inactive; when a phase/turn timer is frozen, its deadline is `null` and the matching `*TimeRemainingMs` field contains the remaining duration. The remaining-time fields are `null` when the timer is disabled or not applicable.

### Command rejection codes

The server rejects invalid state/actions without mutating game state. Stable codes include `INVALID_REQUEST`, `ROOM_FULL`, `ROOM_NOT_JOINABLE`, `NOT_IN_PLACEMENT`, `FLEET_ALREADY_SUBMITTED`, `INVALID_PLACEMENT`, `NOT_IN_BATTLE`, `GAME_PAUSED`, `NOT_YOUR_TURN`, `CELL_ALREADY_FIRED`, `NO_LEGAL_SHOTS`, `INVALID_CREDENTIAL`, and `ROOM_FINISHED`.

## 5. Server state and ordering requirements

- Validate every command against current persisted/in-memory authoritative room state before applying it.
- Use TypeScript types to keep client and server code aligned with this contract, but perform runtime validation on all HTTP and WebSocket input. TypeScript types are erased at runtime and do not validate untrusted messages.
- Serialize competing commands per room (notably join, shot, pause/resume, and timeout) so only one transition wins a race.
- Associate timers with absolute server deadlines and cancel/reschedule them when state changes. A disabled timer has no deadline.
- When a socket disconnects or its heartbeat expires, mark the player disconnected once, freeze the phase/turn clock's remaining duration, and publish the grace deadline. A successful reconnect before expiry cancels the forfeit and restores the clock. Grace expiry forfeits the disconnected player.
- On a placement deadline, fill only missing ships using a legal, non-overlapping fleet. On a turn deadline, select uniformly among the active player's opponent cells not yet fired upon.
- For a timed shot and a manual shot, resolve hit/miss, sunk state, winner, and next turn in one atomic transition. Publish public outcomes only after the transition is committed.
- If all shots are exhausted without a winner (not expected with the fixed fleets and win rule), reject further shots and surface an explicit server/game error rather than looping.
- Choosing the frontend host, shared persistence/coordination technology, authentication/accounts, and invite expiry policy are deployment/product decisions not fixed by this first contract. For a public Cloudflare Pages/Render or Vercel/Render deployment, persistence and timer recovery are required before advertising restart-safe reconnects or scaling to multiple server instances.

## 6. End-to-end acceptance checks

1. A creator can configure each timer as disabled or a valid duration, create a room, and share an invite.
2. One opponent can join; a third or competing join attempt is rejected and cannot take a seat.
3. Both players can submit valid fleets; overlap, out-of-bounds, wrong lengths, duplicates/missing ships, or invalid orientation are rejected without revealing either fleet.
4. The room enters battle only after both complete fleets are accepted.
5. Only the active player can fire at an unshot cell; the players alternate after each resolved shot.
6. A turn timeout creates exactly one legal random shot and advances the game exactly once.
7. A placement timeout fills only the missing ships legally, and both users can see that placement is complete without seeing the opponent's layout.
8. Either player can pause and either can resume; paused time does not consume the turn timer.
9. A reload/disconnect can reconnect with the same credential before 15 seconds, recover a snapshot, and continue; the turn/placement clock resumes with remaining time.
10. Missing the grace deadline or explicitly leaving produces a forfeit win for the other player.
