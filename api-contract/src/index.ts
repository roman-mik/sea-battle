export type ShipId =
  | "carrier"
  | "battleship"
  | "cruiser"
  | "submarine"
  | "destroyer";

export type ShipOrientation = "horizontal" | "vertical";
export type RoomPhase =
  | "waiting_for_opponent"
  | "placement"
  | "battle"
  | "finished";
export type ShotResult = "hit" | "miss";
export type GameFinishReason =
  | "fleet_destroyed"
  | "disconnect_forfeit"
  | "player_forfeit";

export interface Coordinate {
  x: number;
  y: number;
}

export interface TimerSettings {
  placementTimerSeconds: number | null;
  turnTimerSeconds: number | null;
}

export interface FleetShipPlacement extends Coordinate {
  shipId: ShipId;
  length: number;
  orientation: ShipOrientation;
}

export interface OwnShip extends FleetShipPlacement {
  hits: Coordinate[];
}

export interface PublicShot extends Coordinate {
  result: ShotResult;
}

export interface PublicRoomPlayer {
  playerId: string;
  displayName: string;
  connected: boolean;
}

export interface SnapshotRoomPlayer extends PublicRoomPlayer {
  fleetSubmitted: boolean;
}

export interface RoomSummary {
  phase: RoomPhase;
  players: PublicRoomPlayer[];
  settings: TimerSettings;
}

export interface CreateRoomRequest {
  displayName: string;
  settings: TimerSettings;
}

export interface CreateRoomResponse {
  roomId: string;
  playerId: string;
  playerCredential: string;
  inviteUrl: string;
  room: RoomSummary;
}

export interface JoinRoomRequest {
  inviteCode: string;
  displayName: string;
}

export interface JoinRoomResponse {
  roomId: string;
  playerId: string;
  playerCredential: string;
  room: RoomSummary;
}

export type HttpErrorCode =
  | "INVALID_REQUEST"
  | "SERVER_CONFIGURATION_ERROR"
  | "INVALID_CREDENTIAL"
  | "NOT_A_ROOM_PLAYER"
  | "INVALID_INVITE_CODE"
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "ROOM_NOT_JOINABLE"
  | "INVALID_PLACEMENT"
  | "ROOM_FINISHED";

export interface ApiError {
  error: {
    code: HttpErrorCode;
    message: string;
    fields?: Record<string, string[]>;
  };
}

export interface SnapshotOwnState {
  playerId: string;
  ownShips: OwnShip[];
  shotsAtOpponent: PublicShot[];
  shotsAtOwnFleet: PublicShot[];
}

export interface RoomSnapshot {
  type: "room.snapshot";
  roomId: string;
  seq: number;
  phase: RoomPhase;
  paused: boolean;
  players: SnapshotRoomPlayer[];
  settings: TimerSettings;
  placementDeadlineAt: string | null;
  placementTimeRemainingMs: number | null;
  you: SnapshotOwnState;
  activePlayerId: string | null;
  turnDeadlineAt: string | null;
  turnTimeRemainingMs: number | null;
  reconnectDeadlineAt: string | null;
  winnerPlayerId?: string;
  finishReason?: GameFinishReason;
}

export interface MessageEnvelope {
  type: string;
  roomId: string;
  requestId?: string;
  payload?: unknown;
}

export interface AuthenticateCommand {
  type: "room.authenticate";
  requestId?: string;
  roomId: string;
  payload: {
    playerCredential: string;
  };
}

export interface SubmitFleetCommand {
  type: "room.submit_fleet";
  requestId: string;
  roomId: string;
  payload: {
    ships: FleetShipPlacement[];
  };
}

export interface FireCommand {
  type: "game.fire";
  requestId: string;
  roomId: string;
  payload: Coordinate;
}

export interface PauseCommand {
  type: "room.pause";
  requestId: string;
  roomId: string;
  payload?: never;
}

export interface ResumeCommand {
  type: "room.resume";
  requestId: string;
  roomId: string;
  payload?: never;
}

export interface LeaveCommand {
  type: "room.leave";
  requestId: string;
  roomId: string;
  payload?: never;
}

export type ClientCommand =
  | AuthenticateCommand
  | SubmitFleetCommand
  | FireCommand
  | PauseCommand
  | ResumeCommand
  | LeaveCommand;

export interface AuthenticatedServerMessage {
  type: "room.authenticated";
  roomId: string;
  seq: number;
  playerId: string;
}

export interface PlayerJoinedServerMessage {
  type: "room.player_joined";
  roomId: string;
  seq: number;
  player: PublicRoomPlayer;
}

export interface PhaseChangedServerMessage {
  type: "room.phase_changed";
  roomId: string;
  seq: number;
  phase: RoomPhase;
  deadlineAt: string | null;
}

export interface FleetStatusServerMessage {
  type: "room.fleet_status";
  roomId: string;
  seq: number;
  submittedPlayerIds: string[];
}

export interface FleetAcceptedServerMessage {
  type: "room.fleet_accepted";
  roomId: string;
  seq: number;
  requestId: string;
}

export interface TurnChangedServerMessage {
  type: "game.turn_changed";
  roomId: string;
  seq: number;
  activePlayerId: string;
  turnDeadlineAt: string | null;
}

export interface ShotResolvedServerMessage {
  type: "game.shot_resolved";
  roomId: string;
  seq: number;
  shooterPlayerId: string;
  x: number;
  y: number;
  result: ShotResult;
  sunkShipId: ShipId | null;
}

export interface PausedServerMessage {
  type: "room.paused";
  roomId: string;
  seq: number;
  activePlayerId: string;
}

export interface ResumedServerMessage {
  type: "room.resumed";
  roomId: string;
  seq: number;
  activePlayerId: string;
  turnDeadlineAt: string | null;
}

export interface PlayerDisconnectedServerMessage {
  type: "room.player_disconnected";
  roomId: string;
  seq: number;
  player: PublicRoomPlayer;
  reconnectDeadlineAt: string;
}

export interface PlayerReconnectedServerMessage {
  type: "room.player_reconnected";
  roomId: string;
  seq: number;
  playerId: string;
}

export type CommandErrorCode =
  | "INVALID_REQUEST"
  | "NO_LEGAL_SHOTS"
  | "ROOM_FULL"
  | "ROOM_NOT_JOINABLE"
  | "NOT_IN_PLACEMENT"
  | "FLEET_ALREADY_SUBMITTED"
  | "INVALID_PLACEMENT"
  | "NOT_IN_BATTLE"
  | "GAME_PAUSED"
  | "NOT_YOUR_TURN"
  | "CELL_ALREADY_FIRED"
  | "INVALID_CREDENTIAL"
  | "ROOM_FINISHED";

export interface CommandRejectedServerMessage {
  type: "command.rejected";
  roomId: string;
  seq: number;
  requestId: string;
  code: CommandErrorCode;
  message: string;
  fields?: Record<string, string[]>;
}

export interface GameFinishedServerMessage {
  type: "room.game_finished";
  roomId: string;
  seq: number;
  winnerPlayerId: string;
  reason: GameFinishReason;
}

export interface GameErrorServerMessage {
  type: "room.game_error";
  roomId: string;
  seq: number;
  code: "NO_LEGAL_SHOTS";
  message: string;
}

export type ServerMessage =
  | AuthenticatedServerMessage
  | RoomSnapshot
  | PlayerJoinedServerMessage
  | PhaseChangedServerMessage
  | FleetStatusServerMessage
  | FleetAcceptedServerMessage
  | TurnChangedServerMessage
  | ShotResolvedServerMessage
  | PausedServerMessage
  | ResumedServerMessage
  | PlayerDisconnectedServerMessage
  | PlayerReconnectedServerMessage
  | GameFinishedServerMessage
  | GameErrorServerMessage
  | CommandRejectedServerMessage;
