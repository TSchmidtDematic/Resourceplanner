import plugin from 'tailwindcss/plugin'
import colors from 'tailwindcss/colors'

// Skala um Dematic Process Blue (#0093D0 = 500). 600 ist so weit abgedunkelt,
// dass weiße Schrift darauf WCAG AA erfüllt (4,8:1), 900 ist Dematic Dark Blue.
const dematicBlue = {
  50:  '#e6f5fb',
  100: '#c2e8f6',
  200: '#8fd5ef',
  300: '#55bfe6',
  400: '#22a9dc',
  500: '#0093d0',
  600: '#007aad',
  700: '#006a96',
  800: '#005577',
  900: '#143e51',
  950: '#0b2733',
}

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Dematic Corporate Design (Sample Slides, "Basic color scheme").
      // Statt hunderte Klassen umzuschreiben, werden die Paletten ersetzt, die
      // die Oberfläche bereits nutzt: `blue` wird zu Dematic Process Blue,
      // `gray` zu neutralem Grau (Dematic-Grautöne haben keinen Blaustich).
      colors: {
        gray: colors.neutral,
        blue: dematicBlue,
        primary: dematicBlue,
        dematic: {
          gold: '#FFB517',       // zentrale Markenfarbe, immer mit schwarzer Schrift
          'gold-dark': '#E6A000',
          blue: '#0093D0',       // Process Blue
          'dark-blue': '#143E51',
          red: '#A50104',
          green: '#8EA604',
          purple: '#6C1C79',
        },
      },
      fontFamily: {
        sans: ['Arial', 'Helvetica', 'sans-serif'],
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
