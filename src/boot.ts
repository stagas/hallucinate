import './style.css'
import fragment from './glsl/loading.frag'
import { backdropVertex, marquee } from './marquee.ts'
import { adaptiveEconomy, graphicsPaused, pauseWhenAway, reduceFlashing, renderRatio } from './render-quality.ts'
import { createProgram } from './webgl.ts'

// Bypass cached responses at the old worker URL while Club clients migrate.
const url = new URL(location.href)
if (/[?&]_clubUpgrade=1$/.test(url.search)) {
  url.search = url.search.replace(/[?&]_clubUpgrade=1$/, '')
  history.replaceState(history.state, '', url)
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistration('/').then(registration => {
    if (registration?.active?.scriptURL === location.origin + '/service-worker.js') {
      return navigator.serviceWorker.register('/service-worker.js?party=1', { updateViaCache: 'none' })
    }
  }).catch(console.warn)
}

const loading = document.querySelector<HTMLElement>('#loading')!
const canvas = loading.querySelector('canvas')!

function showMarquee() {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false })
  if (!gl) return
  const program = createProgram(gl, backdropVertex, fragment)
  const time = gl.getUniformLocation(program, 'time')
  const aspect = gl.getUniformLocation(program, 'aspect')
  gl.useProgram(program)
  marquee(gl)
  const economy = adaptiveEconomy()
  const steady = reduceFlashing()
  const pauseAway = pauseWhenAway()
  function draw(stamp: number) {
    if (!gl || loading.hidden) return
    frame = requestAnimationFrame(draw)
    if (graphicsPaused(pauseAway)) return
    const scale = renderRatio(economy)
    const w = Math.max(1, Math.round(innerWidth * scale)), h = Math.max(1, Math.round(innerHeight * scale))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.uniform1f(aspect, w / h)
    gl.uniform1f(time, steady ? 0 : stamp * .001)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  let frame = 0
  draw(performance.now())
  return () => {
    cancelAnimationFrame(frame)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    canvas.remove()
  }
}

async function boot() {
  const stop = showMarquee()
  try {
    const { start } = await import('./main.ts')
    await start()
  } finally {
    stop?.()
  }
}

boot().catch(error => {
  console.error(error)
  loading.hidden = false
  loading.textContent = 'Could not enter hallucinate. ' + (error instanceof Error ? error.message : String(error))
})
