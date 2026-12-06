# Sea Battle client

The client uses React, Vite, TypeScript, and React Router. It creates private rooms, joins by invite, supports ship placement and turn-based play, and reconnects using the room credential saved in browser storage.

From the repository root, start the client and server together with `npm run dev`. From this directory, `npm run dev` starts only the Vite development server.

The client defaults to `http://localhost:3000/apiV1` for HTTP and derives `ws://localhost:3000/apiV1/ws` for WebSocket connections. Set `VITE_API_BASE_URL` and `VITE_WS_URL` to the public API and WebSocket URLs for other environments. These are public endpoints, not secrets. Invite links require direct navigation support for `/join/{inviteCode}` and preserve the `roomId` query parameter.

Player credentials are kept in local browser storage to restore a room after reload. The server currently keeps rooms in memory, so a server restart ends active rooms.

`npm run typecheck` checks the TypeScript sources, `npm run build` checks types and creates the production Vite build, and `npm run lint` runs Oxlint.
