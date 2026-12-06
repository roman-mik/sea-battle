import { randomBytes, randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type {
  ApiError,
  CreateRoomRequest,
  CreateRoomResponse,
} from '@sea-battle/api-contract';
import type { StoredRoom } from '../types/internal';
import { hashSecret } from './secrets';
import { isRecord, validateDisplayName } from './validation';

const MAX_TIMER_SECONDS = 60;

function isTimerSetting(value: unknown): value is number | null {
  return value === null ||
    (typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= MAX_TIMER_SECONDS);
}

function validateCreateRoomRequest(
  body: unknown,
):
  | { valid: true; request: CreateRoomRequest }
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

  if (!isRecord(body.settings)) {
    addFieldError('settings', 'Must be an object containing timer settings.');
  }

  const settings = isRecord(body.settings) ? body.settings : undefined;
  const placementTimerSeconds = settings?.placementTimerSeconds;
  const turnTimerSeconds = settings?.turnTimerSeconds;

  if (!isTimerSetting(placementTimerSeconds)) {
    addFieldError(
      'settings.placementTimerSeconds',
      `Must be null or an integer from 1 to ${MAX_TIMER_SECONDS}.`,
    );
  }
  if (!isTimerSetting(turnTimerSeconds)) {
    addFieldError(
      'settings.turnTimerSeconds',
      `Must be null or an integer from 1 to ${MAX_TIMER_SECONDS}.`,
    );
  }

  if (
    Object.keys(fields).length > 0 ||
    !displayName.valid ||
    !settings ||
    !isTimerSetting(placementTimerSeconds) ||
    !isTimerSetting(turnTimerSeconds)
  ) {
    return { valid: false, fields };
  }

  return {
    valid: true,
    request: {
      displayName: displayName.displayName,
      settings: { placementTimerSeconds, turnTimerSeconds },
    },
  };
}

function buildInviteUrl(
  inviteCode: string,
  roomId: string,
): string | undefined {
  const clientBaseUrl =
    process.env.CLIENT_BASE_URL ??
    (process.env.NODE_ENV === 'production'
      ? undefined
      : 'http://localhost:5173');
  if (!clientBaseUrl) {
    return undefined;
  }

  try {
    const baseUrl = new URL(clientBaseUrl);
    if (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') {
      return undefined;
    }
    const inviteUrl = new URL(
      `/join/${encodeURIComponent(inviteCode)}`,
      baseUrl,
    );
    inviteUrl.searchParams.set('roomId', roomId);
    return inviteUrl.toString();
  } catch {
    return undefined;
  }
}

export function createRoomHandler(
  rooms: Map<StoredRoom['roomId'], StoredRoom>,
): RequestHandler {
  return (req, res) => {
    const validation = validateCreateRoomRequest(req.body);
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

    const roomId = randomUUID();
    const playerId = randomUUID();
    const playerCredential = randomBytes(32).toString('base64url');
    const inviteCode = randomBytes(32).toString('base64url');
    const inviteUrl = buildInviteUrl(inviteCode, roomId);

    if (!inviteUrl) {
      const response: ApiError = {
        error: {
          code: 'SERVER_CONFIGURATION_ERROR',
          message: 'CLIENT_BASE_URL must be configured as an absolute HTTP(S) URL.',
        },
      };
      return res.status(500).json(response);
    }

    const room: StoredRoom = {
      roomId,
      inviteCodeHash: hashSecret(inviteCode),
      phase: 'waiting_for_opponent',
      players: [
        {
          playerId,
          displayName: validation.request.displayName,
          credentialHash: hashSecret(playerCredential),
          connected: true,
          fleetSubmitted: false,
          ownShips: [],
          shotsAtOpponent: [],
          reconnectDeadlineAt: null,
        },
      ],
      settings: validation.request.settings,
      paused: false,
      activePlayerId: null,
      placementDeadlineAt: null,
      placementRemainingMs: null,
      turnDeadlineAt: null,
      turnRemainingMs: null,
      seq: 0,
    };

    rooms.set(roomId, room);

    const response: CreateRoomResponse = {
      roomId,
      playerId,
      playerCredential,
      inviteUrl,
      room: {
        phase: room.phase,
        players: [
          {
            playerId,
            displayName: validation.request.displayName,
            connected: true,
          },
        ],
        settings: room.settings,
      },
    };
    return res.status(201).json(response);
  };
}
