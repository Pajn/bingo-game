import { derived, writable } from "svelte/store";
import type {
  CellPoolRow,
  ConnectionState,
  GameRow,
  GameAdminRow,
  LeaderboardEntry,
  PlayerCellRow,
  PlayerRow,
} from "./types";

export const connectionState = writable<ConnectionState>("disconnected");
export const connectionError = writable("");
export const currentIdentity = writable("");
export const games = writable<GameRow[]>([]);
export const cellPool = writable<CellPoolRow[]>([]);
export const players = writable<PlayerRow[]>([]);
export const playerCells = writable<PlayerCellRow[]>([]);
export const gameAdmins = writable<GameAdminRow[]>([]);

export const leaderboard = derived(
  [players, playerCells],
  ([$players, $playerCells]): LeaderboardEntry[] => {
    const checkedByPlayer = new Map<string, number>();
    for (const row of $playerCells) {
      if (!row.is_checked) continue;
      checkedByPlayer.set(
        row.player_identity,
        (checkedByPlayer.get(row.player_identity) ?? 0) + 1,
      );
    }

    return $players
      .filter((p) => p.is_active)
      .map((p) => ({
        identity: p.identity,
        name: p.name,
        score: checkedByPlayer.get(p.identity) ?? 0,
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  },
);

export const activeGame = (gameId: number | string) =>
  derived(games, ($games) => $games.find((g) => String(g.game_id) === String(gameId)));

export const gameCells = (gameId: number | string) =>
  derived(cellPool, ($pool) => $pool.filter((c) => String(c.game_id) === String(gameId)));

export const boardForIdentity = (identity: string) =>
  derived(playerCells, ($cells) =>
    $cells
      .filter((row) => row.player_identity === identity)
      .sort((a, b) => a.slot_index - b.slot_index),
  );

export const sessionsForIdentity = (identity: string) =>
  derived([players, games], ([$players, $games]) =>
    $players
      .filter((p) => p.identity === identity)
      .map((p) => ({
        player_id: p.player_id,
        game_id: p.game_id,
        player_name: p.name,
        is_active: p.is_active,
        game_name: $games.find((g) => g.game_id === p.game_id)?.name ?? `Game #${p.game_id}`,
      }))
      .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.game_name.localeCompare(b.game_name)),
  );
