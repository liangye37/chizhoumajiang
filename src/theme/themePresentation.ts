import {
  TABLE_THEME_NAMES,
  tableThemeIdentity,
  type TableThemeName,
} from './themeIdentity'

export type ThemeParticle = 'none' | 'dust' | 'stars' | 'confetti' | 'theme-art'
export type ThemePlayerFrame = 'jade' | 'playful' | 'wood' | 'cosmic' | 'anime'

export interface ThemePresentation {
  identity: {
    label: string
    description: string
    previewUrl: string
    colorScheme: 'dark' | 'light'
  }
  shell: {
    pageBackground: string
    ambientOverlay: string
    motif: string
    particle: ThemeParticle
  }
  palette: {
    surface: string
    panel: string
    panelElevated: string
    text: string
    textMuted: string
    border: string
    accent: string
    /** Readable emphasis on panel surfaces; accent remains the decoration/fill color. */
    accentText: string
    accentSecondary: string
    positive: string
    negative: string
    warning: string
  }
  typography: {
    headingClass: string
    numberClass: string
    actionClass: string
  }
  hud: {
    playerFrame: ThemePlayerFrame
    topBar: string
    button: string
    buttonText: string
    tooltip: string
  }
  craft: {
    panelGlass: string
    cardShadow: string
    borderSubtle: string
    borderStrong: string
    ctaBg: string
    ctaText: string
    ctaShadow: string
    badgeBg: string
    badgeBorder: string
    tileFaceBg: string
    tileSideEdge: string
    tileBackEdge: string
  }
  presentation: {
    loading: string
    opening: string
    action: string
    win: string
    settlement: string
    error: string
  }
  motion: {
    ambient: string
    activeSeat: string
    actionEnter: string
    scoreChange: string
  }
}

export function resolveThemeAssetUrl(path: string, baseUrl = import.meta.env.BASE_URL): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}${path.replace(/^\/+/, '')}`
}

function identity(name: TableThemeName, colorScheme: 'dark' | 'light'): ThemePresentation['identity'] {
  const { label, description } = tableThemeIdentity(name)
  return {
    label,
    description,
    previewUrl: resolveThemeAssetUrl(`themes/previews/v1/${name}.svg`),
    colorScheme,
  }
}

export const THEME_PRESENTATIONS = {
  jade: {
    identity: identity('jade', 'dark'),
    shell: {
      pageBackground: 'radial-gradient(circle at 50% 42%, rgba(35, 101, 72, .30), transparent 43%), repeating-linear-gradient(87deg, rgba(255,255,255,.012) 0 1px, transparent 1px 7px), #07110d',
      ambientOverlay: 'radial-gradient(circle at 50% 25%, rgba(126, 169, 139, .10), transparent 38%)',
      motif: 'faceted-jade',
      particle: 'dust',
    },
    palette: {
      surface: '#163a2c', panel: '#0a231a', panelElevated: '#123327', text: '#f8f3df',
      textMuted: '#aebdb1', border: '#b99249', accent: '#dfbd68', accentSecondary: '#79a487',
      accentText: '#dfbd68', positive: '#78c996', negative: '#f19c90', warning: '#e0a94a',
    },
    typography: { headingClass: 'theme-heading-serif', numberClass: 'theme-number-classic', actionClass: 'theme-action-seal' },
    hud: {
      playerFrame: 'jade',
      topBar: 'linear-gradient(180deg, rgba(4,14,10,.92), rgba(4,19,14,.56), transparent)',
      button: 'linear-gradient(180deg, rgba(31,71,54,.94), rgba(9,31,23,.96))',
      buttonText: '#f8f3df',
      tooltip: 'linear-gradient(155deg, rgba(18,48,36,.98), rgba(5,19,14,.99) 70%)',
    },
    craft: {
      panelGlass: 'linear-gradient(152deg, rgba(20,56,42,.92), rgba(8,28,20,.95) 68%, rgba(5,18,13,.97))',
      cardShadow: '0 22px 56px rgba(0,0,0,.52), inset 0 1px 0 rgba(235,213,152,.16)',
      borderSubtle: 'rgba(185,146,73,.34)',
      borderStrong: 'rgba(223,189,104,.78)',
      ctaBg: 'linear-gradient(155deg, #ebd184 0%, #d3a651 54%, #b68937 100%)',
      ctaText: '#0c1b13',
      ctaShadow: '0 8px 24px rgba(0,0,0,.44), inset 0 1px 0 rgba(255,248,218,.62), inset 0 -2px 0 rgba(78,51,14,.42)',
      badgeBg: 'linear-gradient(155deg, rgba(22,58,44,.9), rgba(9,29,21,.94))',
      badgeBorder: 'rgba(217,185,97,.52)',
      tileFaceBg: '#eceae0',
      tileSideEdge: '#d6dbd0',
      tileBackEdge: '#2da23d',
    },
    presentation: {
      loading: 'jade-facet', opening: 'jade-signet', action: 'jade-cut', win: 'jade-radiance',
      settlement: 'jade-ledger', error: 'jade-alert',
    },
    motion: { ambient: 'jade-glint', activeSeat: 'jade-flow', actionEnter: 'cut-in', scoreChange: 'lift-fade' },
  },
  happyMahjong: {
    identity: identity('happyMahjong', 'dark'),
    shell: {
      pageBackground: 'radial-gradient(circle at 28% 18%, rgba(255,203,83,.20), transparent 30%), radial-gradient(circle at 76% 74%, rgba(239,118,87,.16), transparent 34%), linear-gradient(145deg, #0b3540, #071d26 68%, #06151b)',
      ambientOverlay: 'repeating-linear-gradient(135deg, rgba(255,255,255,.025) 0 2px, transparent 2px 18px)',
      motif: 'rounded-confetti',
      particle: 'confetti',
    },
    palette: {
      surface: '#175566', panel: '#0e3b48', panelElevated: '#185c6c', text: '#fff9e8',
      textMuted: '#cfeae7', border: '#efc85b', accent: '#f7ca4e', accentSecondary: '#f07a5d',
      accentText: '#f7ca4e', positive: '#9ee8b8', negative: '#ffc6ba', warning: '#ffd061',
    },
    typography: { headingClass: 'theme-heading-rounded', numberClass: 'theme-number-rounded', actionClass: 'theme-action-pop' },
    hud: {
      playerFrame: 'playful',
      topBar: 'linear-gradient(180deg, rgba(6,40,49,.94), rgba(7,47,57,.62), transparent)',
      button: 'linear-gradient(180deg, #f8d35e, #e9a83f)',
      buttonText: '#163640',
      tooltip: 'linear-gradient(155deg, rgba(20,82,95,.98), rgba(7,36,45,.99) 72%)',
    },
    craft: {
      panelGlass: 'linear-gradient(150deg, rgba(25,94,110,.92), rgba(12,55,68,.95) 68%, rgba(8,41,51,.97))',
      cardShadow: '0 10px 0 rgba(240,122,93,.22), 0 24px 52px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,249,232,.22)',
      borderSubtle: 'rgba(239,200,91,.36)',
      borderStrong: 'rgba(247,202,78,.86)',
      ctaBg: 'linear-gradient(180deg, #fce078 0%, #f5be48 56%, #e29932 100%)',
      ctaText: '#13313a',
      ctaShadow: '0 6px 0 #b8663f, 0 14px 28px rgba(0,0,0,.32), inset 0 1px 0 rgba(255,253,238,.74)',
      badgeBg: 'linear-gradient(155deg, rgba(26,95,112,.92), rgba(12,56,69,.94))',
      badgeBorder: 'rgba(247,202,78,.58)',
      tileFaceBg: '#f3f1e9',
      tileSideEdge: '#d9e0dc',
      tileBackEdge: '#24895d',
    },
    presentation: {
      loading: 'happy-orbit', opening: 'happy-burst', action: 'happy-pop', win: 'happy-confetti',
      settlement: 'happy-podium', error: 'happy-alert',
    },
    motion: { ambient: 'happy-drift', activeSeat: 'happy-pulse', actionEnter: 'pop-in', scoreChange: 'bounce-fade' },
  },
  rosewood: {
    identity: identity('rosewood', 'dark'),
    shell: {
      pageBackground: 'radial-gradient(circle at 50% 34%, rgba(173,86,53,.24), transparent 42%), repeating-linear-gradient(92deg, rgba(255,218,164,.018) 0 1px, transparent 1px 9px), #1a0906',
      ambientOverlay: 'linear-gradient(115deg, transparent 20%, rgba(230,178,102,.055) 48%, transparent 72%)',
      motif: 'lacquer-grain',
      particle: 'dust',
    },
    palette: {
      surface: '#542417', panel: '#2b120c', panelElevated: '#4a2015', text: '#fff3dc',
      textMuted: '#d0bba3', border: '#c99a4c', accent: '#e0b45c', accentSecondary: '#b7523f',
      accentText: '#e0b45c', positive: '#82bf8d', negative: '#f89b8b', warning: '#efb477',
    },
    typography: { headingClass: 'theme-heading-serif', numberClass: 'theme-number-ledger', actionClass: 'theme-action-paper' },
    hud: {
      playerFrame: 'wood',
      topBar: 'linear-gradient(180deg, rgba(30,10,6,.94), rgba(57,22,13,.60), transparent)',
      button: 'linear-gradient(180deg, #74402b, #3d1c12)',
      buttonText: '#fff3dc',
      tooltip: 'linear-gradient(155deg, rgba(75,31,20,.98), rgba(32,12,8,.99) 72%)',
    },
    craft: {
      panelGlass: 'linear-gradient(150deg, rgba(84,35,23,.93), rgba(43,17,11,.96) 68%, rgba(28,10,7,.98))',
      cardShadow: '0 22px 58px rgba(14,3,1,.6), inset 0 1px 0 rgba(255,228,176,.15), inset 0 0 0 1px rgba(224,180,92,.1)',
      borderSubtle: 'rgba(201,154,76,.38)',
      borderStrong: 'rgba(232,192,94,.82)',
      ctaBg: 'linear-gradient(160deg, #9d4a33 0%, #6f2b1d 55%, #46170f 100%)',
      ctaText: '#fff4df',
      ctaShadow: '0 6px 0 #2e0f08, 0 14px 28px rgba(0,0,0,.44), inset 0 1px 0 rgba(255,226,176,.28)',
      badgeBg: 'linear-gradient(155deg, rgba(88,37,24,.92), rgba(44,17,11,.95))',
      badgeBorder: 'rgba(224,180,92,.56)',
      tileFaceBg: '#f3ece0',
      tileSideEdge: '#ded2c2',
      tileBackEdge: '#843123',
    },
    presentation: {
      loading: 'wood-lantern', opening: 'wood-ledger', action: 'wood-stamp', win: 'wood-radiance',
      settlement: 'wood-score-sheet', error: 'wood-alert',
    },
    motion: { ambient: 'wood-sheen', activeSeat: 'warm-glow', actionEnter: 'paper-cut', scoreChange: 'ink-rise' },
  },
  llm: {
    identity: identity('llm', 'dark'),
    shell: {
      pageBackground: 'radial-gradient(circle at 50% 32%, rgba(72,111,222,.26), transparent 38%), radial-gradient(circle at 82% 72%, rgba(116,82,203,.14), transparent 28%), #03081b',
      ambientOverlay: 'repeating-linear-gradient(90deg, rgba(118,217,255,.025) 0 1px, transparent 1px 32px)',
      motif: 'data-orbit',
      particle: 'stars',
    },
    palette: {
      surface: '#101d43', panel: '#081431', panelElevated: '#102451', text: '#eef4ff',
      textMuted: '#aebce2', border: '#76d9ff', accent: '#76d9ff', accentSecondary: '#9a8af0',
      accentText: '#76d9ff', positive: '#65d5b1', negative: '#ff7f93', warning: '#ffd48a',
    },
    typography: { headingClass: 'theme-heading-tech', numberClass: 'theme-number-mono', actionClass: 'theme-action-scan' },
    hud: {
      playerFrame: 'cosmic',
      topBar: 'linear-gradient(180deg, rgba(3,8,27,.96), rgba(8,20,54,.64), transparent)',
      button: 'linear-gradient(180deg, rgba(28,61,130,.96), rgba(8,24,62,.98))',
      buttonText: '#eef4ff',
      tooltip: 'linear-gradient(155deg, rgba(17,38,88,.98), rgba(5,14,42,.99) 72%)',
    },
    craft: {
      panelGlass: 'linear-gradient(150deg, rgba(18,41,94,.92), rgba(8,20,52,.96) 66%, rgba(4,11,32,.98))',
      cardShadow: '0 22px 58px rgba(1,4,16,.64), 0 0 26px rgba(79,143,255,.14), inset 0 1px 0 rgba(160,226,255,.18)',
      borderSubtle: 'rgba(118,217,255,.32)',
      borderStrong: 'rgba(118,217,255,.84)',
      ctaBg: 'linear-gradient(145deg, #2d64ce 0%, #234da8 55%, #173075 100%)',
      ctaText: '#f4f8ff',
      ctaShadow: '0 0 0 1px rgba(118,217,255,.28), 0 10px 28px rgba(37,99,235,.38), inset 0 1px 0 rgba(196,238,255,.38)',
      badgeBg: 'linear-gradient(155deg, rgba(18,42,96,.92), rgba(7,19,49,.95))',
      badgeBorder: 'rgba(118,217,255,.54)',
      tileFaceBg: '#edf1f8',
      tileSideEdge: '#cfd8e6',
      tileBackEdge: '#3155a1',
    },
    presentation: {
      loading: 'llm-scan', opening: 'llm-boot', action: 'llm-pulse', win: 'llm-supernova',
      settlement: 'llm-report', error: 'llm-alert',
    },
    motion: { ambient: 'star-drift', activeSeat: 'data-pulse', actionEnter: 'scan-in', scoreChange: 'counter-rise' },
  },
  llmAnime: {
    identity: identity('llmAnime', 'dark'),
    shell: {
      pageBackground: 'radial-gradient(circle at 28% 20%, rgba(120,216,232,.12), transparent 28%), radial-gradient(circle at 75% 70%, rgba(189,91,72,.16), transparent 34%), #0a120f',
      ambientOverlay: 'linear-gradient(125deg, transparent 12%, rgba(244,237,223,.025) 48%, transparent 74%)',
      motif: 'comic-panels',
      particle: 'theme-art',
    },
    palette: {
      surface: '#29372f', panel: '#18231e', panelElevated: '#29372f', text: '#fff8ec',
      textMuted: '#c8c4b9', border: '#9d9282', accent: '#bd5b48', accentSecondary: '#78d8e8',
      accentText: '#f2aa96', positive: '#70bf89', negative: '#ffa698', warning: '#e7b684',
    },
    typography: { headingClass: 'theme-heading-comic', numberClass: 'theme-number-comic', actionClass: 'theme-action-comic' },
    hud: {
      playerFrame: 'anime',
      topBar: 'linear-gradient(180deg, rgba(8,14,11,.96), rgba(20,31,26,.66), transparent)',
      button: 'linear-gradient(180deg, #a8493b, #88352c)',
      buttonText: '#fff8ec',
      tooltip: 'linear-gradient(155deg, rgba(36,48,41,.98), rgba(12,20,16,.99) 72%)',
    },
    craft: {
      panelGlass: 'linear-gradient(150deg, rgba(45,60,51,.95), rgba(24,35,30,.97) 70%, rgba(16,24,20,.98))',
      cardShadow: '5px 5px 0 rgba(189,91,72,.34), 0 20px 48px rgba(0,0,0,.44), inset 0 1px 0 rgba(255,248,236,.12)',
      borderSubtle: 'rgba(157,146,130,.46)',
      borderStrong: '#2d2923',
      ctaBg: 'linear-gradient(180deg, #b35242 0%, #993f34 55%, #7e3028 100%)',
      ctaText: '#fff8ec',
      ctaShadow: '4px 4px 0 rgba(45,41,35,.48), inset 0 1px 0 rgba(255,235,214,.32)',
      badgeBg: 'linear-gradient(155deg, rgba(46,61,52,.94), rgba(24,35,30,.96))',
      badgeBorder: 'rgba(199,164,91,.58)',
      tileFaceBg: '#f8f5ec',
      tileSideEdge: '#ded8c8',
      tileBackEdge: '#b5513f',
    },
    presentation: {
      loading: 'anime-panel', opening: 'anime-title-card', action: 'anime-cut-in', win: 'anime-finale',
      settlement: 'anime-storyboard', error: 'anime-alert',
    },
    motion: { ambient: 'panel-drift', activeSeat: 'ink-pulse', actionEnter: 'comic-swipe', scoreChange: 'caption-rise' },
  },
} satisfies Record<TableThemeName, ThemePresentation>

export type ThemePresentationCssVariables = Record<`--theme-${string}`, string>

export function themePresentationByName(name: string | null | undefined): ThemePresentation {
  return name && TABLE_THEME_NAMES.includes(name as TableThemeName)
    ? THEME_PRESENTATIONS[name as TableThemeName]
    : THEME_PRESENTATIONS.jade
}

export function themePresentationCssVariables(theme: ThemePresentation): ThemePresentationCssVariables {
  return {
    '--theme-page-background': theme.shell.pageBackground,
    '--theme-ambient-overlay': theme.shell.ambientOverlay,
    '--theme-surface': theme.palette.surface,
    '--theme-panel': theme.palette.panel,
    '--theme-panel-elevated': theme.palette.panelElevated,
    '--theme-text': theme.palette.text,
    '--theme-text-muted': theme.palette.textMuted,
    '--theme-border': theme.palette.border,
    '--theme-accent': theme.palette.accent,
    '--theme-accent-text': theme.palette.accentText,
    '--theme-accent-secondary': theme.palette.accentSecondary,
    '--theme-positive': theme.palette.positive,
    '--theme-negative': theme.palette.negative,
    '--theme-warning': theme.palette.warning,
    '--theme-top-bar': theme.hud.topBar,
    '--theme-button': theme.hud.button,
    '--theme-button-text': theme.hud.buttonText,
    '--theme-tooltip': theme.hud.tooltip,
    '--theme-panel-glass': theme.craft.panelGlass,
    '--theme-card-shadow': theme.craft.cardShadow,
    '--theme-border-subtle': theme.craft.borderSubtle,
    '--theme-border-strong': theme.craft.borderStrong,
    '--theme-cta-bg': theme.craft.ctaBg,
    '--theme-cta-text': theme.craft.ctaText,
    '--theme-cta-shadow': theme.craft.ctaShadow,
    '--theme-badge-bg': theme.craft.badgeBg,
    '--theme-badge-border': theme.craft.badgeBorder,
    '--theme-tile-face-bg': theme.craft.tileFaceBg,
    '--theme-tile-side-edge': theme.craft.tileSideEdge,
    '--theme-tile-back-edge': theme.craft.tileBackEdge,
  }
}
