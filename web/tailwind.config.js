/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#06140F',
        'bg-elevated': '#091C14',
        panel: '#0E241B',
        'panel-raised': '#103B2B',
        border: '#1F4A38',
        text: '#EAF2ED',
        'text-muted': '#A8BFB3',
        'text-subtle': '#759386',
        lime: '#C7FF00',
        safe: '#2EE88A',
        warning: '#F59E0B',
        danger: '#FF2A4B',
        info: '#38BDF8',
        disabled: '#53665C',
      },
      fontFamily: {
        display: ['"Bebas Neue"', 'Arial', 'sans-serif'],
        heading: ['"Barlow Condensed"', 'Arial', 'sans-serif'],
        sans: ['"Barlow"', 'Arial', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      borderRadius: {
        panel: '10px',
      },
    },
  },
  plugins: [],
};
