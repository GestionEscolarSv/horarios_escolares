import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        mined: { 50: "#eef4fb", 100: "#d5e3f4", 500: "#1f5aa6", 600: "#1a4c8c", 700: "#163f73", 900: "#0c2340" },
      },
    },
  },
  plugins: [],
} satisfies Config;
