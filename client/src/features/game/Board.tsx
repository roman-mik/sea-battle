import { useMemo } from 'react'
import type {
  Coordinate,
  FleetShipPlacement,
  OwnShip,
  PublicShot,
} from '@sea-battle/api-contract'

interface BoardProps {
  title: string
  ships?: Array<FleetShipPlacement | OwnShip>
  shots?: PublicShot[]
  disabled?: boolean
  onCellClick?: (coordinate: Coordinate) => void
  cellHint?: string
}

export function Board({
  title,
  ships = [],
  shots = [],
  disabled = true,
  onCellClick,
  cellHint,
}: BoardProps) {
  const shotMap = useMemo(
    () => new Map(shots.map((shot) => [`${shot.x},${shot.y}`, shot.result])),
    [shots],
  )

  function shipAt(x: number, y: number) {
    return ships.find((ship) =>
      ship.orientation === 'horizontal'
        ? ship.y === y && x >= ship.x && x < ship.x + ship.length
        : ship.x === x && y >= ship.y && y < ship.y + ship.length,
    )
  }

  return (
    <div className="board-wrap">
      <h3>{title}</h3>
      <div className="board" role="grid" aria-label={title}>
        {Array.from({ length: 100 }, (_, index) => {
          const x = index % 10
          const y = Math.floor(index / 10)
          const ship = shipAt(x, y)
          const result = shotMap.get(`${x},${y}`)
          const hit =
            ship !== undefined &&
            'hits' in ship &&
            ship.hits.some((cell) => cell.x === x && cell.y === y)
          const className = [
            'cell',
            ship ? 'occupied' : '',
            result === 'hit' || hit ? 'hit' : '',
            result === 'miss' ? 'miss' : '',
          ]
            .filter(Boolean)
            .join(' ')
          const location = `${String.fromCharCode(65 + x)}${y + 1}`
          const description = hit || result === 'hit'
            ? 'hit'
            : result === 'miss'
              ? 'miss'
              : ship
                ? 'ship'
                : 'water'

          return (
            <button
              type="button"
              role="gridcell"
              key={`${x}-${y}`}
              className={className}
              disabled={disabled || !onCellClick}
              aria-label={`${location}: ${description}${cellHint ? `, ${cellHint}` : ''}`}
              onClick={() => onCellClick?.({ x, y })}
            >
              {hit || result === 'hit' ? '×' : result === 'miss' ? '·' : ''}
            </button>
          )
        })}
      </div>
      <div className="board-axis" aria-hidden="true">
        <span>A–J</span><span>1–10</span>
      </div>
    </div>
  )
}
