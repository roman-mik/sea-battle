# Sea Battle

A browser-based, two-player Sea Battle game. The planned experience includes invite-only rooms, ship placement, alternating shots, optional timers, pause/resume, and reconnect support.

## Documentation

- [API contract](docs/api-contract.md)
- [Frontend and backend roadmap](docs/roadmap.md)

## Stack and layout

- `client/` — React 19 + Vite + TypeScript frontend
- `server/` — TypeScript, Express 5 + `ws` backend; compiled to `server/dist/`
- Root `npm run dev` — starts the client and server together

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
