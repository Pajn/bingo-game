<script lang="ts">
  import { onMount } from "svelte";
  import { fly, scale } from "svelte/transition";
  import { getDisplayName, setDisplayName } from "../lib/session";
  import { connectionError, connectionState, currentIdentity, games, players } from "../lib/store";
  import { spacetime } from "../lib/spacetime";

  let boardSize = 5;
  let name = "";
  let gameToJoin = "";
  let cellsText = "";
  let loading = false;
  let error = "";
  let status = "";
  let gameName = "";

  $: sessions = $players
    .filter((p) => p.identity === $currentIdentity)
    .map((p) => ({
      ...p,
      gameName: $games.find((g) => g.game_id === p.game_id)?.name ?? `Game #${p.game_id}`,
    }))
    .sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.gameName.localeCompare(b.gameName));

  function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  function parseCells(raw: string): string[] {
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function requiredCells(size: number): number {
    return size * size;
  }

  async function onCreate() {
    error = "";
    status = "Creating game...";
    loading = true;
    try {
      const trimmedName = name.trim();
      const size = Number(boardSize);
      const cells = parseCells(cellsText);
      const needed = requiredCells(size);

      if (!trimmedName) {
        throw new Error("Please enter a display name.");
      }
      if (!Number.isInteger(size) || size < 2 || size > 8) {
        throw new Error("Board size must be an integer between 2 and 8.");
      }
      if (cells.length < needed) {
        throw new Error(`Need at least ${needed} non-empty cells for a ${size}x${size} board.`);
      }

      const gameId = Date.now();
      const finalGameName = gameName.trim() || `${trimmedName}'s game`;
      await spacetime.createGame(gameId, finalGameName, size, cells);
      await spacetime.joinGame(gameId, trimmedName);
      setDisplayName(trimmedName);
      await spacetime.subscribeGame(gameId);
      window.location.hash = `/admin/${gameId}`;
    } catch (err: unknown) {
      error = errorMessage(err);
      status = "";
    } finally {
      loading = false;
    }
  }

  async function onJoin() {
    error = "";
    status = "Joining game...";
    loading = true;
    try {
      const trimmedName = name.trim();
      const id = Number(gameToJoin);
      if (!trimmedName) {
        throw new Error("Please enter a display name.");
      }
      if (!Number.isFinite(id) || id <= 0) {
        throw new Error("Game ID must be a positive number.");
      }

      await spacetime.joinGame(id, trimmedName);
      setDisplayName(trimmedName);
      await spacetime.subscribeGame(id);
      window.location.hash = `/game/${id}`;
    } catch (err: unknown) {
      error = errorMessage(err);
      status = "";
    } finally {
      loading = false;
    }
  }

  onMount(async () => {
    try {
      name = getDisplayName();
      await spacetime.connect();
      await spacetime.subscribeHome();
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  });

  async function leaveFromHome(gameId: number) {
    error = "";
    status = "Leaving session...";
    loading = true;
    try {
      await spacetime.leaveGame(gameId);
      await spacetime.subscribeHome();
      status = "";
    } catch (err: unknown) {
      error = errorMessage(err);
      status = "";
    } finally {
      loading = false;
    }
  }
</script>

<div class="grid gap-4 md:grid-cols-2">
  <section class="panel" in:fly={{ y: 20, duration: 240 }}>
    <h1 class="mb-2 text-3xl font-black">Bingo Bloom</h1>
    <p class="mb-5 opacity-80">Create a persistent bingo game and invite players with one link.</p>

    <label class="mb-2 block text-sm font-semibold" for="display-name">Display name</label>
    <input
      id="display-name"
      class="mb-3 w-full rounded-soft border-0 bg-panelAlt p-3"
      bind:value={name}
      placeholder="Your name"
      maxlength="30"
    />

    <div class="mb-4 rounded-soft bg-panelAlt p-3 text-sm">
      Connection: <strong>{$connectionState}</strong>
    </div>
    {#if $connectionError}
      <p class="mb-3 rounded-soft bg-peach p-3 text-sm" style="color: var(--color-text)">{$connectionError}</p>
    {/if}

    {#if error}
      <p class="mb-4 rounded-soft bg-peach p-3 text-sm" style="color: var(--color-text)">{error}</p>
    {/if}
    {#if status}
      <p class="mb-4 rounded-soft bg-mint p-3 text-sm" style="color: var(--color-text)">{status}</p>
    {/if}

    <h2 class="mb-2 text-xl font-extrabold">Join Existing Game</h2>
    <label class="mb-2 block text-sm font-semibold" for="join-game-id">Game ID</label>
    <input id="join-game-id" class="mb-3 w-full rounded-soft border-0 bg-panelAlt p-3" bind:value={gameToJoin} placeholder="123" />
    <button class="soft-button w-full" on:click={onJoin} disabled={loading}>
      {loading ? "Working..." : "Join Game"}
    </button>

    <h2 class="mb-2 mt-6 text-xl font-extrabold">Your Sessions</h2>
    {#if sessions.length === 0}
      <p class="rounded-soft bg-panelAlt p-3 text-sm opacity-80">No joined sessions yet.</p>
    {:else}
      <ul class="space-y-2">
        {#each sessions as s (s.player_id)}
          <li class="rounded-soft bg-panelAlt p-3" in:scale={{ duration: 120 }}>
            <div class="session-row flex items-center justify-between gap-2">
              <div>
                <p class="font-bold">{s.gameName}</p>
                <p class="text-xs opacity-70">#{s.game_id} · {s.is_active ? "Active" : "Inactive"}</p>
              </div>
              <div class="session-actions flex gap-2">
                <a class="soft-button" href={`#/${"game"}/${s.game_id}`}>Open</a>
                <button class="soft-button" on:click={() => leaveFromHome(s.game_id)} disabled={loading}>Leave</button>
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="panel" in:fly={{ y: 20, duration: 280, delay: 40 }}>
    <h2 class="mb-2 text-xl font-extrabold">Create Game</h2>
    <label class="mb-2 block text-sm font-semibold" for="game-name">Game Name</label>
    <input
      id="game-name"
      class="mb-3 w-full rounded-soft border-0 bg-panelAlt p-3"
      bind:value={gameName}
      placeholder="Sunday Sprint Bingo"
      maxlength="60"
    />

    <label class="mb-2 block text-sm font-semibold" for="board-size">Board Size</label>
    <input
      id="board-size"
      type="number"
      min="2"
      max="8"
      class="mb-3 w-full rounded-soft border-0 bg-panelAlt p-3"
      bind:value={boardSize}
    />

    <label class="mb-2 block text-sm font-semibold" for="cell-pool">Cell Pool (one target per line)</label>
    <textarea
      id="cell-pool"
      class="mb-3 h-56 w-full rounded-soft border-0 bg-panelAlt p-3"
      bind:value={cellsText}
      placeholder={"Drink water\nTake a stretch break\nFinish your task\n..."}
    ></textarea>
    <button class="soft-button w-full" on:click={onCreate} disabled={loading}>
      {loading ? "Working..." : "Create & Open Admin"}
    </button>
  </section>
</div>
