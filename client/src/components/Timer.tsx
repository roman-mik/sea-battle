import { useEffect, useState } from 'react'

interface TimerProps {
  label: string
  deadlineAt: string | null
  remainingMs: number | null
  inline?: boolean
}

export function Timer({
  label,
  deadlineAt,
  remainingMs,
  inline = false,
}: TimerProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  const milliseconds = deadlineAt
    ? Math.max(0, Date.parse(deadlineAt) - now)
    : remainingMs
  if (milliseconds === null) return null

  const seconds = Math.ceil(milliseconds / 1000)
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  return inline ? (
    <strong className="inline-timer">{time}</strong>
  ) : (
    <div className="timer-chip">
      <span>{label} ends in</span>
      <strong>{time}</strong>
    </div>
  )
}
