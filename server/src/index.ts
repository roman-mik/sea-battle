import { createServer } from 'node:http';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { StoredRoom } from './types/internal';
import { createRoomHandler, handleJsonParseError } from './room-routes';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const games = new Map<StoredRoom['roomId'], StoredRoom>();

const router = express.Router();

app.use(express.json());
app.use('/apiV1', router);

router.get('/health', (_req, res) => {
  res.send('Sea Battle server is running');
});

router.post('/rooms', createRoomHandler(games));
app.use(handleJsonParseError);

wss.on('connection', (socket) => {
  console.log('WebSocket client connected');

  socket.on('message', (message) => {
    // Echo received messages; replace with game-specific handling as needed.
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(message.toString());
    }
  });

  socket.on('close', () => {
    console.log('WebSocket client disconnected');
  });

  socket.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Sea Battle server listening on port ${port}`);
});
