import type {
  FleetShipPlacement,
  ShipId,
  ShipOrientation,
} from '@sea-battle/api-contract'

export const FLEET: ReadonlyArray<{
  shipId: ShipId
  label: string
  length: number
}> = [
  { shipId: 'carrier', label: 'Carrier', length: 5 },
  { shipId: 'battleship', label: 'Battleship', length: 4 },
  { shipId: 'cruiser', label: 'Cruiser', length: 3 },
  { shipId: 'submarine', label: 'Submarine', length: 3 },
  { shipId: 'destroyer', label: 'Destroyer', length: 2 },
]

export function createDefaultFleet(): FleetShipPlacement[] {
  return [
    { shipId: 'carrier', length: 5, x: 0, y: 0, orientation: 'horizontal' },
    { shipId: 'battleship', length: 4, x: 0, y: 2, orientation: 'horizontal' },
    { shipId: 'cruiser', length: 3, x: 0, y: 4, orientation: 'horizontal' },
    { shipId: 'submarine', length: 3, x: 0, y: 6, orientation: 'horizontal' },
    { shipId: 'destroyer', length: 2, x: 0, y: 8, orientation: 'horizontal' },
  ]
}

export function validateFleetLocally(
  ships: FleetShipPlacement[],
  allowPartial = false,
): string | undefined {
  if (!allowPartial && ships.length !== FLEET.length) {
    return 'Place every ship before confirming.'
  }

  const occupied = new Set<string>()
  for (const ship of ships) {
    const expected = FLEET.find((item) => item.shipId === ship.shipId)
    if (!expected || expected.length !== ship.length) {
      return 'A ship has an invalid length.'
    }
    if (
      ship.x < 0 ||
      ship.y < 0 ||
      ship.x > 9 ||
      ship.y > 9 ||
      (ship.orientation === 'horizontal' && ship.x + ship.length > 10) ||
      (ship.orientation === 'vertical' && ship.y + ship.length > 10)
    ) {
      return `${expected.label} extends beyond the board.`
    }

    for (let offset = 0; offset < ship.length; offset += 1) {
      const x = ship.x + (ship.orientation === 'horizontal' ? offset : 0)
      const y = ship.y + (ship.orientation === 'vertical' ? offset : 0)
      const key = `${x},${y}`
      if (occupied.has(key)) return 'Ships cannot overlap.'
      occupied.add(key)
    }
  }

  if (
    !allowPartial &&
    FLEET.some(({ shipId }) => !ships.some((ship) => ship.shipId === shipId))
  ) {
    return 'Place every ship before confirming.'
  }
  return undefined
}

export function generateRandomFleet(
  random = Math.random,
): FleetShipPlacement[] {
  const place = (
    index: number,
    current: FleetShipPlacement[],
  ): FleetShipPlacement[] | undefined => {
    if (index === FLEET.length) return current
    const ship = FLEET[index]
    const candidates: FleetShipPlacement[] = []

    for (const orientation of ['horizontal', 'vertical'] as const) {
      const maxX = orientation === 'horizontal' ? 10 - ship.length : 9
      const maxY = orientation === 'vertical' ? 10 - ship.length : 9
      for (let y = 0; y <= maxY; y += 1) {
        for (let x = 0; x <= maxX; x += 1) {
          candidates.push({ ...ship, x, y, orientation })
        }
      }
    }

    for (let index = candidates.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1))
      ;[candidates[index], candidates[swap]] = [
        candidates[swap],
        candidates[index],
      ]
    }

    for (const candidate of candidates) {
      if (validateFleetLocally([...current, candidate], true)) continue
      const result = place(index + 1, [...current, candidate])
      if (result) return result
    }
    return undefined
  }

  const fleet = place(0, [])
  if (!fleet) throw new Error('Could not generate a legal fleet.')
  return fleet
}

export function rotate(orientation: ShipOrientation): ShipOrientation {
  return orientation === 'horizontal' ? 'vertical' : 'horizontal'
}
