import type {
  FleetShipPlacement,
  GameFinishReason,
  PublicShot,
  RoomPhase,
  TimerSettings,
} from "@sea-battle/api-contract";

export interface StoredPlayer {
  playerId: string;
  displayName: string;
  credentialHash: string;
  connected: boolean;
  fleetSubmitted: boolean;
  ownShips: FleetShipPlacement[];
  shotsAtOpponent: PublicShot[];
  reconnectDeadlineAt: string | null;
}

export interface StoredRoom {
  roomId: string;
  inviteCodeHash: string;
  phase: RoomPhase;
  players: StoredPlayer[];
  settings: TimerSettings;
  paused: boolean;
  activePlayerId: string | null;
  placementDeadlineAt: string | null;
  placementRemainingMs: number | null;
  turnDeadlineAt: string | null;
  turnRemainingMs: number | null;
  seq: number;
  winnerPlayerId?: string;
  finishReason?: GameFinishReason;
}
