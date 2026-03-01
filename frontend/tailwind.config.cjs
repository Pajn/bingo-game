/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{svelte,js,ts}"],
  theme: {
    extend: {
      borderRadius: {
        soft: "1.25rem",
      },
      boxShadow: {
        soft: "0 10px 30px rgba(0, 0, 0, 0.12)",
      },
      transitionTimingFunction: {
        bouncey: "cubic-bezier(0.2, 0.8, 0.2, 1.25)",
      },
      colors: {
        sugar: "var(--color-sugar)",
        mint: "var(--color-mint)",
        peach: "var(--color-peach)",
        text: "var(--color-text)",
        panel: "var(--color-panel)",
        panelAlt: "var(--color-panel-alt)",
      },
    },
  },
  plugins: [],
};
