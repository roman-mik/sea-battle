import { randomBytes, randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import type {
  ApiError,
  JoinRoomRequest,
  JoinRoomResponse,
} from '@sea-battle/api-contract';
import type { StoredPlayer, StoredRoom } from '../types/internal';
import { hashSecret } from './secrets';
import { isRecord, validateDisplayName } from './validation';

function validateJoinRoomRequest(
  body: unknown,
):
  | { valid: true; request: JoinRoomRequest }
  | { valid: false; fields: Record<string, string[]> } {
  const fields: Record<string, string[]> = {};
  const addFieldError = (field: string, message: string) => {
    fields[field] = [...(fields[field] ?? []), message];
  };

  if (!isRecord(body)) {
    return {
      valid: false,
      fields: { body: ['Must be a JSON object.'] },
    };
  }

  const displayName = validateDisplayName(body.displayName);
  if (!displayName.valid) {
    addFieldError('displayName', displayName.message);
  }

  if (typeof body.inviteCode !== 'string' || body.inviteCode.trim().length === 0) {
    addFieldError('inviteCode', 'Must be a non-empty string.');
  }

  if (
    Object.keys(fields).length > 0 ||
    !displayName.valid ||
    typeof body.inviteCode !== 'string'
  ) {
    return { valid: false, fields };
  }

  return {
    valid: true,
    request: {
      inviteCode: body.inviteCode,
      displayName: displayName.displayName,
    },
  };
}

function sendError(
  res: Response,
  status: number,
  code: ApiError['error']['code'],
  message: string,
) {
  const response: ApiError = { error: { code, message } };
  return res.status(status).json(response);
}

export function joinRoomHandler(
  rooms: Map<StoredRoom['roomId'], StoredRoom>,
  onPlayerJoined?: (room: StoredRoom, player: StoredPlayer) => void,
): RequestHandler {
  return (req, res) => {
    const validation = validateJoinRoomRequest(req.body);
    if (!validation.valid) {
      const response: ApiError = {
        error: {
          code: 'INVALID_REQUEST',
          message: 'Request body is invalid.',
          fields: validation.fields,
        },
      };
      return res.status(400).json(response);
    }

    const roomId = req.params.roomId;
    if (typeof roomId !== 'string') {
      return sendError(res, 400, 'INVALID_REQUEST', 'Room ID must be a single path value.');
    }

    const room = rooms.get(roomId);
    if (!room) {
      return sendError(res, 404, 'ROOM_NOT_FOUND', 'Room not found.');
    }

    if (room.inviteCodeHash !== hashSecret(validation.request.inviteCode)) {
      return sendError(res, 403, 'INVALID_INVITE_CODE', 'Invite code is invalid.');
    }

    if (room.players.length >= 2) {
      return sendError(res, 409, 'ROOM_FULL', 'This room already has two players.');
    }

    if (room.phase !== 'waiting_for_opponent') {
      return sendError(
        res,
        409,
        'ROOM_NOT_JOINABLE',
        'This room is no longer accepting players.',
      );
    }

    const playerId = randomUUID();
    const playerCredential = randomBytes(32).toString('base64url');
    const player = {
      playerId,
      displayName: validation.request.displayName,
      credentialHash: hashSecret(playerCredential),
      connected: true,
      fleetSubmitted: false,
      ownShips: [],
      shotsAtOpponent: [],
      reconnectDeadlineAt: null,
    };

    room.players.push(player);
    room.phase = 'placement';
    const placementTimerSeconds = room.settings.placementTimerSeconds;
    room.placementDeadlineAt =
      placementTimerSeconds === null
        ? null
        : new Date(Date.now() + placementTimerSeconds * 1000).toISOString();
    room.placementRemainingMs = null;
    onPlayerJoined?.(room, player);

    const response: JoinRoomResponse = {
      roomId: room.roomId,
      playerId,
      playerCredential,
      room: {
        phase: room.phase,
        players: room.players.map(({ playerId, displayName, connected }) => ({
          playerId,
          displayName,
          connected,
        })),
        settings: room.settings,
      },
    };
    return res.status(200).json(response);
  };
}
