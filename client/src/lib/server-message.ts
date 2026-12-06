import type { ServerMessage } from '@sea-battle/api-contract'

const ROOM_PHASES = new Set([
  'waiting_for_opponent',
  'placement',
  'battle',
  'finished',
])
const SHIP_IDS = new Set([
  'carrier',
  'battleship',
  'cruiser',
  'submarine',
  'destroyer',
])
const SHIP_LENGTHS: Record<string, number> = {
  carrier: 5,
  battleship: 4,
  cruiser: 3,
  submarine: 3,
  destroyer: 2,
}
const FINISH_REASONS = new Set([
  'fleet_destroyed',
  'disconnect_forfeit',
  'player_forfeit',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDeadline(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === 'string' && Number.isFinite(Date.parse(value)))
  )
}

function isCoordinate(value: unknown): boolean {
  return (
    isRecord(value) &&
    Number.isInteger(value.x) &&
    Number.isInteger(value.y) &&
    Number(value.x) >= 0 &&
    Number(value.x) <= 9 &&
    Number(value.y) >= 0 &&
    Number(value.y) <= 9
  )
}

function isShip(value: unknown): boolean {
  if (
    !isRecord(value) ||
    typeof value.shipId !== 'string' ||
    !SHIP_IDS.has(value.shipId) ||
    !Number.isInteger(value.length) ||
    !Number.isInteger(value.x) ||
    !Number.isInteger(value.y) ||
    (value.orientation !== 'horizontal' && value.orientation !== 'vertical')
  ) {
    return false
  }
  if (
    value.length !== SHIP_LENGTHS[value.shipId] ||
    Number(value.x) < 0 ||
    Number(value.x) > 9 ||
    Number(value.y) < 0 ||
    Number(value.y) > 9 ||
    (value.orientation === 'horizontal' &&
      Number(value.x) + Number(value.length) > 10) ||
    (value.orientation === 'vertical' &&
      Number(value.y) + Number(value.length) > 10)
  ) {
    return false
  }
  return (
    !('hits' in value) ||
    (Array.isArray(value.hits) && value.hits.every(isCoordinate))
  )
}

function isPublicShot(value: unknown): boolean {
  return (
    isCoordinate(value) &&
    isRecord(value) &&
    (value.result === 'hit' || value.result === 'miss')
  )
}

function isPlayer(value: unknown, hasFleetStatus = false): boolean {
  return (
    isRecord(value) &&
    typeof value.playerId === 'string' &&
    typeof value.displayName === 'string' &&
    typeof value.connected === 'boolean' &&
    (!hasFleetStatus || typeof value.fleetSubmitted === 'boolean')
  )
}

function isRoomSnapshot(value: Record<string, unknown>): boolean {
  const you = value.you
  const settings = value.settings
  return (
    typeof value.phase === 'string' &&
    ROOM_PHASES.has(value.phase) &&
    typeof value.paused === 'boolean' &&
    Array.isArray(value.players) &&
    value.players.every((player) => isPlayer(player, true)) &&
    isRecord(settings) &&
    (settings.placementTimerSeconds === null ||
      (Number.isInteger(settings.placementTimerSeconds) &&
        Number(settings.placementTimerSeconds) >= 1 &&
        Number(settings.placementTimerSeconds) <= 60)) &&
    (settings.turnTimerSeconds === null ||
      (Number.isInteger(settings.turnTimerSeconds) &&
        Number(settings.turnTimerSeconds) >= 1 &&
        Number(settings.turnTimerSeconds) <= 60)) &&
    isDeadline(value.placementDeadlineAt) &&
    (value.placementTimeRemainingMs === null ||
      (typeof value.placementTimeRemainingMs === 'number' &&
        value.placementTimeRemainingMs >= 0)) &&
    isRecord(you) &&
    typeof you.playerId === 'string' &&
    Array.isArray(you.ownShips) &&
    you.ownShips.every(isShip) &&
    Array.isArray(you.shotsAtOpponent) &&
    you.shotsAtOpponent.every(isPublicShot) &&
    Array.isArray(you.shotsAtOwnFleet) &&
    you.shotsAtOwnFleet.every(isPublicShot) &&
    (value.activePlayerId === null || typeof value.activePlayerId === 'string') &&
    isDeadline(value.turnDeadlineAt) &&
    (value.turnTimeRemainingMs === null ||
      (typeof value.turnTimeRemainingMs === 'number' &&
        value.turnTimeRemainingMs >= 0)) &&
    isDeadline(value.reconnectDeadlineAt) &&
    (value.winnerPlayerId === undefined ||
      typeof value.winnerPlayerId === 'string') &&
    (value.finishReason === undefined ||
      (typeof value.finishReason === 'string' &&
        FINISH_REASONS.has(value.finishReason)))
  )
}

function isFields(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (messages) =>
        Array.isArray(messages) &&
        messages.every((message) => typeof message === 'string'),
    )
  )
}

export function isServerMessage(value: unknown): value is ServerMessage {
  if (
    !isRecord(value) ||
    typeof value.type !== 'string' ||
    typeof value.roomId !== 'string' ||
    typeof value.seq !== 'number' ||
    !Number.isInteger(value.seq)
  ) {
    return false
  }

  switch (value.type) {
    case 'room.authenticated':
    case 'room.player_reconnected':
      return typeof value.playerId === 'string'
    case 'room.snapshot':
      return isRoomSnapshot(value)
    case 'room.player_joined':
      return isPlayer(value.player)
    case 'room.phase_changed':
      return (
        typeof value.phase === 'string' &&
        ROOM_PHASES.has(value.phase) &&
        isDeadline(value.deadlineAt)
      )
    case 'room.fleet_status':
      return (
        Array.isArray(value.submittedPlayerIds) &&
        value.submittedPlayerIds.every((id) => typeof id === 'string')
      )
    case 'room.fleet_accepted':
      return typeof value.requestId === 'string'
    case 'game.turn_changed':
      return (
        typeof value.activePlayerId === 'string' &&
        isDeadline(value.turnDeadlineAt)
      )
    case 'game.shot_resolved':
      return (
        typeof value.shooterPlayerId === 'string' &&
        isCoordinate(value) &&
        (value.result === 'hit' || value.result === 'miss') &&
        (value.sunkShipId === null ||
          (typeof value.sunkShipId === 'string' &&
            SHIP_IDS.has(value.sunkShipId)))
      )
    case 'room.paused':
      return typeof value.activePlayerId === 'string'
    case 'room.resumed':
      return (
        typeof value.activePlayerId === 'string' &&
        isDeadline(value.turnDeadlineAt)
      )
    case 'room.player_disconnected':
      return isPlayer(value.player) && typeof value.reconnectDeadlineAt === 'string'
    case 'room.game_finished':
      return (
        typeof value.winnerPlayerId === 'string' &&
        typeof value.reason === 'string' &&
        FINISH_REASONS.has(value.reason)
      )
    case 'room.game_error':
      return value.code === 'NO_LEGAL_SHOTS' && typeof value.message === 'string'
    case 'command.rejected':
      return (
        typeof value.requestId === 'string' &&
        typeof value.code === 'string' &&
        typeof value.message === 'string' &&
        (value.fields === undefined || isFields(value.fields))
      )
    default:
      return false
  }
}
