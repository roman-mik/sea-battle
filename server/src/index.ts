import express from 'express';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { StoredRoom } from './types/internal';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const games = new Map<Pick<StoredRoom, 'roomId'>, StoredRoom>();

app.get('/', (_req, res) => {
  res.send('Sea Battle server is running');
});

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
