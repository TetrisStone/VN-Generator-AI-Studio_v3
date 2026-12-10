const scale = (name) =>
  Object.fromEntries(
    [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((k) => [
      k,
      `rgb(var(--${name}-${k}) / <alpha-value>)`,
    ])
  );

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './App.tsx',
    './index.tsx',
    './components/**/*.{ts,tsx,js,jsx}',
    './utils/**/*.{ts,tsx,js,jsx}',
    './services/**/*.{ts,tsx,js,jsx}',
    './battle/**/*.{ts,tsx,js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        gray: scale('gray'),
        emerald: scale('emerald'),
        purple: scale('purple'),
        violet: scale('violet'),
        fuchsia: scale('fuchsia'),
        indigo: scale('indigo'),
        sky: scale('sky'),
        cyan: scale('cyan'),
        blue: scale('blue'),
        amber: scale('amber'),
      },
      fontFamily: {
        display: ['Cinzel', 'serif'],
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
