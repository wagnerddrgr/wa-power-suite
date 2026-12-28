/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./src/**/*.{html,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        wa: {
          green: '#00a884',
          'green-dark': '#008069',
          'green-light': '#d9fdd3',
          teal: '#025144',
          bg: '#f0f2f5',
          panel: '#111b21',
          card: '#202c33',
          border: '#2a3942'
        }
      }
    }
  },
  plugins: []
};
