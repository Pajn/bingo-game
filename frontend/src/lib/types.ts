export type ConnectionState = "disconnected" | "connecting" | "connected";

export interface GameRow {
  game_id: number;
  creator_identity: string;
  name: string;
  board_size: number;
}

export interface CellPoolRow {
  cell_id: number;
  game_id: number;
  content: string;
}

export interface PlayerRow {
  player_id: number;
  identity: string;
  game_id: number;
  name: string;
  is_active: boolean;
}

export interface PlayerCellRow {
  player_cell_id: number;
  player_identity: string;
  game_id: number;
  cell_id: number;
  slot_index: number;
  is_checked: boolean;
}

export interface GameAdminRow {
  game_admin_id: number;
  game_id: number;
  identity: string;
}

export interface LeaderboardEntry {
  identity: string;
  name: string;
  score: number;
}
