<script lang="ts">
  import { onMount } from "svelte";
  import { fly } from "svelte/transition";
  import { cellPool, currentIdentity, gameAdmins, games, players } from "../lib/store";
  import { spacetime } from "../lib/spacetime";
  import type { CellPoolRow } from "../lib/types";

  export let params: { id: string };
  const gameId = Number(params.id);

  let draftByCell: Record<number, string> = {};
  let gameNameDraft = "";
  let error = "";
  let notice = "";

  function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  $: game = $games.find((g) => Number(g.game_id) === gameId);
  $: gameNameDraft = game?.name ?? gameNameDraft;
  $: cells = $cellPool.filter((c) => Number(c.game_id) === gameId);
  $: gamePlayers = $players.filter((p) => Number(p.game_id) === gameId);
  $: adminSet = new Set(
    $gameAdmins.filter((ga) => Number(ga.game_id) === gameId).map((ga) => ga.identity),
  );
  $: isCreator = !!game && String(game.creator_identity) === String($currentIdentity);
  $: isAdmin = isCreator || adminSet.has(String($currentIdentity));

  onMount(async () => {
    try {
      await spacetime.subscribeGame(gameId);
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  });

  async function saveCell(cell: CellPoolRow) {
    error = "";
    notice = "";
    try {
      const value = (draftByCell[cell.cell_id] ?? cell.content).trim();
      await spacetime.editCell(gameId, cell.cell_id, value);
      notice = "Cell updated";
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  }

  async function removeCell(cell: CellPoolRow) {
    error = "";
    notice = "";
    try {
      await spacetime.deleteCell(gameId, cell.cell_id);
      notice = "Cell deleted";
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  }

  async function saveGameName() {
    error = "";
    notice = "";
    try {
      await spacetime.updateGameName(gameId, gameNameDraft.trim());
      notice = "Game name updated";
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  }

  async function toggleAdmin(playerId: number, makeAdmin: boolean) {
    error = "";
    notice = "";
    try {
      await spacetime.setPlayerAdmin(gameId, playerId, makeAdmin);
      notice = makeAdmin ? "Admin granted" : "Admin removed";
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  }
</script>

<section class="panel" in:fly={{ y: 18, duration: 220 }}>
  <div class="mb-4 flex items-center justify-between">
    <h1 class="text-2xl font-black">Admin: {game?.name ?? `#${gameId}`}</h1>
    <a class="soft-button" href={`#/${"game"}/${gameId}`}>Player View</a>
  </div>

  {#if error}
    <p class="mb-3 rounded-soft bg-peach p-3 text-black">{error}</p>
  {/if}
  {#if notice}
    <p class="mb-3 rounded-soft bg-mint p-3 text-black">{notice}</p>
  {/if}

  {#if !isAdmin}
    <p class="rounded-soft bg-panelAlt p-4 font-semibold">Only game admins can edit this pool.</p>
  {:else}
    <div class="mb-4 rounded-soft bg-panelAlt p-3">
      <label class="mb-2 block text-sm font-bold" for="game-name-admin">Game Name</label>
      <div class="mobile-actions flex gap-2">
        <input
          id="game-name-admin"
          class="w-full rounded-soft border-0 bg-panel p-3"
          style="color: var(--color-text)"
          bind:value={gameNameDraft}
          maxlength="60"
        />
        <button class="soft-button" on:click={saveGameName}>Save</button>
      </div>
    </div>

    <div class="mb-4 rounded-soft bg-panelAlt p-3">
      <h2 class="mb-2 text-lg font-extrabold">Admins</h2>
      <ul class="space-y-2">
        {#each gamePlayers as p (p.player_id)}
          <li class="flex items-center justify-between rounded-soft bg-panel p-2">
            <div>
              <p class="font-semibold">{p.name}</p>
              <p class="text-xs opacity-70">{p.identity}</p>
            </div>
            <div class="flex items-center gap-2">
              {#if game && p.identity === game.creator_identity}
                <span class="soft-accent rounded-soft px-2 py-1 text-xs font-bold">Creator</span>
              {:else}
                <button
                  class="soft-button"
                  on:click={() => toggleAdmin(p.player_id, !adminSet.has(p.identity))}
                >
                  {adminSet.has(p.identity) ? "Remove Admin" : "Make Admin"}
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </div>

    {#if cells.length === 0}
    <p class="rounded-soft bg-panelAlt p-4 font-semibold">No cells found in this game.</p>
    {:else}
    <ul class="space-y-3">
      {#each cells as cell (cell.cell_id)}
        <li class="rounded-soft bg-panelAlt p-3">
          <label class="mb-1 block text-sm font-bold" for={`cell-${cell.cell_id}`}>Cell #{cell.cell_id}</label>
          <input
            id={`cell-${cell.cell_id}`}
            class="mb-2 w-full rounded-soft border-0 bg-panel p-3"
            style="color: var(--color-text)"
            bind:value={draftByCell[cell.cell_id]}
            placeholder={cell.content}
          />
          <div class="mobile-actions flex gap-2">
            <button class="soft-button" on:click={() => saveCell(cell)}>Save</button>
            <button class="soft-button" on:click={() => removeCell(cell)}>Delete</button>
          </div>
        </li>
      {/each}
    </ul>
    {/if}
  {/if}
</section>
