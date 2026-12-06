import type { RoomSnapshot } from '@sea-battle/api-contract'

export function Header({ onHome }: { onHome: () => void }) {
  return (
    <header className="topbar">
      <button className="brand" onClick={onHome} aria-label="Sea Battle home">
        <span className="brand-mark" aria-hidden="true">✦</span>
        <span>SEA BATTLE</span>
      </button>
      <span className="topbar-caption">Two fleets. One winner.</span>
    </header>
  )
}

export function PlayerBadge({
  player,
  isYou = false,
}: {
  player?: RoomSnapshot['players'][number]
  isYou?: boolean
}) {
  if (!player) {
    return (
      <div className="player-badge waiting-player">
        <span className="avatar">?</span>
        <span><strong>Opponent</strong><small>Waiting to join</small></span>
      </div>
    )
  }

  return (
    <div className="player-badge">
      <span className="avatar">{player.displayName.slice(0, 1).toUpperCase()}</span>
      <span>
        <strong>{player.displayName}{isYou ? ' (you)' : ''}</strong>
        <small className={player.connected ? 'online' : 'offline'}>
          {player.connected ? 'Online' : 'Disconnected'}
        </small>
      </span>
    </div>
  )
}
