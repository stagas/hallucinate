const key = 'party-adaptive-economy'

export function reduceFlashing() {
  const saved = localStorage.getItem('party-reduced')
  return saved === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : saved === 'true'
}

export function adaptiveEconomy() {
  return !new URLSearchParams(location.search).has('native') && localStorage.getItem(key) !== 'false'
}

export function saveEconomy(enabled: boolean) {
  localStorage.setItem(key, String(enabled))
}

export function renderRatio(economy: boolean, scale = 1) {
  if (!economy) return devicePixelRatio
  return Math.min(devicePixelRatio, Math.sqrt(1366 * 768 / (innerWidth * innerHeight))) * scale
}
