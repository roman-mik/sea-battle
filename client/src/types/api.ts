export type {
  ApiError,
  ClientCommand,
  CommandErrorCode,
  CreateRoomRequest,
  CreateRoomResponse,
  FleetShipPlacement,
  HttpErrorCode,
  JoinRoomRequest,
  JoinRoomResponse,
  PublicRoomPlayer,
  PublicShot,
  RoomPhase,
  RoomSnapshot,
  ServerMessage,
  ShipId,
  ShipOrientation,
  TimerSettings,
} from "@sea-battle/api-contract";

export type RoomConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";
