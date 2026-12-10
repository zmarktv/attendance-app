/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './*.html',
    './js/*.js',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Prompt', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#FFFBEB',
          100: '#FEF3C7',
          200: '#FDE68A',
          400: '#FCC72C',
          500: '#F4B400',
          600: '#F4B400',
          700: '#D99E00',
          primary: '#F4B400',
          secondary: '#FCC72C',
          soft: '#FFFBEB',
          surface: '#F8F9FA',
          ink: '#222222',
          sub: '#333333',
          muted: '#666666',
          divider: '#E5E7EB',
          accent: '#A6A6A6',
        },
      },
    },
  },
  plugins: [],
};
