import type { RequestHandler, Response } from 'express';
import type {
  ApiError,
  RoomSnapshot,
} from '@sea-battle/api-contract';
import type { StoredRoom } from '../types/internal';
import { hashSecret } from './secrets';
import { buildRoomSnapshot } from './snapshot';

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

    const response = buildRoomSnapshot(room, player);
    return res.status(200).json(response);
  };
}
