import type { RequestHandler, Response } from 'express';
import type {
  ApiError,
  Coordinate,
  OwnShip,
  RoomSnapshot,
} from '@sea-battle/api-contract';
import type { StoredPlayer, StoredRoom } from '../types/internal';
import { hashSecret } from './secrets';

function sendError(
  res: Response,
  status: number,
  code: ApiError['error']['code'],
  message: string,
) {
  const response: ApiError = { error: { code, message } };
  return res.status(status).json(response);
}

function readBearerCredential(header: string | undefined): string | undefined {
  const match = header?.match(/^Bearer\s+(\S+)$/i);
  return match?.[1];
}

function shipContainsCoordinate(
  ship: StoredPlayer['ownShips'][number],
  coordinate: Coordinate,
): boolean {
  if (ship.orientation === 'horizontal') {
    return (
      coordinate.y === ship.y &&
      coordinate.x >= ship.x &&
      coordinate.x < ship.x + ship.length
    );
  }

  return (
    coordinate.x === ship.x &&
    coordinate.y >= ship.y &&
    coordinate.y < ship.y + ship.length
  );
}

function getOwnShips(
  player: StoredPlayer,
  opponent: StoredPlayer | undefined,
): OwnShip[] {
  const opponentHits =
    opponent?.shotsAtOpponent.filter((shot) => shot.result === 'hit') ?? [];

  return player.ownShips.map((ship) => ({
    ...ship,
    hits: opponentHits
      .filter((shot) => shipContainsCoordinate(ship, shot))
      .map(({ x, y }) => ({ x, y })),
  }));
}

function remainingTimeMs(
  deadlineAt: string | null,
  frozenRemainingMs: number | null,
  now: number,
): number | null {
  if (deadlineAt === null) {
    return frozenRemainingMs;
  }

  const deadline = Date.parse(deadlineAt);
  if (!Number.isFinite(deadline)) {
    throw new Error('Room contains an invalid timer deadline.');
  }
  return Math.max(0, deadline - now);
}

export function getRoomHandler(
  rooms: Map<StoredRoom['roomId'], StoredRoom>,
): RequestHandler {
  return (req, res) => {
    const roomId = req.params.roomId;
    if (typeof roomId !== 'string') {
      return sendError(res, 400, 'INVALID_REQUEST', 'Room ID must be a single path value.');
    }

    const room = rooms.get(roomId);
    if (!room) {
      return sendError(res, 404, 'ROOM_NOT_FOUND', 'Room not found.');
    }

    const credential = readBearerCredential(req.get('authorization'));
    if (!credential) {
      return sendError(
        res,
        401,
        'INVALID_CREDENTIAL',
        'A valid Bearer player credential is required.',
      );
    }

    const credentialHash = hashSecret(credential);
    const player = room.players.find(
      (roomPlayer) => roomPlayer.credentialHash === credentialHash,
    );
    if (!player) {
      const credentialBelongsToAnotherRoom = Array.from(rooms.values()).some(
        (otherRoom) =>
          otherRoom.roomId !== room.roomId &&
          otherRoom.players.some(
            (roomPlayer) => roomPlayer.credentialHash === credentialHash,
          ),
      );
      return credentialBelongsToAnotherRoom
        ? sendError(
            res,
            403,
            'NOT_A_ROOM_PLAYER',
            'This credential does not belong to the requested room.',
          )
        : sendError(
            res,
            401,
            'INVALID_CREDENTIAL',
            'Player credential is invalid.',
          );
    }

    const now = Date.now();
    const placementTimerApplicable =
      room.phase === 'placement' && room.settings.placementTimerSeconds !== null;
    const turnTimerApplicable =
      room.phase === 'battle' && room.settings.turnTimerSeconds !== null;
    const placementDeadlineAt = placementTimerApplicable
      ? room.placementDeadlineAt
      : null;
    const turnDeadlineAt = turnTimerApplicable ? room.turnDeadlineAt : null;
    const opponent = room.players.find(
      (roomPlayer) => roomPlayer.playerId !== player.playerId,
    );

    const response: RoomSnapshot = {
      type: 'room.snapshot',
      roomId: room.roomId,
      seq: room.seq,
      phase: room.phase,
      paused: room.paused,
      players: room.players.map(
        ({ playerId, displayName, connected, fleetSubmitted }) => ({
          playerId,
          displayName,
          connected,
          fleetSubmitted,
        }),
      ),
      settings: room.settings,
      placementDeadlineAt,
      placementTimeRemainingMs: placementTimerApplicable
        ? remainingTimeMs(
            placementDeadlineAt,
            room.placementRemainingMs,
            now,
          )
        : null,
      you: {
        playerId: player.playerId,
        ownShips: getOwnShips(player, opponent),
        shotsAtOpponent: player.shotsAtOpponent,
      },
      activePlayerId: room.activePlayerId,
      turnDeadlineAt,
      turnTimeRemainingMs: turnTimerApplicable
        ? remainingTimeMs(turnDeadlineAt, room.turnRemainingMs, now)
        : null,
      reconnectDeadlineAt: player.reconnectDeadlineAt,
    };
    return res.status(200).json(response);
  };
}
