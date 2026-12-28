/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0b1b32',
        navy: '#102541',
        air: '#1d75d3',
        cyan: '#36b4d8',
        mist: '#f3f6fa',
      },
      fontFamily: {
        sans: ['DM Sans', 'sans-serif'],
        display: ['Manrope', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 12px 40px rgba(15, 35, 64, 0.07)',
      },
    },
  },
  plugins: [],
};
