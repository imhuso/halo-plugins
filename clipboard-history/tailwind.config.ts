import type { Config } from "tailwindcss";

export default {
  content: ["./src/view/**/*.{ts,tsx,html}"],
  theme: {
    extend: {
      colors: {
        halo: {
          bg: "var(--bg)",
          fill: "var(--fill)",
          fillSoft: "var(--fill-soft)",
          fillStrong: "var(--fill-strong)",
          text: "var(--text)",
          muted: "var(--muted)",
          line: "var(--line)",
          accent: "var(--accent)",
          onAccent: "var(--on-accent)",
        },
      },
      borderRadius: {
        halo: "var(--radius-row)",
      },
      boxShadow: {
        halo: "0 18px 50px var(--shadow)",
        "halo-soft": "0 8px 20px var(--shadow-soft)",
      },
      fontFamily: {
        ui: "var(--font)",
        mono: "var(--mono)",
      },
    },
  },
  plugins: [],
} satisfies Config;
