import { useState, type CSSProperties } from 'react'
import type {
  FleetShipPlacement,
  RoomSnapshot,
  ShipId,
  ShipOrientation,
} from '@sea-battle/api-contract'
import { Timer } from '../../components/Timer'
import { Board } from './Board'
import {
  createDefaultFleet,
  FLEET,
  generateRandomFleet,
  rotate,
  validateFleetLocally,
} from './fleet'

interface PlacementPanelProps {
  snapshot: RoomSnapshot
  onSubmit: (ships: FleetShipPlacement[]) => void
}

export function PlacementPanel({ snapshot, onSubmit }: PlacementPanelProps) {
  const [ships, setShips] = useState<FleetShipPlacement[]>(createDefaultFleet)
  const [selectedShipId, setSelectedShipId] = useState<ShipId>('carrier')
  const [orientation, setOrientation] =
    useState<ShipOrientation>('horizontal')
  const [error, setError] = useState('')
  const ownPlayer = snapshot.players.find(
    (player) => player.playerId === snapshot.you.playerId,
  )
  const submitted = ownPlayer?.fleetSubmitted ?? false
  const opponent = snapshot.players.find(
    (player) => player.playerId !== snapshot.you.playerId,
  )

  function placeShip({ x, y }: { x: number; y: number }) {
    if (submitted) return
    const selected = FLEET.find((ship) => ship.shipId === selectedShipId)
    if (!selected) return

    const candidate: FleetShipPlacement = {
      shipId: selected.shipId,
      length: selected.length,
      x,
      y,
      orientation,
    }
    const updated = ships.map((ship) =>
      ship.shipId === selectedShipId ? candidate : ship,
    )
    const validation = validateFleetLocally(updated)
    if (validation) {
      setError(validation)
      return
    }
    setShips(updated)
    setError('')
  }

  function randomizeFleet() {
    try {
      setShips(generateRandomFleet())
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not randomize fleet.')
    }
  }

  function submitFleet() {
    const validation = validateFleetLocally(ships)
    if (validation) {
      setError(validation)
      return
    }
    setError('')
    onSubmit(ships)
  }

  return (
    <section className="panel placement-panel">
      <div className="section-title">
        <div>
          <p className="eyebrow">FLEET SETUP</p>
          <h2>Deploy your ships</h2>
          <p className="muted">
            Select a ship, choose its direction, then choose its starting cell.
          </p>
        </div>
        <Timer
          label="Placement"
          deadlineAt={snapshot.placementDeadlineAt}
          remainingMs={snapshot.placementTimeRemainingMs}
        />
      </div>
      {opponent && (
        <p className="readiness-line" role="status">
          {opponent.fleetSubmitted
            ? `${opponent.displayName} is ready.`
            : `${opponent.displayName} is arranging their fleet.`}
        </p>
      )}
      <div className="placement-layout">
        <div className="ship-controls">
          <h3>Your fleet</h3>
          {FLEET.map((ship) => {
            const placed = ships.find((item) => item.shipId === ship.shipId)
            return (
              <button
                type="button"
                key={ship.shipId}
                className={`ship-choice ${selectedShipId === ship.shipId ? 'selected' : ''}`}
                aria-pressed={selectedShipId === ship.shipId}
                disabled={submitted}
                onClick={() => {
                  setSelectedShipId(ship.shipId)
                  setOrientation(placed?.orientation ?? 'horizontal')
                }}
              >
                <span
                  className="ship-shape"
                  style={{ '--length': ship.length } as CSSProperties}
                />
                <span>{ship.label}</span>
                <small>{ship.length} cells</small>
              </button>
            )
          })}
          <button
            type="button"
            className="button secondary full-width"
            disabled={submitted}
            onClick={() => setOrientation(rotate(orientation))}
          >
            Rotate · {orientation}
          </button>
          <button
            type="button"
            className="text-button random-button"
            disabled={submitted}
            onClick={randomizeFleet}
          >
            Randomize fleet
          </button>
        </div>
        <Board
          title="Your waters"
          ships={ships}
          disabled={submitted}
          onCellClick={placeShip}
          cellHint="Click to place selected ship"
        />
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      {submitted ? (
        <p className="submitted-message" role="status">
          Fleet submitted. You can no longer change your deployment.
        </p>
      ) : (
        <button className="button primary submit-fleet" onClick={submitFleet}>
          Confirm fleet
        </button>
      )}
    </section>
  )
}
