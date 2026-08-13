import plugin from 'tailwindcss/plugin'

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          50:  '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          800: '#1e40af',
          900: '#1e3a8a',
        },
      },
    },
  },
  plugins: [
    // Dritte Theme-Variante neben Tailwinds eingebautem `dark:` — greift, wenn
    // <html data-theme="hc"> gesetzt ist (siehe ThemeContext.tsx)
    plugin(({ addVariant }) => {
      addVariant('hc', ':where([data-theme="hc"]) &')
    }),
  ],
}
