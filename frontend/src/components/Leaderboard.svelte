<script lang="ts">
  import type { LeaderboardEntry } from "../lib/types";

  export let entries: LeaderboardEntry[] = [];
  export let selectedIdentity = "";
  export let onSelect: (identity: string) => void = () => {};
</script>

<section class="panel">
  <h2 class="mb-3 text-xl font-extrabold">Leaderboard</h2>
  {#if entries.length === 0}
    <p class="opacity-70">No active players yet.</p>
  {:else}
    <ul class="space-y-2">
      {#each entries as entry, i}
        <li>
          <button
            class="flex w-full items-center justify-between rounded-soft bg-panelAlt px-3 py-2 text-left"
            class:soft-accent={selectedIdentity === entry.identity}
            on:click={() => onSelect(entry.identity)}
          >
          <span class="font-semibold">{i + 1}. {entry.name}</span>
          <span class="soft-accent rounded-full px-3 py-1 text-sm font-bold">{entry.score}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
