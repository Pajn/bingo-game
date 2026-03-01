<script lang="ts">
  import Router, { location } from "svelte-spa-router";
  import HomePage from "./routes/HomePage.svelte";
  import GamePage from "./routes/GamePage.svelte";
  import AdminPage from "./routes/AdminPage.svelte";
  import NotFoundPage from "./routes/NotFoundPage.svelte";
  import { consumeTransferSecret } from "./lib/session";

  consumeTransferSecret();

  const routes = {
    "/": HomePage,
    "/game/:id": GamePage,
    "/admin/:id": AdminPage,
    "*": NotFoundPage,
  };

  $: showHeader = $location !== "/";
</script>

<main class="mx-auto min-h-screen max-w-[1500px] p-3 sm:p-4 md:p-8">
  {#if showHeader}
    <header class="mb-4">
      <a class="text-3xl font-black no-underline hover:underline" href="#/">Bingo Bloom</a>
    </header>
  {/if}
  <Router {routes} />
</main>
