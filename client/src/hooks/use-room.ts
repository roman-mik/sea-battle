import { useCallback, useEffect, useReducer, useRef } from 'react'
import type {
  ClientCommand,
} from '@sea-battle/api-contract'
import type { RoomSession } from '../lib/room-session'
import { isServerMessage } from '../lib/server-message'
import { WEBSOCKET_URL } from '../lib/api'
import {
  initialRoomState,
  roomReducer,
} from '../features/room/room-state'

type GameCommand = Exclude<ClientCommand, { type: 'room.authenticate' }>

export function useRoom(session: RoomSession) {
  const [state, dispatch] = useReducer(roomReducer, initialRoomState)
  const socketRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    let active = true
    let retryTimer: number | undefined
    let retryAttempt = 0
    let authenticationRejected = false

    const connect = () => {
      if (!active) return
      dispatch({
        type: 'connection',
        status: retryAttempt > 0 ? 'reconnecting' : 'connecting',
      })

      const socket = new WebSocket(WEBSOCKET_URL)
      socketRef.current = socket

      socket.addEventListener('open', () => {
        retryAttempt = 0
        socket.send(
          JSON.stringify({
            type: 'room.authenticate',
            requestId: crypto.randomUUID(),
            roomId: session.roomId,
            payload: { playerCredential: session.playerCredential },
          }),
        )
      })

      socket.addEventListener('message', (event: MessageEvent<string>) => {
        let value: unknown
        try {
          value = JSON.parse(event.data)
        } catch {
          dispatch({
            type: 'connection',
            status: 'connected',
            error: 'The server sent an unreadable room update.',
          })
          return
        }

        if (
          !isServerMessage(value) ||
          value.roomId !== session.roomId
        ) {
          dispatch({
            type: 'connection',
            status: 'connected',
            error: 'The server sent an invalid room update.',
          })
          return
        }

        if (
          value.type === 'command.rejected' &&
          value.code === 'INVALID_CREDENTIAL'
        ) {
          authenticationRejected = true
        }
        dispatch({ type: 'received', message: value })
      })

      socket.addEventListener('close', (event) => {
        if (!active) return
        socketRef.current = null
        if (authenticationRejected || event.code === 4001) {
          dispatch({
            type: 'connection',
            status: 'disconnected',
            error: authenticationRejected
              ? 'This saved room credential is no longer valid.'
              : 'This room is already open in another browser tab.',
          })
          return
        }

        const delay = Math.min(1000 * 2 ** retryAttempt, 10_000)
        retryAttempt += 1
        dispatch({
          type: 'connection',
          status: 'reconnecting',
          error: event.reason || 'Connection lost. Trying to reconnect…',
        })
        retryTimer = window.setTimeout(connect, delay)
      })

      socket.addEventListener('error', () => {
        dispatch({
          type: 'connection',
          status: 'reconnecting',
          error: 'Unable to reach the game server.',
        })
      })
    }

    connect()
    return () => {
      active = false
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      socketRef.current?.close(1000, 'Room view closed')
      socketRef.current = null
    }
  }, [session.playerCredential, session.roomId])

  const sendCommand = useCallback((command: GameCommand) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      dispatch({
        type: 'connection',
        status: 'reconnecting',
        error: 'Not connected yet. Your action was not sent.',
      })
      return
    }

    dispatch({ type: 'command-sent' })
    socket.send(JSON.stringify(command))
  }, [])

  return { ...state, sendCommand }
}
