import type {
  Coordinate,
  RoomSnapshot,
  ShotResolvedServerMessage,
} from '@sea-battle/api-contract'
import { Timer } from '../../components/Timer'
import { Board } from './Board'

interface DisconnectedOpponent {
  playerId: string
  reconnectDeadlineAt: string
}

interface BattlePanelProps {
  snapshot: RoomSnapshot
  lastShot?: ShotResolvedServerMessage
  disconnectedOpponent?: DisconnectedOpponent
  gameError?: string
  onFire: (coordinate: Coordinate) => void
  onPause: () => void
  onResume: () => void
}

export function BattlePanel({
  snapshot,
  lastShot,
  disconnectedOpponent,
  gameError,
  onFire,
  onPause,
  onResume,
}: BattlePanelProps) {
  const isFinished = snapshot.phase === 'finished'
  const isMyTurn = snapshot.activePlayerId === snapshot.you.playerId
  const winner = snapshot.players.find(
    (player) => player.playerId === snapshot.winnerPlayerId,
  )
  const opponent = snapshot.players.find(
    (player) => player.playerId !== snapshot.you.playerId,
  )
  const statusText = isFinished
    ? snapshot.winnerPlayerId === snapshot.you.playerId
      ? 'Victory. Your fleet wins the battle.'
      : `Defeat. ${winner?.displayName ?? 'Your opponent'} wins the battle.`
    : snapshot.paused
      ? 'Game paused. Either player may resume.'
      : isMyTurn
        ? 'Your turn. Choose a target on the opponent’s board.'
        : `Waiting for ${opponent?.displayName ?? 'opponent'} to fire.`
  const lastShotText = lastShot
    ? `${snapshot.players.find((player) => player.playerId === lastShot.shooterPlayerId)?.displayName ?? 'A player'} fired at ${String.fromCharCode(65 + lastShot.x)}${lastShot.y + 1}: ${lastShot.result}${lastShot.sunkShipId ? ` — ${lastShot.sunkShipId} sunk` : ''}.`
    : ''

  return (
    <section className="panel battle-panel">
      <div className="battle-status">
        <div>
          <p className="eyebrow">
            {isFinished
              ? 'FINAL RESULT'
              : snapshot.paused
                ? 'PAUSED'
                : isMyTurn
                  ? 'YOUR TURN'
                  : 'OPPONENT TURN'}
          </p>
          <h2>{statusText}</h2>
          <p className="muted battle-last-shot" aria-live="polite">
            {lastShotText || '\u00a0'}
          </p>
          {gameError && <p className="error-message" role="alert">{gameError}</p>}
        </div>
        {isFinished ? (
          <div className="result-mark" aria-hidden="true">
            {snapshot.winnerPlayerId === snapshot.you.playerId ? '★' : '×'}
          </div>
        ) : (
          <div className="battle-actions">
            {snapshot.settings.turnTimerSeconds !== null && (
              <div className="battle-timer-slot">
                <Timer
                  label="Turn"
                  deadlineAt={snapshot.turnDeadlineAt}
                  remainingMs={snapshot.turnTimeRemainingMs}
                />
              </div>
            )}
            {snapshot.paused ? (
              <button className="button primary compact" onClick={onResume}>
                Resume
              </button>
            ) : (
              <button className="button secondary compact" onClick={onPause}>
                Pause
              </button>
            )}
          </div>
        )}
      </div>

      {disconnectedOpponent && !isFinished && (
        <div className="notice warning" role="status">
          {opponent?.displayName ?? 'Opponent'} disconnected. Reconnect grace:{' '}
          <Timer
            label=""
            deadlineAt={disconnectedOpponent.reconnectDeadlineAt}
            remainingMs={null}
            inline
          />
        </div>
      )}

      {snapshot.reconnectDeadlineAt && !isFinished && (
        <div className="notice warning" role="status">
          Reconnect before{' '}
          <Timer
            label=""
            deadlineAt={snapshot.reconnectDeadlineAt}
            remainingMs={null}
            inline
          />{' '}
          to keep the game.
        </div>
      )}

      {snapshot.finishReason && (
        <p className="finish-reason">
          {snapshot.finishReason === 'fleet_destroyed'
            ? 'The opponent fleet has been destroyed.'
            : snapshot.finishReason === 'disconnect_forfeit'
              ? 'The match ended after a player did not reconnect in time.'
              : 'The match ended when a player left the room.'}
        </p>
      )}

      <div className="battle-boards">
        <Board
          title="Your fleet"
          ships={snapshot.you.ownShips}
          shots={snapshot.you.shotsAtOwnFleet}
          disabled
        />
        <Board
          title="Opponent waters"
          shots={snapshot.you.shotsAtOpponent}
          disabled={!isMyTurn || snapshot.paused || isFinished}
          onCellClick={onFire}
          cellHint="Fire at this cell"
        />
      </div>
      <div className="legend" aria-label="Board legend">
        <span><i className="legend-ship" />Your ship</span>
        <span><i className="legend-hit" />Hit</span>
        <span><i className="legend-miss" />Miss</span>
      </div>
    </section>
  )
}
