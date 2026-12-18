/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Circular is already installed on the Car Thing (it is Spotify's own UI font).
      fontFamily: {
        sans: ['"Circular Sp UI v3 T"', "Geist", '"Segoe UI"', "sans-serif"],
      },
      colors: {
        ink: "#0c0e12", // background
        line: "#23272f", // thin dividers
        mute: "#8b939e", // secondary text
        live: "#4ade80", // games in progress
        card: "#1d222c", // rounded cards and the dark part of the game card
        soft: "#b4bbc7", // secondary text on a card
        pale: "#d5d9e2", // the same where it is larger, on the full screen and on game cards
      },
    },
  },
  plugins: [],
}

