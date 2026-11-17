/** @type {import('tailwindcss').Config} */
module.exports = {
    darkMode: ["class"],
    content: ["./index.html", "./master.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
  	extend: {
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		},
  		colors: {
  			/*
  			 * The neutral palette is routed through CSS variables so a theme
  			 * (light / dark / day brightness) can change it in one place — see
  			 * the `:root` and `.dark` blocks in src/index.css. Semantic colours
  			 * (red, amber, emerald, …) stay literal: they carry meaning and
  			 * must not be re-tinted.
  			 *
  			 * `surface` is the themed replacement for a literal `bg-white`.
  			 */
  			/*
  			 * Themed grid line for the schedule matrix and other table grids.
  			 * Kept apart from `slate-100/200` because it must stay visible while the
  			 * surface brightness changes (see `--cf-grid-line` in src/index.css).
  			 */
  			grid: 'hsl(var(--cf-grid-line) / <alpha-value>)',
  			surface: 'hsl(var(--cf-surface) / <alpha-value>)',
  			slate: {
  				'50': 'hsl(var(--cf-slate-50) / <alpha-value>)',
  				'100': 'hsl(var(--cf-slate-100) / <alpha-value>)',
  				'200': 'hsl(var(--cf-slate-200) / <alpha-value>)',
  				'300': 'hsl(var(--cf-slate-300) / <alpha-value>)',
  				'400': 'hsl(var(--cf-slate-400) / <alpha-value>)',
  				'500': 'hsl(var(--cf-slate-500) / <alpha-value>)',
  				'600': 'hsl(var(--cf-slate-600) / <alpha-value>)',
  				'700': 'hsl(var(--cf-slate-700) / <alpha-value>)',
  				'800': 'hsl(var(--cf-slate-800) / <alpha-value>)',
  				'900': 'hsl(var(--cf-slate-900) / <alpha-value>)',
  				'950': 'hsl(var(--cf-slate-950) / <alpha-value>)'
  			},
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			},
  			sidebar: {
  				DEFAULT: 'hsl(var(--sidebar-background))',
  				foreground: 'hsl(var(--sidebar-foreground))',
  				primary: 'hsl(var(--sidebar-primary))',
  				'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
  				accent: 'hsl(var(--sidebar-accent))',
  				'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
  				border: 'hsl(var(--sidebar-border))',
  				ring: 'hsl(var(--sidebar-ring))'
  			}
  		},
  		keyframes: {
  			'accordion-down': {
  				from: {
  					height: '0'
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: '0'
  				}
  			}
  		},
  		animation: {
  			'accordion-down': 'accordion-down 0.2s ease-out',
  			'accordion-up': 'accordion-up 0.2s ease-out'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate")],
}