// The anavaya theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in anavaya.settings.json and the generated anavaya.settings.ts;
// change them with `astryx experimental theme editor set anavaya ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {anavayaSettings} from './anavaya.settings';

export const anavayaTheme = defineTheme({
  extends: anavayaSettings,
  name: 'anavaya',
  typography: {
    body: {
      family: 'Inter',
      fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    },
    heading: {
      family: 'Inter',
      fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    },
  },
  components: {
    'button': {
      'variant:primary': {
        ':hover:not(:disabled,[aria-disabled="true"])': {
          backgroundColor: 'var(--anv-gold-hover)',
        },
      },
    },
    'card': {
      base: {
        borderRadius: 'var(--radius-container)',
        borderStyle: 'solid',
        borderWidth: '1px',
        borderColor: 'var(--color-border)',
      },
    },
  },
  tokens: {
    '--color-background-body': ['#F7F6F2', '#131210'],
    '--color-background-surface': ['#FFFFFF', '#191714'],
    '--color-background-card': ['#FFFFFF', '#1D1B17'],
    '--color-background-popover': ['#FFFFFF', '#201D19'],
    '--color-background-muted': ['#F1EFEA', '#26231E'],
    '--color-accent': ['#956B25', '#CFA248'],
    '--color-accent-muted': ['#F0E6D2', '#352A16'],
    '--color-on-accent': ['#FFFFFF', '#14120F'],
    '--color-text-accent': ['#80591B', '#E2BA68'],
    '--color-icon-accent': ['#80591B', '#E2BA68'],
    '--color-text-primary': ['#202124', '#F3F1EC'],
    '--color-text-secondary': ['#6B6B70', '#A39E96'],
    '--color-icon-primary': ['#202124', '#F3F1EC'],
    '--color-icon-secondary': ['#6B6B70', '#A39E96'],
    '--color-border': ['#E5E1D9', '#312D27'],
    '--color-border-emphasized': ['#D5CFC4', '#464038'],
    '--color-skeleton': ['#E5E1D9', '#332F29'],
    '--color-error': ['#B42332', '#E55B66'],
    '--color-text-error': ['#B42332', '#FFA8AE'],
    '--color-icon-error': ['#B42332', '#FFA8AE'],
    '--color-error-muted': ['#F9E6E8', '#4A1E24'],
    '--color-on-error-muted': ['#8B1A26', '#FFD0D4'],
    '--color-warning': ['#B7791F', '#E0A143'],
    '--color-text-warning': ['#8E5B13', '#F3C77A'],
    '--color-icon-warning': ['#B7791F', '#F3C77A'],
    '--color-warning-muted': ['#FBF2DF', '#3D2E15'],
    '--color-on-warning-muted': ['#73470B', '#FDE0AA'],
    '--color-success': ['#287A50', '#4EA979'],
    '--color-text-success': ['#287A50', '#86D4A9'],
    '--color-icon-success': ['#287A50', '#86D4A9'],
    '--color-success-muted': ['#E6F4EC', '#183424'],
    '--color-on-success-muted': ['#1D5C3B', '#B8E8CE'],
    '--text-heading-1-size': '28px',
    '--text-heading-1-weight': '600',
    '--text-heading-1-leading': '1.25',
    '--text-heading-2-size': '24px',
    '--text-heading-2-weight': '600',
    '--text-heading-2-leading': '1.3',
    '--text-heading-3-size': '20px',
    '--text-heading-3-weight': '600',
    '--text-heading-3-leading': '1.35',
    '--text-heading-4-size': '16px',
    '--text-heading-4-weight': '600',
    '--text-heading-4-leading': '1.4',
    '--text-heading-5-size': '14px',
    '--text-heading-5-weight': '600',
    '--text-heading-5-leading': '1.45',
    '--text-body-size': '14px',
    '--text-body-weight': '400',
    '--text-body-leading': '1.65',
    '--text-label-size': '13.5px',
    '--text-label-weight': '500',
    '--text-supporting-size': '12px',
    '--text-supporting-weight': '400',
    '--radius-inner': '6px',
    '--radius-element': '8px',
    '--radius-container': '12px',
    '--size-element-sm': '32px',
    '--size-element-md': '36px',
    '--size-element-lg': '40px',
    '--duration-fast': '150ms',
    '--duration-medium': '200ms',
  },
  adaptations: {
    rules: [
      {
        when: { pointer: 'coarse', width: { below: 'lg' } },
        value: {
          tokens: {
            '--text-body-weight': '400',
            '--text-label-weight': '500',
            '--text-supporting-weight': '400',
          },
        },
      },
    ],
  },
  localTokens: {
    '--anv-gold-hover': ['#80591B', '#E0B55E'],
    '--anv-font-serif': '"Source Serif 4", Georgia, "Times New Roman", serif',
    '--anv-scrollbar-thumb': ['#D2CCC0', '#413B33'],
    '--anv-scrollbar-thumb-hover': ['#B6AEA0', '#595147'],
  },
});
