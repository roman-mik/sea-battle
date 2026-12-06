import type {
  Coordinate,
  OwnShip,
  RoomSnapshot,
} from '@sea-battle/api-contract';
import type { StoredPlayer, StoredRoom } from '../types/internal';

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

export function buildRoomSnapshot(
  room: StoredRoom,
  player: StoredPlayer,
  now = Date.now(),
): RoomSnapshot {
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

  return {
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
      ? remainingTimeMs(placementDeadlineAt, room.placementRemainingMs, now)
      : null,
    you: {
      playerId: player.playerId,
      ownShips: getOwnShips(player, opponent),
      shotsAtOpponent: player.shotsAtOpponent,
      shotsAtOwnFleet: opponent?.shotsAtOpponent ?? [],
    },
    activePlayerId: room.activePlayerId,
    turnDeadlineAt,
    turnTimeRemainingMs: turnTimerApplicable
      ? remainingTimeMs(turnDeadlineAt, room.turnRemainingMs, now)
      : null,
    reconnectDeadlineAt: player.reconnectDeadlineAt,
    ...(room.winnerPlayerId ? { winnerPlayerId: room.winnerPlayerId } : {}),
    ...(room.finishReason ? { finishReason: room.finishReason } : {}),
  };
}
