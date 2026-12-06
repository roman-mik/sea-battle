import { WebSocket } from 'ws';
import type { ServerMessage } from '@sea-battle/api-contract';
import type { StoredRoom } from '../types/internal';

export class WebSocketHub {
  private readonly connections = new Map<string, Map<string, WebSocket>>();

  attach(roomId: string, playerId: string, socket: WebSocket): WebSocket | undefined {
    let roomConnections = this.connections.get(roomId);
    if (!roomConnections) {
      roomConnections = new Map();
      this.connections.set(roomId, roomConnections);
    }
    const previous = roomConnections.get(playerId);
    roomConnections.set(playerId, socket);
    return previous;
  }

  detach(roomId: string, playerId: string, socket: WebSocket): boolean {
    const roomConnections = this.connections.get(roomId);
    if (roomConnections?.get(playerId) !== socket) {
      return false;
    }
    roomConnections.delete(playerId);
    if (roomConnections.size === 0) {
      this.connections.delete(roomId);
    }
    return true;
  }

  get(roomId: string, playerId: string): WebSocket | undefined {
    return this.connections.get(roomId)?.get(playerId);
  }

  emitRoom<T extends ServerMessage>(
    room: StoredRoom,
    createMessage: (roomId: string, seq: number) => T,
  ): T {
    room.seq += 1;
    const message = createMessage(room.roomId, room.seq);
    const roomConnections = this.connections.get(room.roomId);
    if (roomConnections) {
      for (const socket of roomConnections.values()) {
        this.send(socket, message);
      }
    }
    return message;
  }

  emitPlayer<T extends ServerMessage>(
    room: StoredRoom,
    playerId: string,
    createMessage: (roomId: string, seq: number) => T,
  ): T {
    room.seq += 1;
    const message = createMessage(room.roomId, room.seq);
    const socket = this.get(room.roomId, playerId);
    if (socket) {
      this.send(socket, message);
    }
    return message;
  }

  emitOthers<T extends ServerMessage>(
    room: StoredRoom,
    excludedPlayerId: string,
    createMessage: (roomId: string, seq: number) => T,
  ): T {
    room.seq += 1;
    const message = createMessage(room.roomId, room.seq);
    for (const [playerId, socket] of this.connections.get(room.roomId) ?? []) {
      if (playerId !== excludedPlayerId) {
        this.send(socket, message);
      }
    }
    return message;
  }

  send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }
}
