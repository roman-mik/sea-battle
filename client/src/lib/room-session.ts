const STORAGE_KEY = 'sea-battle.room-session.v1'

export interface RoomSession {
  roomId: string
  playerId: string
  playerCredential: string
  inviteUrl?: string
}

export interface StoredRoomSession {
  session: RoomSession | null
  error?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function readRoomSession(): StoredRoomSession {
  let saved: string | null
  try {
    saved = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return {
      session: null,
      error: 'Browser storage is unavailable; room reload recovery is disabled.',
    }
  }

  if (!saved) {
    return { session: null }
  }

  try {
    const value: unknown = JSON.parse(saved)
    if (
      isRecord(value) &&
      typeof value.roomId === 'string' &&
      typeof value.playerId === 'string' &&
      typeof value.playerCredential === 'string'
    ) {
      return {
        session: {
          roomId: value.roomId,
          playerId: value.playerId,
          playerCredential: value.playerCredential,
          ...(typeof value.inviteUrl === 'string'
            ? { inviteUrl: value.inviteUrl }
            : {}),
        },
      }
    }
  } catch {
    return {
      session: null,
      error: 'Saved room data could not be read. Create or join a room again.',
    }
  }

  return {
    session: null,
    error: 'Saved room data is incomplete. Create or join a room again.',
  }
}

export function saveRoomSession(session: RoomSession): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
}

export function clearRoomSession(): void {
  window.localStorage.removeItem(STORAGE_KEY)
}
