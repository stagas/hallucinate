const icons = new Map<string, string>([
  ['👤', 'user'],
  ['👕', 't-shirt'],
  ['👔', 'shirt-folded'],
  ['👖', 'pants'],
  ['👟', 'sneaker'],
  ['🧢', 'baseball-cap'],
  ['💎', 'diamond'],
  ['⚙', 'gear'],
  ['♂', 'gender-male'],
  ['♀', 'gender-female'],
  ['👓', 'eyeglasses'],
  ['📿', 'lifebuoy'],
  ['◯', 'circle'],
  ['▰', 'rectangle'],
  ['🎒', 'backpack'],
  ['🐕', 'dog'],
  ['👶', 'baby'],
  ['✂', 'scissors'],
  ['☺', 'smiley'],
  ['✦', 'sparkle'],
  ['◈', 'diamond'],
  ['⌕', 'magnifying-glass-plus'],
  ['⇄', 'arrows-left-right'],
  ['↶', 'arrow-u-up-left'],
  ['↺', 'arrow-counter-clockwise'],
  ['✓', 'check'],
  ['＋', 'plus'],
  ['⊘', 'prohibit'],
  ['←', 'arrow-left'],
  ['→', 'arrow-right'],
  ['↑', 'arrow-up'],
  ['↓', 'arrow-down'],
  ['↔', 'arrows-horizontal'],
  ['🗑', 'trash']
])

// Package the SVG artwork with the designer. Masks can be blocked or delayed
// independently of the page, particularly on mobile or in a filtered browser.
const sources = import.meta.glob<string>('./icons/*.svg', { eager: true, query: '?raw', import: 'default' })
const templates = new Map<string, SVGSVGElement>()

export function phosphorIcon(glyph: string): Node {
  const name = icons.get(glyph)
  if (!name) return document.createTextNode(glyph)
  let icon = templates.get(name)
  if (!icon) {
    const source = sources[`./icons/${name}.svg`]
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
    const svg = parsed.querySelector('svg')
    if (!svg) throw new Error('Invalid icon ' + name)
    icon = document.importNode(svg, true)
    icon.classList.add('phosphor-icon')
    icon.setAttribute('aria-hidden', 'true')
    templates.set(name, icon)
  }
  return icon.cloneNode(true)
}
