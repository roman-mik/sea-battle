# Sea Battle

A real-time, browser-based Sea Battle game built as a full-stack pet project. Create a private room, share its invite link, place your fleet, and take turns trying to find your opponent's ships.

[Play the live app](https://sea-battle-bq3.pages.dev)

## Project highlights

- Private, invite-only rooms for two players
- Interactive ship placement and turn-based battles
- Optional placement and turn timers
- Server-authoritative game state over HTTP and WebSockets
- Room-session recovery after a page reload using a saved player credential
- React interface built with TypeScript

The server currently stores rooms in memory, so active games are lost on server restart. Persistent storage and timer recovery are not implemented yet.

## Documentation

- [API contract](docs/api-contract.md)
- [Frontend and backend roadmap](docs/roadmap.md)

## Stack and architecture

- **Frontend:** React 19, React Router, TypeScript, and Vite. The client handles room creation and joining, ship placement, and the game interface.
- **Backend:** Node.js with TypeScript, Express 5 for HTTP endpoints, and `ws` for real-time WebSocket communication. The server validates player actions and owns the authoritative room and game state.
- **Shared contract:** `api-contract/` contains the TypeScript models for API requests and responses, room snapshots, and WebSocket commands and events. Both client and server use it to stay aligned.
- **Monorepo:** npm workspaces keep the client, server, and shared contract together. Root scripts run development servers, type checks, and production builds.

## Local development

Install dependencies for the root, client, and server packages from the repository root:

```sh
npm install
```

Start both development servers from the repository root:

```sh
npm run dev
```

The Vite client is available at `http://localhost:5173`; the server listens on port `3000` by default (or `PORT` if set).
The server allows this local client origin and uses it to build invite links by default outside production. Production deployments must set `CLIENT_BASE_URL` to the canonical client URL and `CLIENT_ALLOWED_ORIGINS` to a comma-separated list of exact client origins (for example, `https://game.example.test`); WebSocket upgrades and HTTP CORS use this allowlist.

Run the TypeScript checks and production builds from the repository root:

```sh
npm run typecheck
npm run build
```

The server is compiled with `tsc`; its production start command is `npm --prefix server start` after building. Node.js can also strip erasable TypeScript syntax directly in recent versions (v22.18+), but that does not type-check the code; this project uses compiled JavaScript for server execution.

## Planned hosting

The frontend host is still undecided; Cloudflare Pages is a good fit for the static Vite client, and Vercel is also an option. The backend is planned for Render. Deployment settings and requirements are described in the [API contract](docs/api-contract.md).

The planned client build uses `client/`, `npm run build`, and Vite's `dist/` output. The client will need the Render API and WebSocket URLs configured at build time. The server will need the selected frontend origin configured for HTTP CORS and WebSocket Origin validation.

**Prototype limitation:** room state is currently in memory. Server restarts lose active rooms, and multiple server instances would not share state. Persistent storage and timer recovery are required before promising restart-safe games or horizontal scaling.
