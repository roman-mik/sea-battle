import type {
  ClientCommand,
  CommandErrorCode,
  Coordinate,
  FleetShipPlacement,
  ServerMessage,
  ShipId,
} from '@sea-battle/api-contract';
import type { WebSocket } from 'ws';
import type { StoredPlayer, StoredRoom } from '../types/internal';
import { generateLegalFleet } from './fleet';
import { WebSocketHub } from './hub';
import { validateFleet } from './protocol';
import { buildRoomSnapshot } from '../rooms/snapshot';

const RECONNECT_GRACE_MS = 15_000;
const SHIP_IDS: readonly ShipId[] = [
  'carrier',
  'battleship',
  'cruiser',
  'submarine',
  'destroyer',
];
interface RoomTimers {
  placement?: NodeJS.Timeout;
  turn?: NodeJS.Timeout;
  reconnect: Map<string, NodeJS.Timeout>;
}

interface CommandContext {
  player: StoredPlayer;
  responses: ServerMessage[];
  emitRoom<T extends ServerMessage>(
    createMessage: (roomId: string, seq: number) => T,
  ): T;
  emitPlayer<T extends ServerMessage>(
    playerId: string,
    createMessage: (roomId: string, seq: number) => T,
  ): T;
}

type RoomEmitter = (
  createMessage: (roomId: string, seq: number) => ServerMessage,
) => ServerMessage;

function getOtherPlayer(
  room: StoredRoom,
  playerId: string,
): StoredPlayer | undefined {
  return room.players.find((player) => player.playerId !== playerId);
}

function shipCoordinates(ship: FleetShipPlacement): Coordinate[] {
  return Array.from({ length: ship.length }, (_, index) => ({
    x: ship.x + (ship.orientation === 'horizontal' ? index : 0),
    y: ship.y + (ship.orientation === 'vertical' ? index : 0),
  }));
}

function isShipHit(
  ship: FleetShipPlacement,
  shots: StoredPlayer['shotsAtOpponent'],
): boolean {
  return shipCoordinates(ship).every((coordinate) =>
    shots.some(
      (shot) =>
        shot.x === coordinate.x &&
        shot.y === coordinate.y &&
        shot.result === 'hit',
    ),
  );
}

function hasUnshotCell(shots: StoredPlayer['shotsAtOpponent']): boolean {
  return shots.length < 100;
}

export class RoomGame {
  private readonly timers = new Map<string, RoomTimers>();
  private readonly requestResults = new Map<
    string,
    Map<string, ServerMessage[]>
  >();

  constructor(
    private readonly hub: WebSocketHub,
  ) {}

  playerJoined(room: StoredRoom, player: StoredPlayer): void {
    this.schedulePlacementTimer(room);
    this.hub.emitRoom(room, (roomId, seq) => ({
      type: 'room.player_joined',
      roomId,
      seq,
      player: {
        playerId: player.playerId,
        displayName: player.displayName,
        connected: player.connected,
      },
    }));
    this.hub.emitRoom(room, (roomId, seq) => ({
      type: 'room.phase_changed',
      roomId,
      seq,
      phase: room.phase,
      deadlineAt: room.placementDeadlineAt,
    }));
  }

  connected(room: StoredRoom, player: StoredPlayer): void {
    const wasReconnecting = !player.connected && player.reconnectDeadlineAt !== null;
    player.connected = true;
    if (!wasReconnecting) {
      return;
    }

    this.clearReconnectTimer(room.roomId, player.playerId);
    player.reconnectDeadlineAt = null;
    const anotherPlayerDisconnected = room.players.some(
      (roomPlayer) =>
        roomPlayer.playerId !== player.playerId &&
        !roomPlayer.connected &&
        roomPlayer.reconnectDeadlineAt !== null,
    );
    if (!anotherPlayerDisconnected) {
      if (room.phase === 'placement') {
        this.restorePlacementTimer(room);
      } else if (room.phase === 'battle' && !room.paused) {
        this.restoreTurnTimer(room);
      }
    }

    this.hub.emitOthers(room, player.playerId, (roomId, seq) => ({
      type: 'room.player_reconnected',
      roomId,
      seq,
      playerId: player.playerId,
    }));
    this.sendSnapshotToOtherPlayer(room, player.playerId);
  }

  disconnected(room: StoredRoom, player: StoredPlayer): void {
    if (!player.connected || (room.phase !== 'placement' && room.phase !== 'battle')) {
      player.connected = false;
      return;
    }

    player.connected = false;
    if (room.phase === 'placement') {
      this.freezePlacementTimer(room);
    } else if (!room.paused) {
      this.freezeTurnTimer(room);
    }

    const reconnectDeadlineAt = new Date(Date.now() + RECONNECT_GRACE_MS).toISOString();
    player.reconnectDeadlineAt = reconnectDeadlineAt;
    this.hub.emitOthers(room, player.playerId, (roomId, seq) => ({
      type: 'room.player_disconnected',
      roomId,
      seq,
      player: {
        playerId: player.playerId,
        displayName: player.displayName,
        connected: false,
      },
      reconnectDeadlineAt,
    }));
    this.sendSnapshotToOtherPlayer(room, player.playerId);
    this.scheduleReconnectTimer(room, player);
  }

  handleCommand(
    room: StoredRoom,
    player: StoredPlayer,
    socket: WebSocket,
    command: Exclude<ClientCommand, { type: 'room.authenticate' }>,
  ): void {
    // Keep room mutations synchronous; Node then serializes commands and timer callbacks.
    const playerRequests = this.getPlayerRequestResults(room.roomId, player.playerId);
    const previousResult = playerRequests.get(command.requestId);
    if (previousResult) {
      for (const message of previousResult) {
        this.hub.send(socket, message);
      }
      return;
    }

    const responses: ServerMessage[] = [];
    const context: CommandContext = {
      player,
      responses,
      emitRoom: (createMessage) => {
        const message = this.hub.emitRoom(room, createMessage);
        responses.push(message);
        return message;
      },
      emitPlayer: (playerId, createMessage) => {
        const message = this.hub.emitPlayer(room, playerId, createMessage);
        if (playerId === player.playerId) {
          responses.push(message);
        }
        return message;
      },
    };

    this.dispatch(room, context, command);
    playerRequests.set(command.requestId, responses);
  }

  rejectInvalidCommand(
    room: StoredRoom,
    player: StoredPlayer,
    requestId: string,
  ): void {
    this.hub.emitPlayer(room, player.playerId, (roomId, seq) => ({
      type: 'command.rejected',
      roomId,
      seq,
      requestId,
      code: 'INVALID_REQUEST',
      message: 'Command is malformed or not supported.',
    }));
  }

  sendSnapshot(room: StoredRoom, player: StoredPlayer, socket: WebSocket): void {
    room.seq += 1;
    this.hub.send(socket, buildRoomSnapshot(room, player));
  }

  sendAuthenticated(room: StoredRoom, player: StoredPlayer, socket: WebSocket): void {
    room.seq += 1;
    this.hub.send(socket, {
      type: 'room.authenticated',
      roomId: room.roomId,
      seq: room.seq,
      playerId: player.playerId,
    });
  }

  sendAuthenticationRejected(
    roomId: string,
    seq: number,
    socket: WebSocket,
    requestId: string,
  ): void {
    this.hub.send(socket, {
      type: 'command.rejected',
      roomId,
      seq,
      requestId,
      code: 'INVALID_CREDENTIAL',
      message: 'Player credential is invalid for this room.',
    });
  }

  stop(): void {
    for (const roomId of this.timers.keys()) {
      this.clearRoomTimers(roomId);
    }
    this.timers.clear();
  }

  private dispatch(
    room: StoredRoom,
    context: CommandContext,
    command: Exclude<ClientCommand, { type: 'room.authenticate' }>,
  ): void {
    if (room.phase === 'finished') {
      this.reject(room, context, command.requestId, 'ROOM_FINISHED', 'This game has finished.');
      return;
    }

    switch (command.type) {
      case 'room.submit_fleet':
        this.submitFleet(room, context, command.requestId, command.payload.ships);
        return;
      case 'game.fire':
        this.fire(room, context, command.requestId, command.payload);
        return;
      case 'room.pause':
        this.pause(room, context, command.requestId);
        return;
      case 'room.resume':
        this.resume(room, context, command.requestId);
        return;
      case 'room.leave':
        this.leave(room, context, command.requestId);
    }
  }

  private submitFleet(
    room: StoredRoom,
    context: CommandContext,
    requestId: string,
    ships: FleetShipPlacement[],
  ): void {
    if (room.phase !== 'placement') {
      this.reject(room, context, requestId, 'NOT_IN_PLACEMENT', 'The room is not in placement.');
      return;
    }
    if (context.player.fleetSubmitted) {
      this.reject(room, context, requestId, 'FLEET_ALREADY_SUBMITTED', 'Fleet was already submitted.');
      return;
    }

    const validation = validateFleet(ships);
    if (!validation.valid) {
      this.reject(
        room,
        context,
        requestId,
        'INVALID_PLACEMENT',
        'Fleet placement is invalid.',
        validation.fields,
      );
      return;
    }

    context.player.ownShips = validation.ships;
    context.player.fleetSubmitted = true;
    context.emitPlayer(context.player.playerId, (roomId, seq) => ({
      type: 'room.fleet_accepted',
      roomId,
      seq,
      requestId,
    }));
    this.emitFleetStatus(room, context);
    if (room.players.every((player) => player.fleetSubmitted)) {
      this.startBattle(room, context.emitRoom);
    }
    context.emitPlayer(context.player.playerId, (roomId, seq) => ({
      ...buildRoomSnapshot(room, context.player),
      roomId,
      seq,
    }));
  }

  private fire(
    room: StoredRoom,
    context: CommandContext,
    requestId: string,
    coordinate: Coordinate,
  ): void {
    if (room.phase !== 'battle') {
      this.reject(room, context, requestId, 'NOT_IN_BATTLE', 'The room is not in battle.');
      return;
    }
    if (room.paused) {
      this.reject(room, context, requestId, 'GAME_PAUSED', 'The game is paused.');
      return;
    }
    if (room.activePlayerId !== context.player.playerId) {
      this.reject(room, context, requestId, 'NOT_YOUR_TURN', 'It is not your turn.');
      return;
    }

    const opponent = getOtherPlayer(room, context.player.playerId);
    if (!opponent) {
      throw new Error('Battle room does not contain two players.');
    }
    if (!hasUnshotCell(context.player.shotsAtOpponent)) {
      this.reject(room, context, requestId, 'NO_LEGAL_SHOTS', 'There are no unshot cells remaining.');
      return;
    }
    if (
      context.player.shotsAtOpponent.some(
        (shot) => shot.x === coordinate.x && shot.y === coordinate.y,
      )
    ) {
      this.reject(room, context, requestId, 'CELL_ALREADY_FIRED', 'That cell has already been targeted.');
      return;
    }

    this.resolveShot(room, context.player, opponent, coordinate, context.emitRoom);
  }

  private pause(
    room: StoredRoom,
    context: CommandContext,
    requestId: string,
  ): void {
    if (room.phase !== 'battle') {
      this.reject(room, context, requestId, 'NOT_IN_BATTLE', 'The room is not in battle.');
      return;
    }
    if (room.paused) {
      this.reject(room, context, requestId, 'GAME_PAUSED', 'The game is already paused.');
      return;
    }

    this.freezeTurnTimer(room);
    room.paused = true;
    context.emitRoom((roomId, seq) => ({
      type: 'room.paused',
      roomId,
      seq,
      activePlayerId: room.activePlayerId ?? '',
    }));
  }

  private resume(
    room: StoredRoom,
    context: CommandContext,
    requestId: string,
  ): void {
    if (room.phase !== 'battle') {
      this.reject(room, context, requestId, 'NOT_IN_BATTLE', 'The room is not in battle.');
      return;
    }
    if (!room.paused) {
      this.reject(room, context, requestId, 'GAME_PAUSED', 'The game is not paused.');
      return;
    }

    room.paused = false;
    this.restoreTurnTimer(room);
    context.emitRoom((roomId, seq) => ({
      type: 'room.resumed',
      roomId,
      seq,
      activePlayerId: room.activePlayerId ?? '',
      turnDeadlineAt: room.turnDeadlineAt,
    }));
  }

  private leave(room: StoredRoom, context: CommandContext, requestId: string): void {
    const opponent = getOtherPlayer(room, context.player.playerId);
    if (!opponent) {
      this.reject(
        room,
        context,
        requestId,
        'ROOM_NOT_JOINABLE',
        'There is no opponent to forfeit to.',
      );
      return;
    }
    this.finishRoom(room, opponent.playerId, 'player_forfeit', context.emitRoom);
  }

  private resolveShot(
    room: StoredRoom,
    shooter: StoredPlayer,
    target: StoredPlayer,
    coordinate: Coordinate,
    emitRoom: RoomEmitter,
  ): void {
    const hitShip = target.ownShips.find((ship) =>
      shipCoordinates(ship).some(
        (cell) => cell.x === coordinate.x && cell.y === coordinate.y,
      ),
    );
    const result = hitShip ? 'hit' : 'miss';
    shooter.shotsAtOpponent.push({ ...coordinate, result });

    const sunkShipId =
      hitShip && isShipHit(hitShip, shooter.shotsAtOpponent)
        ? hitShip.shipId
        : null;
    const winner =
      target.ownShips.length === SHIP_IDS.length &&
      target.ownShips.every((ship) => isShipHit(ship, shooter.shotsAtOpponent))
        ? shooter.playerId
        : undefined;
    if (winner) {
      this.setFinished(room, winner, 'fleet_destroyed');
    } else {
      room.activePlayerId = target.playerId;
      this.startTurnTimer(room);
    }

    emitRoom((roomId, seq) => ({
      type: 'game.shot_resolved',
      roomId,
      seq,
      shooterPlayerId: shooter.playerId,
      x: coordinate.x,
      y: coordinate.y,
      result,
      sunkShipId,
    }));

    if (winner) {
      emitRoom((roomId, seq) => ({
        type: 'room.game_finished',
        roomId,
        seq,
        winnerPlayerId: winner,
        reason: 'fleet_destroyed',
      }));
      return;
    }

    emitRoom((roomId, seq) => ({
      type: 'game.turn_changed',
      roomId,
      seq,
      activePlayerId: target.playerId,
      turnDeadlineAt: room.turnDeadlineAt,
    }));
  }

  private startBattle(
    room: StoredRoom,
    emitRoom: RoomEmitter,
  ): void {
    this.clearPlacementTimer(room.roomId);
    room.phase = 'battle';
    room.placementDeadlineAt = null;
    room.placementRemainingMs = null;
    room.activePlayerId =
      room.players[Math.floor(Math.random() * room.players.length)].playerId;
    room.turnRemainingMs = null;
    this.startTurnTimer(room);
    emitRoom((roomId, seq) => ({
      type: 'room.phase_changed',
      roomId,
      seq,
      phase: 'battle',
      deadlineAt: room.turnDeadlineAt,
    }));
    emitRoom((roomId, seq) => ({
      type: 'game.turn_changed',
      roomId,
      seq,
      activePlayerId: room.activePlayerId ?? '',
      turnDeadlineAt: room.turnDeadlineAt,
    }));
  }

  private emitRoomDirect(
    room: StoredRoom,
    createMessage: (roomId: string, seq: number) => ServerMessage,
  ): ServerMessage {
    return this.hub.emitRoom(room, createMessage);
  }

  private emitFleetStatus(room: StoredRoom, context: CommandContext): void {
    context.emitRoom((roomId, seq) => ({
      type: 'room.fleet_status',
      roomId,
      seq,
      submittedPlayerIds: room.players
        .filter((player) => player.fleetSubmitted)
        .map((player) => player.playerId),
    }));
  }

  private reject(
    room: StoredRoom,
    context: CommandContext,
    requestId: string,
    code: CommandErrorCode,
    message: string,
    fields?: Record<string, string[]>,
  ): void {
    context.emitPlayer(context.player.playerId, (roomId, seq) => ({
      type: 'command.rejected',
      roomId,
      seq,
      requestId,
      code,
      message,
      ...(fields ? { fields } : {}),
    }));
  }

  private finishRoom(
    room: StoredRoom,
    winnerPlayerId: string,
    reason: 'fleet_destroyed' | 'disconnect_forfeit' | 'player_forfeit',
    emitRoom: RoomEmitter,
  ): void {
    this.setFinished(room, winnerPlayerId, reason);
    emitRoom((roomId, seq) => ({
      type: 'room.game_finished',
      roomId,
      seq,
      winnerPlayerId,
      reason,
    }));
  }

  private setFinished(
    room: StoredRoom,
    winnerPlayerId: string,
    reason: 'fleet_destroyed' | 'disconnect_forfeit' | 'player_forfeit',
  ): void {
    room.phase = 'finished';
    room.paused = false;
    room.activePlayerId = null;
    room.winnerPlayerId = winnerPlayerId;
    room.finishReason = reason;
    room.placementDeadlineAt = null;
    room.placementRemainingMs = null;
    room.turnDeadlineAt = null;
    room.turnRemainingMs = null;
    for (const player of room.players) {
      player.reconnectDeadlineAt = null;
    }
    this.clearRoomTimers(room.roomId);
  }

  private startTurnTimer(room: StoredRoom, remainingMs?: number): void {
    this.clearTurnTimer(room.roomId);
    const seconds = room.settings.turnTimerSeconds;
    if (seconds === null || room.phase !== 'battle' || room.paused) {
      room.turnDeadlineAt = null;
      room.turnRemainingMs = null;
      return;
    }
    const duration = remainingMs ?? seconds * 1000;
    room.turnDeadlineAt = new Date(Date.now() + duration).toISOString();
    room.turnRemainingMs = null;
    this.scheduleTurnTimer(room);
  }

  private schedulePlacementTimer(room: StoredRoom): void {
    this.clearPlacementTimer(room.roomId);
    if (room.phase !== 'placement' || room.placementDeadlineAt === null) {
      return;
    }
    const expectedDeadline = room.placementDeadlineAt;
    const timer = setTimeout(() => {
      if (room.placementDeadlineAt !== expectedDeadline || room.phase !== 'placement') {
        return;
      }
      if (Date.parse(expectedDeadline) > Date.now()) {
        this.schedulePlacementTimer(room);
        return;
      }
      this.completeTimedPlacement(room);
    }, Math.max(0, Date.parse(expectedDeadline) - Date.now()));
    timer.unref();
    this.getTimers(room.roomId).placement = timer;
  }

  private scheduleTurnTimer(room: StoredRoom): void {
    this.clearTurnTimer(room.roomId);
    if (room.phase !== 'battle' || room.paused || room.turnDeadlineAt === null) {
      return;
    }
    const expectedDeadline = room.turnDeadlineAt;
    const timer = setTimeout(() => {
      if (room.turnDeadlineAt !== expectedDeadline || room.phase !== 'battle' || room.paused) {
        return;
      }
      if (Date.parse(expectedDeadline) > Date.now()) {
        this.scheduleTurnTimer(room);
        return;
      }
      this.completeTimedTurn(room);
    }, Math.max(0, Date.parse(expectedDeadline) - Date.now()));
    timer.unref();
    this.getTimers(room.roomId).turn = timer;
  }

  private scheduleReconnectTimer(room: StoredRoom, player: StoredPlayer): void {
    this.clearReconnectTimer(room.roomId, player.playerId);
    const deadline = player.reconnectDeadlineAt;
    if (deadline === null) {
      return;
    }
    const timer = setTimeout(() => {
      if (
        player.connected ||
        player.reconnectDeadlineAt !== deadline ||
        room.phase === 'finished'
      ) {
        return;
      }
      if (Date.parse(deadline) > Date.now()) {
        this.scheduleReconnectTimer(room, player);
        return;
      }
      const winner = getOtherPlayer(room, player.playerId);
      player.reconnectDeadlineAt = null;
      if (winner) {
        this.finishRoom(room, winner.playerId, 'disconnect_forfeit', (createMessage) =>
          this.emitRoomDirect(room, createMessage),
        );
      }
    }, Math.max(0, Date.parse(deadline) - Date.now()));
    timer.unref();
    this.getTimers(room.roomId).reconnect.set(player.playerId, timer);
  }

  private completeTimedPlacement(room: StoredRoom): void {
    if (room.phase !== 'placement') {
      return;
    }
    for (const player of room.players) {
      if (!player.fleetSubmitted) {
        player.ownShips = generateLegalFleet(player.ownShips);
        player.fleetSubmitted = true;
      }
    }
    this.emitRoomDirect(room, (roomId, seq) => ({
      type: 'room.fleet_status',
      roomId,
      seq,
      submittedPlayerIds: room.players.map((player) => player.playerId),
    }));
    if (room.players.every((player) => player.fleetSubmitted)) {
      this.startBattle(room, (createMessage) => this.emitRoomDirect(room, createMessage));
    }
  }

  private completeTimedTurn(room: StoredRoom): void {
    const activePlayer = room.players.find(
      (player) => player.playerId === room.activePlayerId,
    );
    const opponent = activePlayer && getOtherPlayer(room, activePlayer.playerId);
    if (!activePlayer || !opponent) {
      throw new Error('Timed turn has no valid active player or opponent.');
    }

    const available: Coordinate[] = [];
    for (let y = 0; y < 10; y += 1) {
      for (let x = 0; x < 10; x += 1) {
        if (
          !activePlayer.shotsAtOpponent.some(
            (shot) => shot.x === x && shot.y === y,
          )
        ) {
          available.push({ x, y });
        }
      }
    }
    if (available.length === 0) {
      room.turnDeadlineAt = null;
      room.turnRemainingMs = null;
      room.paused = true;
      this.emitRoomDirect(room, (roomId, seq) => ({
        type: 'room.paused',
        roomId,
        seq,
        activePlayerId: room.activePlayerId ?? '',
      }));
      this.emitRoomDirect(room, (roomId, seq) => ({
        type: 'room.game_error',
        roomId,
        seq,
        code: 'NO_LEGAL_SHOTS',
        message: 'No unshot cells remain for the active player.',
      }));
      return;
    }

    const coordinate = available[Math.floor(Math.random() * available.length)];
    this.resolveShot(room, activePlayer, opponent, coordinate, (createMessage) =>
      this.emitRoomDirect(room, createMessage),
    );
  }

  private freezePlacementTimer(room: StoredRoom): void {
    if (room.placementDeadlineAt === null) {
      return;
    }
    room.placementRemainingMs = Math.max(0, Date.parse(room.placementDeadlineAt) - Date.now());
    room.placementDeadlineAt = null;
    this.clearPlacementTimer(room.roomId);
  }

  private restorePlacementTimer(room: StoredRoom): void {
    if (room.settings.placementTimerSeconds === null) {
      return;
    }
    const remaining = room.placementRemainingMs ?? room.settings.placementTimerSeconds * 1000;
    room.placementDeadlineAt = new Date(Date.now() + remaining).toISOString();
    room.placementRemainingMs = null;
    this.schedulePlacementTimer(room);
  }

  private freezeTurnTimer(room: StoredRoom): void {
    if (room.turnDeadlineAt === null) {
      return;
    }
    room.turnRemainingMs = Math.max(0, Date.parse(room.turnDeadlineAt) - Date.now());
    room.turnDeadlineAt = null;
    this.clearTurnTimer(room.roomId);
  }

  private restoreTurnTimer(room: StoredRoom): void {
    if (room.settings.turnTimerSeconds === null) {
      return;
    }
    const remaining = room.turnRemainingMs ?? room.settings.turnTimerSeconds * 1000;
    this.startTurnTimer(room, remaining);
  }

  private clearPlacementTimer(roomId: string): void {
    const timers = this.timers.get(roomId);
    if (timers?.placement) {
      clearTimeout(timers.placement);
      timers.placement = undefined;
    }
  }

  private clearTurnTimer(roomId: string): void {
    const timers = this.timers.get(roomId);
    if (timers?.turn) {
      clearTimeout(timers.turn);
      timers.turn = undefined;
    }
  }

  private clearReconnectTimer(roomId: string, playerId: string): void {
    const timers = this.timers.get(roomId);
    const timer = timers?.reconnect.get(playerId);
    if (timer) {
      clearTimeout(timer);
      timers?.reconnect.delete(playerId);
    }
  }

  private clearRoomTimers(roomId: string): void {
    const timers = this.timers.get(roomId);
    if (!timers) {
      return;
    }
    if (timers.placement) clearTimeout(timers.placement);
    if (timers.turn) clearTimeout(timers.turn);
    for (const timer of timers.reconnect.values()) clearTimeout(timer);
    timers.reconnect.clear();
    this.timers.delete(roomId);
  }

  private getTimers(roomId: string): RoomTimers {
    let timers = this.timers.get(roomId);
    if (!timers) {
      timers = { reconnect: new Map() };
      this.timers.set(roomId, timers);
    }
    return timers;
  }

  private getPlayerRequestResults(
    roomId: string,
    playerId: string,
  ): Map<string, ServerMessage[]> {
    const key = `${roomId}:${playerId}`;
    let results = this.requestResults.get(key);
    if (!results) {
      results = new Map();
      this.requestResults.set(key, results);
    }
    return results;
  }

  private sendSnapshotToOtherPlayer(room: StoredRoom, excludedPlayerId: string): void {
    const player = getOtherPlayer(room, excludedPlayerId);
    const socket = player && this.hub.get(room.roomId, player.playerId);
    if (!player || !socket) {
      return;
    }
    this.sendSnapshot(room, player, socket);
  }
}
