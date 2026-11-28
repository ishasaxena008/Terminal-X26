/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0B0F14",
        panel: "#111827",
        line: "#1F2937",
        accent: "#22D3EE",
        danger: "#F43F5E",
        amber: "#F59E0B",
        ok: "#10B981",
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
};
