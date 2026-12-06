import type { FleetShipPlacement, ShipId } from '@sea-battle/api-contract';

const FLEET: ReadonlyArray<{ shipId: ShipId; length: number }> = [
  { shipId: 'carrier', length: 5 },
  { shipId: 'battleship', length: 4 },
  { shipId: 'cruiser', length: 3 },
  { shipId: 'submarine', length: 3 },
  { shipId: 'destroyer', length: 2 },
];

function occupies(ship: FleetShipPlacement, x: number, y: number): boolean {
  return ship.orientation === 'horizontal'
    ? ship.y === y && x >= ship.x && x < ship.x + ship.length
    : ship.x === x && y >= ship.y && y < ship.y + ship.length;
}

function shuffled<T>(values: T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

export function generateLegalFleet(
  existingShips: FleetShipPlacement[],
  random = Math.random,
): FleetShipPlacement[] {
  const existingIds = new Set(existingShips.map(({ shipId }) => shipId));
  const missingShips = FLEET.filter(({ shipId }) => !existingIds.has(shipId));

  const place = (
    index: number,
    current: FleetShipPlacement[],
  ): FleetShipPlacement[] | undefined => {
    if (index >= missingShips.length) {
      return current;
    }

    const fleetShip = missingShips[index];
    const candidates: FleetShipPlacement[] = [];
    for (const orientation of ['horizontal', 'vertical'] as const) {
      for (let y = 0; y <= 10 - (orientation === 'vertical' ? fleetShip.length : 1); y += 1) {
        for (let x = 0; x <= 10 - (orientation === 'horizontal' ? fleetShip.length : 1); x += 1) {
          candidates.push({ ...fleetShip, x, y, orientation });
        }
      }
    }

    for (const candidate of shuffled(candidates, random)) {
      let collision = false;
      for (let offset = 0; offset < candidate.length; offset += 1) {
        const x = candidate.x + (candidate.orientation === 'horizontal' ? offset : 0);
        const y = candidate.y + (candidate.orientation === 'vertical' ? offset : 0);
        if (current.some((ship) => occupies(ship, x, y))) {
          collision = true;
          break;
        }
      }
      if (collision) {
        continue;
      }

      const result = place(index + 1, [...current, candidate]);
      if (result) {
        return result;
      }
    }
    return undefined;
  };

  const result = place(0, existingShips);
  if (!result) {
    throw new Error('Unable to generate a legal fleet for the remaining ships.');
  }
  return result;
}
