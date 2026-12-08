import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"JetBrains Mono"', 'monospace'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      letterSpacing: { brutal: '-0.02em' },
      boxShadow: {
        'brutal-orange': '4px 4px 0px #FF5500',
        'brutal-black': '4px 4px 0px #000000',
      },
      borderRadius: { none: '0px' },
    },
  },
  plugins: [],
} satisfies Config;
