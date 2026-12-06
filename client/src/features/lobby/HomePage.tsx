import { useState, type FormEvent } from 'react'
import type { TimerSettings } from '@sea-battle/api-contract'
import { createRoom } from '../../lib/api'
import type { RoomSession } from '../../lib/room-session'
import { Header } from '../../components/Header'

interface HomePageProps {
  savedSession: RoomSession | null
  onCreated: (session: RoomSession) => void
  onJoin: () => void
  onResume: () => void
}

function timerValue(value: string): number | null {
  if (value === 'off') return null
  const seconds = Number(value)
  return Number.isInteger(seconds) && seconds >= 1 && seconds <= 60
    ? seconds
    : null
}

export function HomePage({
  savedSession,
  onCreated,
  onJoin,
  onResume,
}: HomePageProps) {
  const [displayName, setDisplayName] = useState('')
  const [placementTimer, setPlacementTimer] = useState('off')
  const [turnTimer, setTurnTimer] = useState('off')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const settings: TimerSettings = {
      placementTimerSeconds: timerValue(placementTimer),
      turnTimerSeconds: timerValue(turnTimer),
    }

    try {
      const response = await createRoom({ displayName: displayName.trim(), settings })
      onCreated({
        roomId: response.roomId,
        playerId: response.playerId,
        playerCredential: response.playerCredential,
        inviteUrl: response.inviteUrl,
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Room creation failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell">
      <Header onHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />
      <section className="hero-section">
        <p className="eyebrow">COMMAND YOUR FLEET</p>
        <h1>Ready your ships.<br /><span>Find your rival.</span></h1>
        <p className="hero-copy">
          Create a private room, share your invite, and play a classic game of
          naval strategy in real time.
        </p>
      </section>

      <section className="lobby-grid" aria-label="Room options">
        <form className="panel create-panel" onSubmit={handleCreate}>
          <div className="panel-heading">
            <span className="step">01</span>
            <div>
              <h2>Create a room</h2>
              <p>Set the rules and invite one opponent.</p>
            </div>
          </div>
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
          <div className="timer-fields">
            <TimerSelect
              label="Placement timer"
              value={placementTimer}
              onChange={setPlacementTimer}
            />
            <TimerSelect
              label="Turn timer"
              value={turnTimer}
              onChange={setTurnTimer}
            />
          </div>
          {error && <p className="error-message" role="alert">{error}</p>}
          <button className="button primary full-width" disabled={busy}>
            {busy ? 'Creating room…' : 'Create private room'}
          </button>
        </form>

        <div className="panel join-panel">
          <div className="panel-heading">
            <span className="step">02</span>
            <div>
              <h2>Join a room</h2>
              <p>Use the private invite your opponent shared.</p>
            </div>
          </div>
          <div className="join-art" aria-hidden="true">
            <span>⌁</span>
            <span>⌁</span>
            <span>⌁</span>
          </div>
          <button className="button secondary full-width" onClick={onJoin}>
            Enter invite code
          </button>
          {savedSession && (
            <button className="text-button resume-button" onClick={onResume}>
              Return to your saved room <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </section>
      <footer className="page-footer">
        <span>PRIVATE ROOMS · SERVER-AUTHORITATIVE PLAY</span>
        <nav aria-label="Profile links">
          <a
            href="https://github.com/roman-mik"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </a>
          <a
            href="https://www.linkedin.com/in/roman-mik/"
            target="_blank"
            rel="noopener noreferrer"
          >
            LinkedIn
          </a>
        </nav>
      </footer>
    </main>
  )
}

function TimerSelect({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="off">Off</option>
        <option value="30">30 seconds</option>
        <option value="60">60 seconds</option>
      </select>
    </label>
  )
}
