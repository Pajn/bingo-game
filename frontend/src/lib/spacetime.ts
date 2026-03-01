import {
  cellPool,
  connectionError,
  connectionState,
  currentIdentity,
  gameAdmins,
  games,
  playerCells,
  players,
} from "./store";
import { clearIdentitySecret, getIdentitySecret, setIdentitySecret } from "./session";
import type { CellPoolRow, GameAdminRow, GameRow, PlayerCellRow, PlayerRow } from "./types";
import type { DbConnection, SubscriptionHandle } from "./module_bindings";

const DEFAULT_URI = import.meta.env.VITE_SPACETIME_URI ?? "ws://127.0.0.1:3000";
const DEFAULT_MODULE = import.meta.env.VITE_SPACETIME_MODULE ?? "bingo_module";

function normalizeDbUri(raw: string): string {
  const input = (raw || "").trim();
  if (!input) throw new Error("VITE_SPACETIME_URI is empty.");

  if (/^(ws|wss|http|https):\/\//i.test(input)) {
    // Validate early with URL constructor for better error messages.
    // eslint-disable-next-line no-new
    new URL(input);
    return input;
  }

  const withScheme =
    /^localhost[:/]|^127\.0\.0\.1[:/]/.test(input) ? `http://${input}` : `https://${input}`;
  // eslint-disable-next-line no-new
  new URL(withScheme);
  return withScheme;
}

function toIdentityString(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null && "toHexString" in value) {
    const v = value as { toHexString: () => string };
    return v.toHexString();
  }
  return String(value);
}

function toSafeNumber(value: unknown): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  return Number(value ?? 0);
}

function normalizeRows(rows: any[]): any[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = { ...row };

    // Generated bindings expose camelCase fields; the UI currently uses snake_case.
    if (out.gameId !== undefined) out.game_id = toSafeNumber(out.gameId);
    if (out.creatorIdentity !== undefined) out.creator_identity = toIdentityString(out.creatorIdentity);
    if (out.boardSize !== undefined) out.board_size = toSafeNumber(out.boardSize);
    if (out.cellId !== undefined) out.cell_id = toSafeNumber(out.cellId);
    if (out.slotIndex !== undefined) out.slot_index = toSafeNumber(out.slotIndex);
    if (out.isChecked !== undefined) out.is_checked = out.isChecked;
    if (out.playerIdentity !== undefined) out.player_identity = toIdentityString(out.playerIdentity);
    if (out.playerCellId !== undefined) out.player_cell_id = toSafeNumber(out.playerCellId);
    if (out.playerId !== undefined) out.player_id = toSafeNumber(out.playerId);
    if (out.gameAdminId !== undefined) out.game_admin_id = toSafeNumber(out.gameAdminId);
    if (out.isActive !== undefined) out.is_active = out.isActive;

    if (out.identity !== undefined) out.identity = toIdentityString(out.identity);
    if (out.player_identity !== undefined) out.player_identity = toIdentityString(out.player_identity);
    if (out.creator_identity !== undefined) out.creator_identity = toIdentityString(out.creator_identity);
    return out;
  });
}

class SpacetimeService {
  connection: DbConnection | null;
  moduleBindings: typeof import("./module_bindings") | null;
  subscription: SubscriptionHandle | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  lastGameId: number | null;
  connectPromise: Promise<DbConnection> | null;
  tableListenerCleanups: Array<() => void>;
  refreshQueued: boolean;

  constructor() {
    this.connection = null;
    this.moduleBindings = null;
    this.subscription = null;
    this.reconnectTimer = null;
    this.lastGameId = null;
    this.connectPromise = null;
    this.tableListenerCleanups = [];
    this.refreshQueued = false;
  }

  #clearTableListeners() {
    for (const cleanup of this.tableListenerCleanups) cleanup();
    this.tableListenerCleanups = [];
  }

  #queueRefresh() {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    setTimeout(async () => {
      this.refreshQueued = false;
      await this.refreshLocalViews();
    }, 0);
  }

  #installTableListeners(conn: DbConnection) {
    this.#clearTableListeners();

    const db = conn.db as any;
    const tables = [
      db.game,
      db.player,
      db.cellPool ?? db.cell_pool,
      db.playerCell ?? db.player_cell,
      db.gameAdmin ?? db.game_admin,
    ];

    const handler = () => this.#queueRefresh();
    for (const table of tables) {
      if (!table) continue;
      if (typeof table.onInsert === "function") {
        table.onInsert(handler);
        this.tableListenerCleanups.push(() => table.removeOnInsert?.(handler));
      }
      if (typeof table.onDelete === "function") {
        table.onDelete(handler);
        this.tableListenerCleanups.push(() => table.removeOnDelete?.(handler));
      }
      if (typeof table.onUpdate === "function") {
        table.onUpdate(handler);
        this.tableListenerCleanups.push(() => table.removeOnUpdate?.(handler));
      }
    }
  }

  async #loadBindings() {
    if (this.moduleBindings) return this.moduleBindings;
    try {
      // Generated by: spacetime generate --lang typescript ...
      this.moduleBindings = await import("./module_bindings/index");
      return this.moduleBindings;
    } catch {
      throw new Error(
        "Missing generated SpacetimeDB bindings. Run codegen into frontend/src/lib/module_bindings.",
      );
    }
  }

  async #connectOnce(useSavedToken: boolean): Promise<DbConnection> {
    if (this.connection) return this.connection;
    connectionState.set("connecting");
    connectionError.set("");

    const bindings = await this.#loadBindings();
    const DbConnectionCtor = bindings.DbConnection;
    if (!DbConnectionCtor?.builder) {
      throw new Error("Generated bindings do not expose DbConnection.builder()");
    }

    let settled = false;
    let connectResolve: ((conn: DbConnection) => void) | null = null;
    let connectReject: ((err: Error) => void) | null = null;
    const handshake = new Promise<DbConnection>((resolve, reject) => {
      connectResolve = resolve;
      connectReject = reject;
    });

    const builder = DbConnectionCtor.builder()
      .withUri(normalizeDbUri(DEFAULT_URI))
      .withDatabaseName(DEFAULT_MODULE)
      .onConnect((connection: DbConnection, identity: unknown, token: string | null) => {
        settled = true;
        this.connection = connection;
        currentIdentity.set(toIdentityString(identity));
        if (token) setIdentitySecret(String(token));
        connectionState.set("connected");
        connectionError.set("");
        connectResolve?.(connection);
      })
      .onConnectError((_connection, error: Error) => {
        settled = true;
        connectionState.set("disconnected");
        connectionError.set(error?.message ?? "Connection error");
        if (error?.message) console.error(error.message);
        connectReject?.(error instanceof Error ? error : new Error(String(error)));
        this.#scheduleReconnect();
      })
      .onDisconnect(() => {
        connectionState.set("disconnected");
        connectionError.set("Disconnected from SpacetimeDB.");
        this.#clearTableListeners();
        this.#scheduleReconnect();
      });

    const secret = useSavedToken ? getIdentitySecret() : "";
    if (secret.trim()) {
      builder.withToken(secret);
    }

    this.connection = builder.build();

    // Enforce connect completion so reducers don't run before handshake.
    await Promise.race([
      handshake,
      new Promise<DbConnection>((_, reject) =>
        setTimeout(() => {
          if (!settled) reject(new Error("SpacetimeDB connection timed out. Check VITE_SPACETIME_URI/module."));
        }, 5000),
      ),
    ]);

    await this.refreshLocalViews();
    return this.connection as DbConnection;
  }

  async connect() {
    if (this.connection) return this.connection;
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = (async () => {
      try {
        return await this.#connectOnce(true);
      } catch (err) {
        connectionError.set(err instanceof Error ? err.message : String(err));
        // Retry once without saved token in case local token is stale.
        if (getIdentitySecret().trim()) {
          clearIdentitySecret();
          this.connection = null;
          return this.#connectOnce(false);
        }
        throw err;
      }
    })();

    try {
      return await this.connectPromise;
    } finally {
      this.connectPromise = null;
    }
  }

  #scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      this.connection = null;
      try {
        await this.connect();
        if (this.lastGameId != null) {
          await this.subscribeGame(this.lastGameId);
        }
      } catch {
        this.#scheduleReconnect();
      }
    }, 1500);
  }

  #tableRows(table: any): any[] {
    if (!table) return [];
    if (typeof table.iter === "function") return Array.from(table.iter());
    if (typeof table.all === "function") return table.all();
    return [];
  }

  async refreshLocalViews() {
    if (!this.connection?.db) return;
    const db = this.connection.db;
    games.set(normalizeRows(this.#tableRows(db.game)) as GameRow[]);
    cellPool.set(normalizeRows(this.#tableRows((db as any).cellPool ?? (db as any).cell_pool)) as CellPoolRow[]);
    players.set(normalizeRows(this.#tableRows(db.player)) as PlayerRow[]);
    playerCells.set(normalizeRows(this.#tableRows((db as any).playerCell ?? (db as any).player_cell)) as PlayerCellRow[]);
    gameAdmins.set(normalizeRows(this.#tableRows((db as any).gameAdmin ?? (db as any).game_admin)) as GameAdminRow[]);
  }

  async subscribeHome() {
    await this.connect();

    if (this.subscription && typeof this.subscription.unsubscribe === "function") {
      this.subscription.unsubscribe();
      this.subscription = null;
    }

    const conn = await this.connect();
    this.#installTableListeners(conn);
    this.subscription = conn
      .subscriptionBuilder()
      .onApplied(() => this.refreshLocalViews())
      .onError((...args: unknown[]) => console.error(...args))
      .subscribe([
        "SELECT * FROM game",
        "SELECT * FROM player",
        "SELECT * FROM game_admin",
      ]);

    await this.refreshLocalViews();
  }

  async subscribeGame(gameId: number | string) {
    this.lastGameId = Number(gameId);
    await this.connect();

    if (this.subscription && typeof this.subscription.unsubscribe === "function") {
      this.subscription.unsubscribe();
      this.subscription = null;
    }

    const conn = await this.connect();
    this.#installTableListeners(conn);
    this.subscription = conn
      .subscriptionBuilder()
      .onApplied(() => this.refreshLocalViews())
      .onError((...args: unknown[]) => console.error(...args))
      .subscribe([
        `SELECT * FROM game WHERE game_id = ${this.lastGameId}`,
        `SELECT * FROM cell_pool WHERE game_id = ${this.lastGameId}`,
        `SELECT * FROM player WHERE game_id = ${this.lastGameId}`,
        `SELECT * FROM player_cell WHERE game_id = ${this.lastGameId}`,
        `SELECT * FROM game_admin WHERE game_id = ${this.lastGameId}`,
      ]);

    await this.refreshLocalViews();
  }

  async #callReducer(candidates: string[], args: Record<string, unknown>) {
    await this.connect();
    const reducers = this.connection?.reducers as Record<string, ((payload: Record<string, unknown>) => Promise<void>) | undefined> | undefined;
    if (!reducers) throw new Error("Reducers are unavailable on the active connection");

    for (const name of candidates) {
      if (typeof reducers[name] === "function") {
        await (reducers[name] as (payload: Record<string, unknown>) => Promise<void>)(args);
        await new Promise((resolve) => setTimeout(resolve, 30));
        await this.refreshLocalViews();
        return;
      }
    }
    throw new Error(`Reducer not found in bindings: ${candidates.join(", ")}`);
  }

  async createGame(gameId: number, name: string, boardSize: number, initialCells: string[]) {
    return this.#callReducer(["createGame", "create_game"], {
      gameId: BigInt(gameId),
      name,
      boardSize: Number(boardSize),
      initialCells,
    });
  }

  async joinGame(gameId: number, name: string) {
    return this.#callReducer(["joinGame", "join_game"], {
      gameId: BigInt(gameId),
      name,
    });
  }

  async editCell(gameId: number, cellId: number, content: string) {
    return this.#callReducer(["editCell", "edit_cell"], {
      gameId: BigInt(gameId),
      cellId: BigInt(cellId),
      content,
    });
  }

  async addCell(gameId: number, content: string) {
    return this.#callReducer(["addCell", "add_cell"], {
      gameId: BigInt(gameId),
      content,
    });
  }

  async deleteCell(gameId: number, cellId: number) {
    return this.#callReducer(["deleteCell", "delete_cell"], {
      gameId: BigInt(gameId),
      cellId: BigInt(cellId),
    });
  }

  async toggleCheck(cellId: number) {
    return this.#callReducer(["toggleCheck", "toggle_check"], {
      cellId: BigInt(cellId),
    });
  }

  async leaveGame(gameId: number) {
    return this.#callReducer(["leaveGame", "leave_game"], { gameId: BigInt(gameId) });
  }

  async updateGameName(gameId: number, name: string) {
    return this.#callReducer(["updateGameName", "update_game_name"], {
      gameId: BigInt(gameId),
      name,
    });
  }

  async setPlayerAdmin(gameId: number, playerId: number, isAdminFlag: boolean) {
    return this.#callReducer(["setPlayerAdmin", "set_player_admin"], {
      gameId: BigInt(gameId),
      playerId: BigInt(playerId),
      isAdminFlag,
    });
  }
}

export const spacetime = new SpacetimeService();
