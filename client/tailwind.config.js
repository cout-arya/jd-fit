import typography from '@tailwindcss/typography'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}"
  ],
  theme: {
    extend: {
      colors: {
        "surface": "#f9f9ff",
        "on-surface": "#191c21"
      },
      fontFamily: {
        headline: ["Manrope", "sans-serif"],
        body: ["Inter", "sans-serif"]
      },
      keyframes: {
        // `translate` instead of `transform`, which would cancel rotate-* and -translate-* classes
        float: {
          "0%, 100%": { translate: "0 0" },
          "50%": { translate: "0 -12px" }
        },
        "page-in": {
          from: { opacity: "0", translate: "0 8px" }
        }
      },
      animation: {
        float: "float 5s ease-in-out infinite",
        "page-in": "page-in 200ms ease-out"
      }
    }
  },
  plugins: [typography]
}
