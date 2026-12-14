export default {
  darkMode: 'class',
  content: ['./index.html', './*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'brand-primary': '#8D1D4B',
        'brand-navy': '#0B2042',
        'brand-bg': '#F7F8FA',
        'brand-text-dark': '#0B2042',
        'brand-text-light': '#4B5563',
        'brand-accent': '#AD9040',
        'brand-magenta': '#8D1D4B',
        'brand-gold': '#AD9040',
        'brand-dark-gray': '#4B5563',
      },
    },
  },
};
