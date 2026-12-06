import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientCommand } from '@sea-battle/api-contract';
import type { StoredPlayer, StoredRoom } from '../types/internal';
import { hashSecret } from '../rooms/secrets';
import {
  getCommandRequestId,
  getMessageRoomId,
  isAuthenticationCommand,
  parseClientCommand,
} from './protocol';
import { WebSocketHub } from './hub';
import { RoomGame } from './game';

const AUTHENTICATION_TIMEOUT_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const WS_PATH = '/apiV1/ws';

function rejectUpgrade(
  requestSocket: import('node:stream').Duplex,
  status: number,
  reason: string,
): void {
  requestSocket.write(
    `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  requestSocket.destroy();
}

function getOrigin(request: IncomingMessage): string | undefined {
  const origin = request.headers.origin;
  return typeof origin === 'string' ? origin : undefined;
}

export class WebSocketProtocolServer {
  private readonly hub = new WebSocketHub();
  private readonly game: RoomGame;
  private readonly wss: WebSocketServer;
  private readonly alive = new WeakMap<WebSocket, boolean>();
  private heartbeat?: NodeJS.Timeout;
  private upgradeHandler?: (
    request: IncomingMessage,
    socket: import('node:stream').Duplex,
    head: Buffer,
  ) => void;

  constructor(
    private readonly rooms: Map<string, StoredRoom>,
    private readonly allowedOrigins: Set<string>,
  ) {
    this.game = new RoomGame(this.hub);
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: 64 * 1024,
    });
  }

  attach(server: Server): void {
    this.upgradeHandler = (request, socket, head) => {
      let url: URL;
      try {
        url = new URL(request.url ?? '/', 'http://localhost');
      } catch {
        rejectUpgrade(socket, 400, 'Bad Request');
        return;
      }
      if (url.pathname !== WS_PATH || url.search.length > 0) {
        rejectUpgrade(socket, 404, 'Not Found');
        return;
      }
      const origin = getOrigin(request);
      if (!origin || !this.allowedOrigins.has(origin)) {
        rejectUpgrade(socket, 403, 'Forbidden');
        return;
      }

      this.wss.handleUpgrade(request, socket, head, (webSocket) => {
        this.wss.emit('connection', webSocket, request);
      });
    };
    server.on('upgrade', this.upgradeHandler);
    this.wss.on('connection', (socket) => this.handleConnection(socket));
    this.startHeartbeat();
  }

  playerJoined(room: StoredRoom, player: StoredPlayer): void {
    this.game.playerJoined(room, player);
  }

  close(server: Server): void {
    if (this.upgradeHandler) {
      server.off('upgrade', this.upgradeHandler);
      this.upgradeHandler = undefined;
    }
    if (this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = undefined;
    }
    this.game.stop();
    for (const socket of this.wss.clients) {
      socket.close(1001, 'Server shutting down');
    }
    this.wss.close();
  }

  private handleConnection(socket: WebSocket): void {
    let authenticated: { room: StoredRoom; player: StoredPlayer } | undefined;
    const authTimeout = setTimeout(() => {
      if (!authenticated && socket.readyState === WebSocket.OPEN) {
        socket.close(1008, 'Authentication required');
      }
    }, AUTHENTICATION_TIMEOUT_MS);
    authTimeout.unref();
    this.alive.set(socket, true);

    socket.on('pong', () => this.alive.set(socket, true));
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        if (authenticated) {
          this.rejectMalformed(authenticated, data.toString());
        } else {
          socket.close(1003, 'Text JSON messages are required');
        }
        return;
      }

      let value: unknown;
      try {
        value = JSON.parse(data.toString());
      } catch {
        if (authenticated) {
          this.rejectMalformed(authenticated, undefined);
        } else {
          socket.close(1008, 'A valid authentication message is required');
        }
        return;
      }

      const command = parseClientCommand(value);
      if (!authenticated) {
        if (!command || !isAuthenticationCommand(command)) {
          socket.close(1008, 'The first message must authenticate');
          return;
        }
        const session = this.authenticate(command, socket);
        if (!session) {
          return;
        }
        authenticated = session;
        clearTimeout(authTimeout);
        this.game.connected(session.room, session.player);
        this.game.sendAuthenticated(session.room, session.player, socket);
        this.game.sendSnapshot(session.room, session.player, socket);
        return;
      }

      if (!command) {
        this.rejectMalformed(authenticated, value);
        return;
      }
      if (isAuthenticationCommand(command)) {
        this.game.rejectInvalidCommand(
          authenticated.room,
          authenticated.player,
          command.requestId ?? 'auth',
        );
        return;
      }
      if (command.roomId !== authenticated.room.roomId) {
        this.game.rejectInvalidCommand(
          authenticated.room,
          authenticated.player,
          command.requestId,
        );
        return;
      }
      this.game.handleCommand(
        authenticated.room,
        authenticated.player,
        socket,
        command,
      );
    });

    socket.on('close', () => {
      clearTimeout(authTimeout);
      if (authenticated && this.hub.detach(
        authenticated.room.roomId,
        authenticated.player.playerId,
        socket,
      )) {
        this.game.disconnected(authenticated.room, authenticated.player);
      }
    });

    socket.on('error', (error) => {
      console.error('WebSocket connection error:', error.message);
    });
  }

  private authenticate(
    command: Extract<ClientCommand, { type: 'room.authenticate' }>,
    socket: WebSocket,
  ): { room: StoredRoom; player: StoredPlayer } | undefined {
    const room = this.rooms.get(command.roomId);
    const credentialHash = hashSecret(command.payload.playerCredential);
    const player = room?.players.find(
      (roomPlayer) => roomPlayer.credentialHash === credentialHash,
    );
    if (!room || !player) {
      this.game.sendAuthenticationRejected(
        command.roomId,
        room?.seq ?? 0,
        socket,
        command.requestId ?? 'authenticate',
      );
      socket.close(1008, 'Invalid room credential');
      return undefined;
    }

    const previousSocket = this.hub.attach(room.roomId, player.playerId, socket);
    if (previousSocket && previousSocket !== socket) {
      previousSocket.close(4001, 'Connection replaced by a newer session');
    }
    return { room, player };
  }

  private rejectMalformed(
    authenticated: { room: StoredRoom; player: StoredPlayer },
    value: unknown,
  ): void {
    const requestId = getCommandRequestId(value);
    const roomId = getMessageRoomId(value);
    if (requestId && roomId === authenticated.room.roomId) {
      this.game.rejectInvalidCommand(
        authenticated.room,
        authenticated.player,
        requestId,
      );
      return;
    }
    this.game.rejectInvalidCommand(
      authenticated.room,
      authenticated.player,
      'invalid-message',
    );
  }

  private startHeartbeat(): void {
    this.heartbeat = setInterval(() => {
      for (const socket of this.wss.clients) {
        if (socket.readyState !== WebSocket.OPEN) {
          continue;
        }
        if (this.alive.get(socket) === false) {
          socket.terminate();
          continue;
        }
        this.alive.set(socket, false);
        socket.ping();
      }
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeat.unref();
  }
}
