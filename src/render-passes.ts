const groups = {
  'Live scene': {
    video: 'Video wall',
    balls: 'Beach balls',
    bodies: 'Avatar bodies',
    hair: 'Hair',
    bubbles: 'Bubbles',
    foam: 'Foam'
  },
  'Open air': {
    stage: 'Stage',
    stageHalos: 'Stage halos',
    stageBeams: 'Stage beams',
    stageLasers: 'Stage lasers',
    ground: 'Land & sea',
    grass: 'Grass blades',
    sky: 'Sky',
    tree: 'Tree & swings',
    yard: 'Courtyard',
    yardHalos: 'Yard halos',
    statue: 'Statue',
    water: 'Running water'
  },
  Club: {
    hall: 'Interior',
    facade: 'Facade',
    doors: 'Doors',
    smoke: 'Haze',
    clubBeams: 'Club beams',
    clubLasers: 'Club lasers'
  }
}

type Groups = typeof groups
type Pass = { [K in keyof Groups]: keyof Groups[K] }[keyof Groups]
const keys = Object.values(groups).flatMap(group => Object.keys(group)) as Pass[]
// Session-only diagnostics. Draw loops read plain booleans, never the DOM.
export const passes = Object.fromEntries(keys.map(key => [key, true])) as Record<Pass, boolean>

export function setupPassHud(canvas: HTMLCanvasElement, fps: HTMLElement, counter: HTMLInputElement) {
  const panel = document.querySelector<HTMLElement>('#passes')!
  const toggle = document.querySelector<HTMLInputElement>('#show-passes')!
  const boxes = new Map<Pass, HTMLInputElement>()
  const count = panel.querySelector('output')!
  function refresh() {
    count.textContent = keys.filter(key => passes[key]).length + ' / ' + keys.length
  }
  function show(open: boolean) {
    toggle.checked = open
    panel.hidden = !open
    fps.hidden = !open && !counter.checked
  }
  for (const [title, group] of Object.entries(groups)) {
    const section = document.createElement('fieldset')
    const legend = document.createElement('legend')
    legend.textContent = title
    section.append(legend)
    for (const [id, name] of Object.entries(group)) {
      const key = id as Pass
      const label = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.name = key
      box.checked = passes[key]
      box.onchange = () => {
        passes[key] = box.checked
        refresh()
      }
      boxes.set(key, box)
      label.append(box, name)
      section.append(label)
    }
    panel.append(section)
  }
  for (const button of panel.querySelectorAll<HTMLButtonElement>('button[data-enable]')) {
    button.onclick = () => {
      for (const [key, box] of boxes) passes[key] = box.checked = button.dataset.enable === 'true'
      refresh()
    }
  }
  panel.querySelector<HTMLButtonElement>('[aria-label="Close render passes"]')!.onclick = () => {
    show(false)
    canvas.focus({ preventScroll: true })
  }
  // Return keyboard movement to the scene after mouse or touch interaction.
  panel.addEventListener('pointerdown', event => {
    if (event.button === 0) canvas.focus({ preventScroll: true })
  })
  panel.addEventListener('mousedown', event => event.preventDefault())
  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.code === 'Space') event.stopPropagation()
  })
  const params = new URLSearchParams(location.search)
  counter.checked = params.has('fps')
  counter.onchange = () => show(toggle.checked)
  toggle.onchange = () => show(toggle.checked)
  refresh()
  show(params.has('passes'))
  return () => show(!toggle.checked)
}
