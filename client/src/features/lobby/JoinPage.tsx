import { useState, type FormEvent } from 'react'
import { joinRoom } from '../../lib/api'
import type { RoomSession } from '../../lib/room-session'
import { Header } from '../../components/Header'

export interface JoinRoute {
  inviteCode: string
  roomId: string
}

interface JoinPageProps {
  route: JoinRoute
  onJoined: (session: RoomSession) => void
  onHome: () => void
}

export function JoinPage({ route, onJoined, onHome }: JoinPageProps) {
  const [inviteCode, setInviteCode] = useState(route.inviteCode)
  const [displayName, setDisplayName] = useState('')
  const [roomId, setRoomId] = useState(route.roomId)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inviteCode.trim()) {
      setError('Enter the invite code from the host.')
      return
    }
    if (!roomId.trim()) {
      setError('This invite is missing its room ID. Ask the host for a complete invite link.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const response = await joinRoom(roomId.trim(), {
        inviteCode: inviteCode.trim(),
        displayName: displayName.trim(),
      })
      onJoined({
        roomId: response.roomId,
        playerId: response.playerId,
        playerCredential: response.playerCredential,
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not join this room.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell">
      <Header onHome={onHome} />
      <section className="panel narrow join-form-panel">
        <p className="eyebrow">YOU’RE INVITED</p>
        <h1>Join the battle</h1>
        <p className="muted">
          Choose a call sign. Your opponent won’t see your fleet until the battle
          begins.
        </p>
        <form onSubmit={handleJoin}>
          {!inviteCode && (
            <label className="field">
              <span>Invite code</span>
              <input
                required
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value)}
                placeholder="Paste the code from your invite"
              />
            </label>
          )}
          <label className="field">
            <span>Call sign</span>
            <input
              autoComplete="nickname"
              maxLength={255}
              required
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Your name"
            />
          </label>
          {!roomId && (
            <label className="field">
              <span>Room ID</span>
              <input
                required
                value={roomId}
                onChange={(event) => setRoomId(event.target.value)}
                placeholder="Ask the host for the room ID"
              />
            </label>
          )}
          {error && <p className="error-message" role="alert">{error}</p>}
          <button className="button primary full-width" disabled={busy}>
            {busy ? 'Joining room…' : 'Join room'}
          </button>
        </form>
        <button className="text-button back-link" onClick={onHome}>
          ← Back home
        </button>
      </section>
    </main>
  )
}
