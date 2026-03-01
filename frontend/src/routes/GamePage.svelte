<script lang="ts">
  import { onMount } from "svelte";
  import { scale, slide } from "svelte/transition";
  import Leaderboard from "../components/Leaderboard.svelte";
  import { buildTransferUrl, getDisplayName, setDisplayName } from "../lib/session";
  import { cellPool, currentIdentity, gameAdmins, games, playerCells, players } from "../lib/store";
  import { spacetime } from "../lib/spacetime";
  import type { LeaderboardEntry, PlayerCellRow } from "../lib/types";

  export let params: { id: string };
  const gameId = Number(params.id);

  let copied = false;
  let error = "";
  let joinName = "";
  let joining = false;
  let selectedIdentity = "";

  function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  $: poolById = new Map($cellPool.map((cell) => [cell.cell_id, cell]));
  $: game = $games.find((g) => Number(g.game_id) === gameId);
  $: adminSet = new Set($gameAdmins.filter((ga) => Number(ga.game_id) === gameId).map((ga) => ga.identity));
  $: myPlayer = $players.find((p) => p.identity === $currentIdentity && Number(p.game_id) === gameId) ?? null;
  $: gamePlayers = $players.filter((p) => Number(p.game_id) === gameId);
  $: selectedIdentity = selectedIdentity || myPlayer?.identity || "";
  $: selectedPlayer = gamePlayers.find((p) => p.identity === selectedIdentity) ?? null;
  $: board = $playerCells
    .filter((row) => row.player_identity === selectedIdentity && Number(row.game_id) === gameId)
    .sort((a, b) => a.slot_index - b.slot_index);
  $: boardSize = Number(game?.board_size || Math.sqrt(board.length) || 1);
  $: resolvedBoard = board.map((entry) => ({
    ...entry,
    content: poolById.get(entry.cell_id)?.content ?? "Missing cell",
  }));
  $: playerScores = gamePlayers
    .filter((p) => p.is_active)
    .map((p) => ({
      identity: p.identity,
      name: p.name,
      score: $playerCells.filter(
        (pc) => pc.player_identity === p.identity && Number(pc.game_id) === gameId && pc.is_checked,
      ).length,
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)) as LeaderboardEntry[];
  $: canToggle = selectedIdentity === $currentIdentity && !!myPlayer?.is_active;
  $: canOpenAdmin = !!game && (String(game.creator_identity) === String($currentIdentity) || adminSet.has(String($currentIdentity)));

  onMount(async () => {
    try {
      joinName = getDisplayName();
      await spacetime.subscribeGame(gameId);
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  });

  async function toggle(cellId: number) {
    try {
      await spacetime.toggleCheck(cellId);
    } catch (err: unknown) {
      error = errorMessage(err);
    }
  }

  async function leave() {
    await spacetime.leaveGame(gameId);
    window.location.hash = "/";
  }

  async function joinCurrentGame() {
    error = "";
    joining = true;
    try {
      const trimmed = joinName.trim();
      if (!trimmed) {
        throw new Error("Please enter a name to join this game.");
      }
      await spacetime.joinGame(gameId, trimmed);
      setDisplayName(trimmed);
      await spacetime.subscribeGame(gameId);
      joinName = "";
    } catch (err: unknown) {
      error = errorMessage(err);
    } finally {
      joining = false;
    }
  }

  async function transferSession() {
    const url = buildTransferUrl();
    if (!url) {
      error = "No identity secret is available yet.";
      return;
    }
    await navigator.clipboard.writeText(url);
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }
</script>

<div class="grid gap-4 lg:grid-cols-[1.4fr_0.8fr]">
  <section class="panel">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-black">{game?.name ?? `Game #${gameId}`}</h1>
        <p class="opacity-70">Viewing: {selectedPlayer?.name ?? "Unknown"}</p>
      </div>
      <div class="mobile-actions flex gap-2">
        <button class="soft-button" on:click={transferSession}>{copied ? "Copied!" : "Transfer Session"}</button>
        <button class="soft-button" on:click={leave}>Leave</button>
      </div>
    </div>

    {#if error}
      <p class="mb-3 rounded-soft bg-peach p-3 text-black">{error}</p>
    {/if}

    {#if !myPlayer}
      <div class="rounded-soft bg-panelAlt p-4">
        <p class="mb-3 font-semibold">You are not in this game yet.</p>
        <label class="mb-2 block text-sm font-semibold" for="join-name">Enter name</label>
        <input
          id="join-name"
          class="mb-3 w-full rounded-soft border-0 bg-panel p-3"
          style="color: var(--color-text)"
          bind:value={joinName}
          maxlength="30"
          placeholder="Your name"
        />
        <button class="soft-button" on:click={joinCurrentGame} disabled={joining}>
          {joining ? "Joining..." : "Join Game"}
        </button>
      </div>
    {:else}
      <div class="game-grid grid gap-3" style={`grid-template-columns: repeat(${boardSize || 1}, minmax(0, 1fr));`}>
        {#each resolvedBoard as tile (tile.slot_index)}
          <button
            class="game-cell min-h-28 rounded-soft border-0 bg-panelAlt p-3 text-left transition-all duration-200 ease-bouncey"
            class:cell-checked={tile.is_checked}
            on:click={() => canToggle && toggle(tile.cell_id)}
            disabled={!canToggle}
            in:scale={{ duration: 180 }}
            out:scale={{ duration: 120 }}
          >
            <span class="font-semibold">{tile.content}</span>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  {#if myPlayer}
    <div in:slide={{ duration: 220 }}>
      <Leaderboard
        entries={playerScores}
        selectedIdentity={selectedIdentity}
        onSelect={(identity) => (selectedIdentity = identity)}
      />
      {#if canOpenAdmin}
        <div class="mt-4 panel">
          <a class="font-bold underline" href={`#/${"admin"}/${gameId}`}>Open Admin</a>
        </div>
      {/if}
    </div>
  {/if}
</div>
