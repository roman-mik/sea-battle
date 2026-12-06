import { createServer, type Server } from 'node:http';
import express from 'express';
import cors from 'cors';
import { StoredRoom } from './types/internal';
import { createRoomHandler } from './rooms/create-room';
import { joinRoomHandler } from './rooms/join-room';
import { getRoomHandler } from './rooms/get-room';
import { handleJsonParseError } from './middleware/json-parse-error';
import { getAllowedOrigins } from './ws/origins';
import { WebSocketProtocolServer } from './ws/server';

export interface ServerRuntime {
  app: express.Express;
  server: Server;
  rooms: Map<StoredRoom['roomId'], StoredRoom>;
  webSockets: WebSocketProtocolServer;
}

export function createServerRuntime(): ServerRuntime {
  const app = express();
  const server = createServer(app);
  const rooms = new Map<StoredRoom['roomId'], StoredRoom>();
  const allowedOrigins = getAllowedOrigins();
  const webSockets = new WebSocketProtocolServer(rooms, allowedOrigins);
  const router = express.Router();

  app.use(
    cors({
      origin: (origin, callback) => {
        callback(null, origin === undefined || allowedOrigins.has(origin));
      },
      allowedHeaders: ['Authorization', 'Content-Type'],
      methods: ['GET', 'POST', 'OPTIONS'],
    }),
  );
  app.use(express.json());
  app.use('/apiV1', router);

  router.get('/health', (_req, res) => {
    res.send('Sea Battle server is running');
  });

  router.post('/rooms', createRoomHandler(rooms));
  router.post('/rooms/:roomId/join', joinRoomHandler(
    rooms,
    (room, player) => webSockets.playerJoined(room, player),
  ));
  router.get('/rooms/:roomId', getRoomHandler(rooms));
  app.use(handleJsonParseError);

  webSockets.attach(server);
  return { app, server, rooms, webSockets };
}

if (require.main === module) {
  const runtime = createServerRuntime();
  const port = Number(process.env.PORT) || 3000;
  runtime.server.listen(port, () => {
    console.log(`Sea Battle server listening on port ${port}`);
  });
}
