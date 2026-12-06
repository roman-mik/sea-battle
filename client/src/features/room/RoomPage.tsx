import { useState } from 'react'
import type {
  Coordinate,
  FleetShipPlacement,
  RoomSnapshot,
} from '@sea-battle/api-contract'
import { Header, PlayerBadge } from '../../components/Header'
import { useRoom } from '../../hooks/use-room'
import type { RoomSession } from '../../lib/room-session'
import { BattlePanel } from '../game/BattlePanel'
import { PlacementPanel } from '../game/PlacementPanel'

interface RoomPageProps {
  session: RoomSession
  onHome: () => void
  onForget: () => void
}

function createRequestId(): string {
  return crypto.randomUUID()
}

export function RoomPage({ session, onHome, onForget }: RoomPageProps) {
  const room = useRoom(session)
  const snapshot = room.snapshot
  const [copied, setCopied] = useState(false)
  const [leavePending, setLeavePending] = useState(false)
  const ownPlayer = snapshot?.players.find(
    (player) => player.playerId === snapshot.you.playerId,
  )
  const opponent = snapshot?.players.find(
    (player) => player.playerId !== snapshot.you.playerId,
  )

  async function copyInvite() {
    if (!session.inviteUrl) return
    try {
      await navigator.clipboard.writeText(session.inviteUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  function leaveRoom() {
    const finished = snapshot?.phase === 'finished'
    if (
      !finished &&
      !window.confirm(
        'Leave this room? If a game is underway, this forfeits the match.',
      )
    ) {
      return
    }
    if (!finished) {
      room.sendCommand({
        type: 'room.leave',
        requestId: createRequestId(),
        roomId: session.roomId,
      })
    }
    setLeavePending(true)
    window.setTimeout(() => {
      onForget()
      onHome()
    }, 350)
  }

  return (
    <main className="shell game-shell">
      <Header onHome={leaveRoom} />
      <div className="room-heading">
        <div>
          <p className="eyebrow">
            ROOM {session.roomId.slice(0, 8).toUpperCase()}
          </p>
          <h1>{phaseTitle(snapshot?.phase)}</h1>
        </div>
        <div className={`connection-pill ${room.connection}`}>
          <span className="status-dot" />
          {connectionLabel(room.connection)}
        </div>
      </div>

      {room.connectionError && (
        <div className="notice warning" role="status">{room.connectionError}</div>
      )}
      {room.actionError && (
        <div className="notice error-message" role="alert">{room.actionError}</div>
      )}
      {room.notice && <div className="notice" role="status">{room.notice}</div>}

      {!snapshot ? (
        <section className="panel loading-panel" aria-live="polite">
          <span className="loader" />
          <p>Connecting to the room and restoring your game…</p>
        </section>
      ) : (
        <>
          <section className="room-meta panel">
            <div className="players">
              <PlayerBadge player={ownPlayer} isYou />
              <span className="versus">VS</span>
              <PlayerBadge player={opponent} />
            </div>
            {session.inviteUrl && snapshot.phase === 'waiting_for_opponent' && (
              <div className="invite-share">
                <span>Share this private invite</span>
                <button className="button secondary compact" onClick={copyInvite}>
                  {copied ? 'Copied!' : 'Copy invite link'}
                </button>
              </div>
            )}
          </section>

          {snapshot.phase === 'waiting_for_opponent' && (
            <WaitingPanel
              inviteUrl={session.inviteUrl}
              copied={copied}
              onCopy={copyInvite}
            />
          )}

          {snapshot.phase === 'placement' && (
            <PlacementPanel
              snapshot={snapshot}
              onSubmit={(ships: FleetShipPlacement[]) =>
                room.sendCommand({
                  type: 'room.submit_fleet',
                  requestId: createRequestId(),
                  roomId: session.roomId,
                  payload: { ships },
                })
              }
            />
          )}

          {(snapshot.phase === 'battle' || snapshot.phase === 'finished') && (
            <BattlePanel
              snapshot={snapshot}
              lastShot={room.lastShot}
              disconnectedOpponent={room.disconnectedOpponent}
              gameError={room.gameError}
              onFire={(coordinate: Coordinate) =>
                room.sendCommand({
                  type: 'game.fire',
                  requestId: createRequestId(),
                  roomId: session.roomId,
                  payload: coordinate,
                })
              }
              onPause={() =>
                room.sendCommand({
                  type: 'room.pause',
                  requestId: createRequestId(),
                  roomId: session.roomId,
                })
              }
              onResume={() =>
                room.sendCommand({
                  type: 'room.resume',
                  requestId: createRequestId(),
                  roomId: session.roomId,
                })
              }
            />
          )}
          <div className="room-footer">
            <span>
              {snapshot.phase !== 'finished' &&
                'Room state is saved in this browser.'}
            </span>
            <button
              className="text-button danger-text"
              onClick={leaveRoom}
              disabled={leavePending}
            >
              {leavePending
                ? 'Leaving…'
                : snapshot.phase === 'finished'
                  ? 'Back to lobby'
                  : 'Leave room'}
            </button>
          </div>
        </>
      )}
    </main>
  )
}

function WaitingPanel({
  inviteUrl,
  copied,
  onCopy,
}: {
  inviteUrl?: string
  copied: boolean
  onCopy: () => void
}) {
  return (
    <section className="panel waiting-panel">
      <div className="radar" aria-hidden="true"><span /></div>
      <h2>Standing by</h2>
      <p>Share your invite link. The game begins when your opponent joins.</p>
      {inviteUrl && (
        <>
          <button className="button primary" onClick={onCopy}>
            {copied ? 'Invite copied' : 'Copy invite link'}
          </button>
          <label className="invite-url">
            <span>Invite link</span>
            <input readOnly value={inviteUrl} onFocus={(event) => event.target.select()} />
          </label>
        </>
      )}
    </section>
  )
}

function phaseTitle(phase: RoomSnapshot['phase'] | undefined): string {
  switch (phase) {
    case 'waiting_for_opponent': return 'Waiting for opponent'
    case 'placement': return 'Place your fleet'
    case 'battle': return 'Battle in progress'
    case 'finished': return 'Match complete'
    default: return 'Connecting to room'
  }
}

function connectionLabel(status: string): string {
  switch (status) {
    case 'connected': return 'Connected'
    case 'reconnecting': return 'Reconnecting'
    case 'connecting': return 'Connecting'
    default: return 'Disconnected'
  }
}
