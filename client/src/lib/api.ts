import type {
  CreateRoomRequest,
  CreateRoomResponse,
  JoinRoomRequest,
  JoinRoomResponse,
  RoomSnapshot,
} from '@sea-battle/api-contract'

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000/apiV1'
).replace(/\/+$/, '')

export const WEBSOCKET_URL =
  import.meta.env.VITE_WS_URL ??
  new URL('/apiV1/ws', API_BASE_URL).href.replace(/^http/, 'ws')

export class HttpApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly fields?: Record<string, string[]>,
  ) {
    super(message)
    this.name = 'HttpApiError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error(
      response.ok
        ? 'The server returned an unreadable response.'
        : `The request failed with status ${response.status}.`,
    )
  }

  if (!response.ok) {
    const error = isRecord(body) && isRecord(body.error) ? body.error : undefined
    throw new HttpApiError(
      typeof error?.message === 'string'
        ? error.message
        : `The request failed with status ${response.status}.`,
      typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED',
      isRecord(error?.fields)
        ? (error.fields as Record<string, string[]>)
        : undefined,
    )
  }

  return body as T
}

export function createRoom(requestBody: CreateRoomRequest) {
  return request<CreateRoomResponse>('/rooms', {
    method: 'POST',
    body: JSON.stringify(requestBody),
  })
}

export function joinRoom(
  roomId: string,
  requestBody: JoinRoomRequest,
) {
  return request<JoinRoomResponse>(
    `/rooms/${encodeURIComponent(roomId)}/join`,
    {
      method: 'POST',
      body: JSON.stringify(requestBody),
    },
  )
}

export function getRoomSnapshot(
  roomId: string,
  playerCredential: string,
) {
  return request<RoomSnapshot>(`/rooms/${encodeURIComponent(roomId)}`, {
    headers: { Authorization: `Bearer ${playerCredential}` },
  })
}
