import type {
  ClientCommand,
  Coordinate,
  FleetShipPlacement,
  ShipId,
} from '@sea-battle/api-contract';
import { isRecord } from '../rooms/validation';

const SHIP_IDS = new Set<ShipId>([
  'carrier',
  'battleship',
  'cruiser',
  'submarine',
  'destroyer',
]);

function isShipId(value: unknown): value is ShipId {
  return (
    value === 'carrier' ||
    value === 'battleship' ||
    value === 'cruiser' ||
    value === 'submarine' ||
    value === 'destroyer'
  );
}

function isCoordinate(value: unknown): value is Coordinate {
  return (
    isRecord(value) &&
    typeof value.x === 'number' &&
    Number.isInteger(value.x) &&
    typeof value.y === 'number' &&
    Number.isInteger(value.y) &&
    Number(value.x) >= 0 &&
    Number(value.x) <= 9 &&
    Number(value.y) >= 0 &&
    Number(value.y) <= 9
  );
}

function isFleetShipPlacement(value: unknown): value is FleetShipPlacement {
  return (
    isRecord(value) &&
    isShipId(value.shipId) &&
    typeof value.length === 'number' &&
    Number.isInteger(value.length) &&
    typeof value.x === 'number' &&
    Number.isInteger(value.x) &&
    typeof value.y === 'number' &&
    Number.isInteger(value.y) &&
    (value.orientation === 'horizontal' || value.orientation === 'vertical')
  );
}

function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

export function parseClientCommand(value: unknown): ClientCommand | undefined {
  if (
    !isRecord(value) ||
    typeof value.type !== 'string' ||
    typeof value.roomId !== 'string' ||
    value.roomId.length === 0
  ) {
    return undefined;
  }

  const payload = value.payload;
  switch (value.type) {
    case 'room.authenticate':
      if (
        isRecord(payload) &&
        typeof payload.playerCredential === 'string' &&
        payload.playerCredential.length > 0 &&
        (value.requestId === undefined || isRequestId(value.requestId))
      ) {
        return {
          type: 'room.authenticate',
          roomId: value.roomId,
          ...(typeof value.requestId === 'string'
            ? { requestId: value.requestId }
            : {}),
          payload: { playerCredential: payload.playerCredential },
        };
      }
      return undefined;
    case 'room.submit_fleet':
      if (
        isRequestId(value.requestId) &&
        isRecord(payload) &&
        Array.isArray(payload.ships) &&
        payload.ships.every(isFleetShipPlacement)
      ) {
        return {
          type: 'room.submit_fleet',
          roomId: value.roomId,
          requestId: value.requestId,
          payload: { ships: payload.ships },
        };
      }
      return undefined;
    case 'game.fire':
      if (isRequestId(value.requestId) && isCoordinate(payload)) {
        return {
          type: 'game.fire',
          roomId: value.roomId,
          requestId: value.requestId,
          payload,
        };
      }
      return undefined;
    case 'room.pause':
      if (
        isRequestId(value.requestId) &&
        (payload === undefined || (isRecord(payload) && Object.keys(payload).length === 0))
      ) {
        return { type: 'room.pause', roomId: value.roomId, requestId: value.requestId };
      }
      return undefined;
    case 'room.resume':
      if (
        isRequestId(value.requestId) &&
        (payload === undefined || (isRecord(payload) && Object.keys(payload).length === 0))
      ) {
        return { type: 'room.resume', roomId: value.roomId, requestId: value.requestId };
      }
      return undefined;
    case 'room.leave':
      if (
        isRequestId(value.requestId) &&
        (payload === undefined || (isRecord(payload) && Object.keys(payload).length === 0))
      ) {
        return { type: 'room.leave', roomId: value.roomId, requestId: value.requestId };
      }
      return undefined;
    default:
      return undefined;
  }
}

export function getCommandRequestId(value: unknown): string | undefined {
  return isRecord(value) && isRequestId(value.requestId)
    ? value.requestId
    : undefined;
}

export function getMessageRoomId(value: unknown): string | undefined {
  return isRecord(value) && typeof value.roomId === 'string'
    ? value.roomId
    : undefined;
}

export function isAuthenticationCommand(
  command: ClientCommand,
): command is Extract<ClientCommand, { type: 'room.authenticate' }> {
  return command.type === 'room.authenticate';
}

export type ParsedFleet = {
  valid: true;
  ships: FleetShipPlacement[];
} | {
  valid: false;
  fields: Record<string, string[]>;
};

const EXPECTED_SHIPS: Record<ShipId, number> = {
  carrier: 5,
  battleship: 4,
  cruiser: 3,
  submarine: 3,
  destroyer: 2,
};

export function validateFleet(ships: FleetShipPlacement[]): ParsedFleet {
  const fields: Record<string, string[]> = {};
  const addError = (field: string, message: string) => {
    fields[field] = [...(fields[field] ?? []), message];
  };
  const shipsById = new Map<ShipId, FleetShipPlacement>();

  for (const [index, ship] of ships.entries()) {
    const field = `ships.${index}`;
    if (shipsById.has(ship.shipId)) {
      addError(`${field}.shipId`, 'Each ship may appear only once.');
    } else {
      shipsById.set(ship.shipId, ship);
    }

    if (ship.length !== EXPECTED_SHIPS[ship.shipId]) {
      addError(`${field}.length`, 'Ship length does not match its ship ID.');
    }
    if (
      ship.x < 0 ||
      ship.y < 0 ||
      ship.x > 9 ||
      ship.y > 9 ||
      (ship.orientation === 'horizontal' && ship.x + ship.length > 10) ||
      (ship.orientation === 'vertical' && ship.y + ship.length > 10)
    ) {
      addError(field, 'Ship must fit entirely inside the board.');
    }
  }

  for (const shipId of SHIP_IDS) {
    if (!shipsById.has(shipId)) {
      addError('ships', `Missing required ship: ${shipId}.`);
    }
  }
  if (ships.length !== SHIP_IDS.size) {
    addError('ships', `Fleet must contain exactly ${SHIP_IDS.size} ships.`);
  }

  const occupied = new Set<string>();
  for (const ship of ships) {
    if (!Number.isInteger(ship.length) || ship.length < 1 || ship.length > 5) {
      continue;
    }
    for (let offset = 0; offset < ship.length; offset += 1) {
      const x = ship.x + (ship.orientation === 'horizontal' ? offset : 0);
      const y = ship.y + (ship.orientation === 'vertical' ? offset : 0);
      const coordinate = `${x},${y}`;
      if (occupied.has(coordinate)) {
        addError(`ships.${ship.shipId}`, 'Ships may not overlap.');
      }
      occupied.add(coordinate);
    }
  }

  return Object.keys(fields).length > 0
    ? { valid: false, fields }
    : { valid: true, ships };
}

