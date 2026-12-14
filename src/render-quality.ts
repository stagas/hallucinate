const key = 'party-adaptive-economy'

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
