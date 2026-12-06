import type {
  RoomSnapshot,
  ServerMessage,
  ShotResolvedServerMessage,
} from '@sea-battle/api-contract'
import type { RoomConnectionStatus } from '../../types/api'

export interface RoomClientState {
  snapshot?: RoomSnapshot
  lastSeq: number
  connection: RoomConnectionStatus
  connectionError?: string
  actionError?: string
  notice?: string
  lastShot?: ShotResolvedServerMessage
  disconnectedOpponent?: {
    playerId: string
    reconnectDeadlineAt: string
  }
  gameError?: string
}

export type RoomAction =
  | { type: 'connection'; status: RoomConnectionStatus; error?: string }
  | { type: 'received'; message: ServerMessage }
  | { type: 'command-sent' }

export const initialRoomState: RoomClientState = {
  lastSeq: 0,
  connection: 'connecting',
}

function replacePlayerConnection(
  snapshot: RoomSnapshot,
  playerId: string,
  connected: boolean,
): RoomSnapshot {
  return {
    ...snapshot,
    players: snapshot.players.map((player) =>
      player.playerId === playerId ? { ...player, connected } : player,
    ),
  }
}

function updateOwnFleetHits(
  snapshot: RoomSnapshot,
  x: number,
  y: number,
): RoomSnapshot['you']['ownShips'] {
  return snapshot.you.ownShips.map((ship) => {
    const containsHit =
      ship.orientation === 'horizontal'
        ? y === ship.y && x >= ship.x && x < ship.x + ship.length
        : x === ship.x && y >= ship.y && y < ship.y + ship.length
    if (
      !containsHit ||
      ship.hits.some((hit) => hit.x === x && hit.y === y)
    ) {
      return ship
    }
    return { ...ship, hits: [...ship.hits, { x, y }] }
  })
}

function reduceMessage(
  state: RoomClientState,
  message: ServerMessage,
): RoomClientState {
  if (message.seq <= state.lastSeq) return state
  const next = { ...state, lastSeq: message.seq }

  switch (message.type) {
    case 'room.authenticated':
      return { ...next, connection: 'connected', connectionError: undefined }
    case 'room.snapshot':
      return {
        ...next,
        snapshot: message,
        connection: 'connected',
        connectionError: undefined,
        actionError: undefined,
        disconnectedOpponent: undefined,
      }
    case 'room.player_joined':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          players: [
            ...next.snapshot.players.filter(
              (player) => player.playerId !== message.player.playerId,
            ),
            { ...message.player, fleetSubmitted: false },
          ],
        },
        notice: `${message.player.displayName} joined the room.`,
      }
    case 'room.phase_changed':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          phase: message.phase,
          placementDeadlineAt:
            message.phase === 'placement' ? message.deadlineAt : null,
          turnDeadlineAt:
            message.phase === 'battle' ? message.deadlineAt : null,
        },
      }
    case 'room.fleet_status':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          players: next.snapshot.players.map((player) => ({
            ...player,
            fleetSubmitted: message.submittedPlayerIds.includes(
              player.playerId,
            ),
          })),
        },
      }
    case 'room.fleet_accepted':
      return {
        ...next,
        notice: 'Fleet accepted. Waiting for the other player.',
        actionError: undefined,
      }
    case 'game.turn_changed':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          activePlayerId: message.activePlayerId,
          turnDeadlineAt: message.turnDeadlineAt,
          turnTimeRemainingMs: null,
        },
        notice: undefined,
      }
    case 'game.shot_resolved': {
      if (!next.snapshot) return { ...next, lastShot: message }
      const isMyShot =
        message.shooterPlayerId === next.snapshot.you.playerId
      const coordinate = { x: message.x, y: message.y }
      const ownShips = isMyShot
        ? next.snapshot.you.ownShips
        : message.result === 'hit'
          ? updateOwnFleetHits(next.snapshot, message.x, message.y)
          : next.snapshot.you.ownShips
      const shotsAtOpponent = isMyShot
        ? [
            ...next.snapshot.you.shotsAtOpponent.filter(
              (shot) => shot.x !== message.x || shot.y !== message.y,
            ),
            { ...coordinate, result: message.result },
          ]
        : next.snapshot.you.shotsAtOpponent
      const shotsAtOwnFleet = isMyShot
        ? next.snapshot.you.shotsAtOwnFleet
        : [
            ...next.snapshot.you.shotsAtOwnFleet.filter(
              (shot) => shot.x !== message.x || shot.y !== message.y,
            ),
            { ...coordinate, result: message.result },
          ]
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          you: {
            ...next.snapshot.you,
            ownShips,
            shotsAtOpponent,
            shotsAtOwnFleet,
          },
        },
        lastShot: message,
        notice: undefined,
      }
    }
    case 'room.paused':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: { ...next.snapshot, paused: true, turnDeadlineAt: null },
        notice: 'The game is paused.',
      }
    case 'room.resumed':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          paused: false,
          activePlayerId: message.activePlayerId,
          turnDeadlineAt: message.turnDeadlineAt,
          turnTimeRemainingMs: null,
        },
        notice: 'The game has resumed.',
      }
    case 'room.player_disconnected':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: replacePlayerConnection(
          next.snapshot,
          message.player.playerId,
          false,
        ),
        disconnectedOpponent:
          message.player.playerId === next.snapshot.you.playerId
            ? undefined
            : {
                playerId: message.player.playerId,
                reconnectDeadlineAt: message.reconnectDeadlineAt,
              },
      }
    case 'room.player_reconnected':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: replacePlayerConnection(
          next.snapshot,
          message.playerId,
          true,
        ),
        disconnectedOpponent: undefined,
        notice: 'The other player reconnected.',
      }
    case 'room.game_finished':
      if (!next.snapshot) return next
      return {
        ...next,
        snapshot: {
          ...next.snapshot,
          phase: 'finished',
          paused: false,
          activePlayerId: null,
          winnerPlayerId: message.winnerPlayerId,
          finishReason: message.reason,
        },
        disconnectedOpponent: undefined,
      }
    case 'room.game_error':
      return { ...next, gameError: message.message }
    case 'command.rejected':
      return {
        ...next,
        actionError: message.message,
        notice: undefined,
      }
    default:
      return next
  }
}

export function roomReducer(
  state: RoomClientState,
  action: RoomAction,
): RoomClientState {
  switch (action.type) {
    case 'connection':
      return {
        ...state,
        connection: action.status,
        connectionError: action.error,
      }
    case 'received':
      return reduceMessage(state, action.message)
    case 'command-sent':
      return { ...state, actionError: undefined }
  }
}
