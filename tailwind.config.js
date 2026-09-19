/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        gold: {
          50: '#fdf9e8',
          100: '#faf0c4',
          200: '#f5e088',
          300: '#f0cc4c',
          400: '#edb820',
          500: '#d4a017',
          600: '#b8860c',
          700: '#94680a',
          800: '#6b4d08',
          900: '#4a3505',
        },
        ink: {
          50: '#f6f6f7',
          100: '#e2e2e5',
          200: '#c4c4ca',
          300: '#9e9ea8',
          400: '#74747f',
          500: '#52525b',
          600: '#3f3f46',
          700: '#2a2a30',
          800: '#1a1a20',
          850: '#141418',
          900: '#0e0e12',
          950: '#08080b',
        },
      },
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        display: ['Archivo', 'sans-serif'],
      },
      animation: {
        'fade-in': 'fadeIn 0.4s ease-out',
        'slide-up': 'slideUp 0.5s ease-out',
        'pulse-gold': 'pulseGold 2s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        slideUp: {
          from: { opacity: '0', transform: 'translateY(20px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        pulseGold: {
          '0%, 100%': { boxShadow: '0 0 20px rgba(237, 184, 32, 0.1)' },
          '50%': { boxShadow: '0 0 30px rgba(237, 184, 32, 0.3)' },
        },
      },
    },
  },
  plugins: [],
};
