import { type AvatarThumbnail, thumbnailStyle } from './avatar-studio.ts'
import { createCameraMatrix, updateCameraMatrix } from './camera-matrix.ts'
import { artworkThumbnail } from './character-artwork.ts'
import { characterHeight, characterSoleHeight, hairPalette, jewelPalette, skinPalette, skinToneLabels } from './character-data.ts'
import { createWalkingDog } from './character-dog.ts'
import {
  accessories,
  avatarAge,
  bagPatterns,
  bagStyleForColor,
  bagStyles,
  bottomColors,
  bottomPalette,
  canUntuck,
  canWearBottom,
  canWearFacialHair,
  canWearTop,
  clothingColors,
  earringStyles,
  fabricPatterns,
  faces,
  facialHairStyles,
  footwear,
  haircutsForBody,
  handcuffColorIndex,
  hasWalkingDog,
  hatOptions,
  headphones,
  isLingerieBottom,
  jewelryColors,
  kitkatChokerIndex,
  kitkatColors,
  leatherCuffColorIndex,
  logos,
  normalizePlayerStyle,
  restoreOutfit,
  sockStyles,
  streetLooks,
  styleFields,
  topColors,
  topPalette,
  torsoMeshIndex,
  wearStreetOutfit,
  withTorsoMesh
} from './character-style.ts'
import { nicknameMaxLength, normalizeNickname } from './chat-protocol.ts'
import { kitkatBottoms, kitkatFootwear, kitkatNeckwear, kitkatSocks, kitkatTops, kitkatWardrobeFields } from './kitkat-outfits.ts'
import { scale } from './math.ts'
import { phosphorIcon } from './phosphor-icons.ts'
import { activeProfileStorage } from './profile-storage.ts'
import { screenFadeDuration, screenFadeEasing } from './screen-transition.ts'
import type { HairMesh, PlayerStyle, Vec3 } from './types.ts'

const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-guide-gold'
const control = `rounded-md border border-guide-line bg-guide-well text-guide-text hover:border-guide-edge ${focus}`
const option =
  `min-w-0 rounded-md border border-guide-line bg-guide-well hover:border-guide-edge aria-pressed:border-guide-edge aria-pressed:bg-guide-selected aria-pressed:text-guide-gold ${focus} disabled:opacity-40`
const tabStyle =
  `cursor-pointer rounded-sm border border-transparent text-guide-muted hover:text-guide-text aria-pressed:border-guide-edge aria-pressed:bg-guide-selected aria-pressed:text-guide-gold ${focus}`
const actionStyle = `guide-keycap cursor-pointer font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-guide-gold`
const iconOption = `flex min-h-14 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-tight font-medium ${option} [&>span]:text-base`
const meshTile = `relative flex min-w-0 flex-col items-stretch overflow-hidden text-center ${option} group`
const swatchOption =
  `grid size-8 place-items-center rounded-full border border-black/15 hover:ring-2 hover:ring-guide-text ${focus} avatar-swatch aria-pressed:ring-2 aria-pressed:ring-guide-gold`
const categories = [
  { name: 'Profile', groups: ['Profile'] },
  { name: 'Appearance', groups: ['Hair', 'Face'] },
  { name: 'Wardrobe', groups: ['Outfits', 'Tops', 'Bottoms', 'Shoes', 'Logos'] },
  { name: 'Extras', groups: ['Hats', 'Accessories', 'Gear'] }
] as const
const clubGroups = ['Outfits', 'Tops', 'Bottoms', 'Shoes', 'More'] as const
const clubColorLabels = kitkatColors.map(color => color.label)
const clubColorIndices = kitkatColors.map(color => color.index)
const clubPalette = clubColorIndices.map(index => jewelPalette[index])
const buttonIcons: Readonly<Record<string, string>> = {
  'Close-up': '⌕',
  Switch: '⇄',
  Undo: '↶',
  Done: '✓',
  Profile: '👤',
  Appearance: '✦',
  Wardrobe: '👕',
  Extras: '＋',
  Hair: '✂',
  Face: '☺',
  Outfits: '👔',
  Tops: '👕',
  Bottoms: '👖',
  Shoes: '👟',
  Logos: '◈',
  Hats: '🧢',
  Accessories: '💎',
  Gear: '⚙',
  'Save current outfit': '＋',
  Front: '↑',
  Back: '↓',
  Male: '♂',
  Female: '♀',
  Left: '←',
  Right: '→',
  Both: '↔'
}
type Category = (typeof categories)[number]
type Group = Category['groups'][number] | (typeof clubGroups)[number]
const hairColors = ['Black', 'Brown', 'Blond', 'Copper', 'Silver', ...clothingColors.slice(3), 'Flax']
const jewelryPalette = jewelryColors.map(({ color }) => color)
const jewelryLabels = jewelryColors.map(({ label }) => label)
const jewelrySides = ['Left', 'Right', 'Both'] as const
const jewelrySideOptions = { columns: 'grid-cols-3', text: true, values: [1, 2, 0] }
const wearables = [
  { label: 'Glasses', icon: '👓', value: accessories.Glasses },
  { label: 'Earrings', icon: '💎', value: accessories.Earrings },
  { label: 'Necklace', icon: '📿', value: accessories.Necklace },
  { label: 'Bracelet', icon: '◯', value: accessories.Bracelet },
  { label: 'Belt', icon: '▰', value: accessories.Belt }
]
const gear = [{ label: 'Bag', icon: '🎒', value: accessories.Backpack }]

const savedOutfitsKey = 'party:saved-outfits'

function keepEquippedJetpack(style: PlayerStyle, current: PlayerStyle) {
  const equipped = style.accessoryIndex & accessories.Backpack ? 0 : current.accessoryIndex & accessories.Jetpack
  return { ...style, accessoryIndex: (style.accessoryIndex & ~accessories.Jetpack) | equipped }
}

function readSavedOutfits(): PlayerStyle[] {
  try {
    const saved = activeProfileStorage().getItem(savedOutfitsKey)
    if (saved !== null) {
      const outfits = JSON.parse(saved)
      if (Array.isArray(outfits)) return outfits.map(restoreOutfit)
    }
  } catch (error) {
    console.error('[avatar] Could not read saved outfits', error)
  }
  return []
}

function writeSavedOutfits(outfits: PlayerStyle[]) {
  try {
    activeProfileStorage().setItem(savedOutfitsKey, JSON.stringify(outfits))
  } catch (error) {
    console.error('[avatar] Could not save outfits', error)
  }
}

type ClubWardrobe = { presets: { label: string; style: PlayerStyle }[]; save: (style: PlayerStyle) => void }

export function createAvatarDesigner(
  options: {
    trigger?: HTMLButtonElement
    scene?: HTMLCanvasElement
    signal: AbortSignal
    getStyle: () => PlayerStyle
    getClubWardrobe?: () => ClubWardrobe | undefined
    getHair: () => readonly Pick<HairMesh, 'index' | 'name'>[]
    getNickname: () => string
    onNicknameChange: (nickname: string) => void
    onOpen: () => void
    onChange: (style: PlayerStyle) => void
    onSwitchUser?: () => void
    onClose?: () => void
  }
) {
  const listen = { signal: options.signal }
  const dialog = document.createElement('dialog')
  dialog.id = 'avatar-designer'
  dialog.setAttribute('aria-labelledby', 'avatar-title')
  dialog.className =
    'fixed inset-0 m-auto h-dvh max-h-none w-dvw max-w-none overflow-hidden border-0 bg-transparent p-0 text-guide-text [color-scheme:dark] backdrop:bg-transparent sm:h-[min(48rem,calc(100dvh_-_2rem))] sm:w-[min(72rem,calc(100dvw_-_2rem))]'
  const layout = document.createElement('div')
  let switchFade: Animation | undefined
  let sceneCover: HTMLCanvasElement | undefined
  let sceneFade: Animation | undefined
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  layout.className =
    'grid h-full grid-rows-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 p-2 pb-3 sm:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] sm:grid-rows-1 sm:gap-4'
  const stage = document.createElement('div')
  stage.className =
    'relative min-h-0 touch-none select-none cursor-grab rounded-lg outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-guide-gold'
  stage.tabIndex = 0
  stage.setAttribute('role', 'group')
  stage.setAttribute('aria-label', 'Avatar preview. Drag or use arrow keys to rotate.')
  const frame = document.createElement('div')
  frame.className = 'pointer-events-none absolute inset-x-0 top-0 bottom-10'
  const viewControls = document.createElement('div')
  viewControls.className = 'pointer-events-none absolute inset-x-3 bottom-2 flex items-center justify-center'
  const viewBar = document.createElement('div')
  viewBar.className = 'guide-panel flex items-center gap-1 p-1 text-xs'
  const hint = document.createElement('span')
  hint.className = 'mouse-gesture pointer-events-none whitespace-nowrap px-2'
  hint.append(phosphorIcon('↔'), ' Drag to rotate')
  const closer = button('Close-up', `${tabStyle} pointer-events-auto whitespace-nowrap px-2 py-1`)
  const resetView = button('↺', `${actionStyle} pointer-events-auto grid size-7 place-items-center text-base leading-none`)
  resetView.setAttribute('aria-label', 'Reset view')
  resetView.title = 'Reset view'
  viewBar.append(hint, closer, resetView)
  viewControls.append(viewBar)
  stage.append(frame, viewControls)

  const panel = document.createElement('section')
  panel.className = 'guide-panel flex min-h-0 min-w-0 flex-col px-3 sm:h-[min(40rem,100%)] sm:self-center sm:px-5'
  const header = document.createElement('header')
  header.className = 'flex shrink-0 items-center gap-2 pt-4 pb-3 sm:pt-5 sm:pb-4'
  const heading = document.createElement('h1')
  heading.id = 'avatar-title'
  heading.className = 'guide-title shrink-0 text-lg leading-none sm:text-2xl'
  heading.textContent = 'Avatar'
  const title = document.createElement('div')
  title.className = 'mr-auto flex min-w-0 shrink-0 items-center gap-2'
  title.append(heading)
  if (options.onSwitchUser) {
    const switchUser = button('Switch', `${option} min-h-8 shrink-0 cursor-pointer px-1.5 text-xs font-semibold sm:px-2.5`)
    switchUser.setAttribute('aria-label', 'Switch user')
    switchUser.setAttribute('aria-haspopup', 'dialog')
    switchUser.onclick = () => {
      switchUser.focus({ preventScroll: true })
      options.onSwitchUser?.()
    }
    title.append(switchUser)
  }
  const undo = button('Undo', `${option} min-h-8 cursor-pointer px-1.5 text-xs font-medium sm:px-2`)
  undo.setAttribute('aria-label', 'Undo last appearance change')
  const history: PlayerStyle[] = []
  const close = button('Done', `${actionStyle} min-h-8 px-2 text-xs sm:px-4`)
  close.autofocus = true
  header.append(title, undo, close)
  const profile = document.createElement('form')
  profile.className = 'grid gap-1.5'
  const nicknameLabel = document.createElement('label')
  nicknameLabel.className = 'grid gap-1.5 text-sm font-semibold text-guide-gold'
  nicknameLabel.textContent = 'Nickname'
  const nickname = document.createElement('input')
  nickname.type = 'text'
  nickname.required = true
  nickname.setAttribute('autocomplete', 'nickname')
  nickname.maxLength = nicknameMaxLength
  nickname.enterKeyHint = 'done'
  nickname.className = `${control} w-full px-2.5 py-1.5 text-sm`
  nicknameLabel.append(nickname)
  const profileStatus = document.createElement('p')
  profileStatus.className = 'text-xs text-rose-200 empty:hidden'
  profileStatus.setAttribute('role', 'status')
  profile.append(nicknameLabel)
  profile.append(profileStatus)

  function saveNickname() {
    let value: string
    try {
      value = normalizeNickname(nickname.value)
    } catch {
      profileStatus.textContent = 'Enter a nickname without angle brackets.'
      return
    }
    try {
      options.onNicknameChange(value)
      nickname.value = value
      profileStatus.textContent = ''
    } catch (error) {
      console.error('[avatar] Could not save the nickname', error)
      profileStatus.textContent = 'Could not save your nickname.'
    }
  }
  nickname.oninput = () => {
    profileStatus.textContent = ''
  }
  nickname.onblur = saveNickname
  profile.onsubmit = event => {
    event.preventDefault()
    saveNickname()
  }
  const menu = document.createElement('nav')
  menu.setAttribute('aria-label', 'Avatar settings')
  menu.className = 'grid shrink-0 grid-cols-[repeat(4,auto)] gap-1 overflow-x-auto rounded-md border border-guide-line bg-guide-well p-1'
  const groups = document.createElement('nav')
  groups.setAttribute('aria-label', 'Settings group')
  groups.className = 'flex shrink-0 gap-1 overflow-x-auto border-b border-guide-line py-2 [scrollbar-width:none]'
  const fields = document.createElement('div')
  fields.className =
    'min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-1 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [scrollbar-width:thin]'
  const errorMessage = document.createElement('p')
  errorMessage.className = 'shrink-0 px-1 pb-2 text-xs text-rose-200'
  errorMessage.setAttribute('role', 'alert')
  errorMessage.textContent = 'Outfit applied. It could not be saved for your next visit.'
  errorMessage.hidden = true
  panel.append(header, menu, groups, fields, errorMessage)
  layout.append(stage, panel)
  dialog.append(layout)
  document.body.append(dialog)

  const matrix = createCameraMatrix()
  const position: Vec3 = [0, characterSoleHeight, 0]
  const eye: Vec3 = [0, 0, 0]
  const target: Vec3 = [0, 0, 0]
  const camera = { position: eye, target }
  let category: Category = categories[0]
  let group: Group = category.groups[0]
  let clubWardrobe: ClubWardrobe | undefined
  let closeUp = false
  let turn = 0
  let pitch = 0
  let printSide: 'frontLogoIndex' | 'backLogoIndex' = 'frontLogoIndex'
  const lastGroups = new Map<Category, Group>()
  let hairCount = 0
  let drag: { id: number; x: number; y: number } | undefined
  const thumbnails = new Map<string, AvatarThumbnail>()
  const pending = new Set<AvatarThumbnail>()
  const observed = new WeakMap<Element, AvatarThumbnail>()
  const observer = new IntersectionObserver(entries => {
    if (!dialog.open) return
    for (const entry of entries) {
      const thumbnail = observed.get(entry.target)
      if (!thumbnail || !entry.target.isConnected || !entry.target.contains(thumbnail.canvas)) continue
      if (entry.isIntersecting && !thumbnail.canvas.width) pending.add(thumbnail)
      else pending.delete(thumbnail)
    }
  }, { root: fields })
  const sections = categories.map(section => {
    const tab = button(
      section.name,
      `${tabStyle} flex flex-col items-center gap-1 px-1 py-1.5 text-[11px] leading-tight font-bold whitespace-nowrap sm:text-xs [&>span]:text-base`
    )
    tab.onclick = () => {
      if (category === section) return
      lastGroups.set(category, group)
      category = section
      group = lastGroups.get(section) ?? section.groups[0]
      frameGroup()
      renderGroups()
    }
    menu.append(tab)
    return { section, tab }
  })
  function releaseThumbnails() {
    observer.disconnect()
    pending.clear()
    for (const { canvas } of thumbnails.values()) canvas.width = canvas.height = 0
    thumbnails.clear()
  }

  function renderGroups() {
    for (const { section, tab } of sections) tab.setAttribute('aria-pressed', String(category === section))
    const names = clubWardrobe ? clubGroups : category.groups
    groups.hidden = names.length < 2
    const tabs: HTMLButtonElement[] = []
    for (const name of names) {
      const tab = button(name, `${tabStyle} shrink-0 px-2.5 py-1.5 text-xs font-medium`)
      tab.setAttribute('aria-pressed', String(name === group))
      tab.onclick = () => {
        if (group === name) return
        group = name
        frameGroup()
        for (const other of tabs) other.setAttribute('aria-pressed', String(other === tab))
        renderFields()
        fields.scrollTop = 0
      }
      tabs.push(tab)
    }
    if (groups.hidden) groups.replaceChildren()
    else groups.replaceChildren(...tabs)
    renderFields()
    fields.scrollTop = 0
  }

  function changeOutfit(style: PlayerStyle, record = true) {
    const previous = options.getStyle()
    // Outfits and undo can change clothing without re-equipping inventory gear.
    const next = normalizePlayerStyle(clubWardrobe ? style : keepEquippedJetpack(style, previous))
    if (Object.entries(next).every(([key, value]) => previous[key as keyof PlayerStyle] === value)) return
    if (record) history.push(previous)
    undo.disabled = !history.length
    try {
      if (clubWardrobe) clubWardrobe.save(next)
      else options.onChange(next)
      errorMessage.hidden = true
    } catch (error) {
      console.error('[avatar] Could not save the outfit', error)
      errorMessage.hidden = false
    }
  }

  function changeSetting(key: keyof PlayerStyle, value: number) {
    const style = options.getStyle()
    if (style[key] === value) return
    const outfit = { ...style, [key]: value }
    if (key === 'bodyIndex' && outfit.hairIndex && !haircutsForBody(value).includes(outfit.hairIndex)) outfit.hairIndex = 0
    if (key === 'hatIndex' && value) outfit.hoodIndex = 0
    if (key === 'hoodIndex' && value) outfit.hatIndex = 0
    changeOutfit(outfit)
  }

  function renderFields() {
    const style = options.getStyle()
    observer.disconnect()
    pending.clear()
    fields.replaceChildren()
    if (clubWardrobe && group === 'Outfits') {
      const tiles = document.createElement('div')
      tiles.className = 'grid grid-cols-3 gap-2'
      const buttons = clubWardrobe.presets.map((preset, i) => {
        const item = meshChoice(preset.label, 'look', i, preset.style, `kitkat:${i}`)
        item.setAttribute('aria-pressed', String(kitkatWardrobeFields.every(key => style[key] === preset.style[key])))
        item.onclick = () => {
          changeOutfit(preset.style)
          renderFields()
          fields.querySelectorAll<HTMLButtonElement>('button')[i]?.focus({ preventScroll: true })
        }
        return item
      })
      tiles.append(...buttons)
      fields.append(tiles)
      return
    }
    switch (group) {
      case 'Profile': {
        fields.append(profile)
        const traits = document.createElement('div')
        traits.className = 'grid gap-3'
        fields.append(traits)
        choices('Body type', ['Male', 'Female'], 'bodyIndex', { parent: traits, columns: 'grid-cols-2', text: true })
        swatches('Skin tone', skinPalette, skinToneLabels, 'skinColorIndex')
        break
      }
      case 'Outfits': {
        const sets = document.createElement('div')
        sets.className = 'flex flex-col gap-4'

        // Save current outfit button
        const saveBtn = button('Save current outfit', `${actionStyle} px-4 py-2 text-xs`)
        saveBtn.onclick = () => {
          const current = options.getStyle()
          const saved = { ...current, bodyIndex: style.bodyIndex, accessoryIndex: current.accessoryIndex & ~accessories.Jetpack }
          const outfits = readSavedOutfits()
          if (!outfits.some(o => JSON.stringify(o) === JSON.stringify(saved))) {
            outfits.push(saved)
            writeSavedOutfits(outfits)
          }
          renderFields()
        }
        sets.append(saveBtn)

        // Saved outfits section
        const available = (outfit: PlayerStyle) =>
          outfit.bodyIndex === style.bodyIndex && canWearTop(style.ageIndex, style.bodyIndex, topColors[outfit.topStyleIndex].mode)
        const savedOutfits = readSavedOutfits().filter(available)
        if (savedOutfits.length > 0) {
          const { group } = field('Saved', sets)
          const savedGroup = document.createElement('div')
          savedGroup.className = 'grid grid-cols-3 gap-2'
          for (let i = 0; i < savedOutfits.length; i++) {
            const savedStyle = savedOutfits[i]
            const outfit = keepEquippedJetpack(wearStreetOutfit(style, savedStyle), style)
            const item = meshChoice('Saved outfit', 'look', 0, outfit, `saved:${i}`, true)
            item.setAttribute('aria-pressed', String(Object.entries(outfit).every(([key, value]) => style[key as keyof PlayerStyle] === value)))
            item.onclick = (e) => {
              if ((e.target as HTMLElement).closest('[data-delete]')) return
              changeOutfit(outfit)
              renderFields()
            }
            // Add trash/delete button
            const deleteBtn = document.createElement('button')
            deleteBtn.type = 'button'
            deleteBtn.setAttribute('data-delete', '')
            deleteBtn.setAttribute('aria-label', 'Delete saved outfit')
            deleteBtn.className =
              'guide-keycap absolute top-1.5 right-1.5 hidden size-4 place-items-center text-[10px] leading-none font-bold group-hover:grid'
            deleteBtn.append(phosphorIcon('🗑'))
            deleteBtn.onclick = (e) => {
              e.stopPropagation()
              if (confirm('Delete this saved outfit?')) {
                const outfits = readSavedOutfits()
                const globalIndex = outfits.findIndex(o => JSON.stringify(o) === JSON.stringify(savedStyle))
                if (globalIndex >= 0) {
                  outfits.splice(globalIndex, 1)
                  writeSavedOutfits(outfits)
                }
                renderFields()
              }
            }
            item.style.position = 'relative'
            item.append(deleteBtn)
            savedGroup.append(item)
          }
          group.append(savedGroup)
        }

        // Presets section
        const looks = streetLooks.filter(look => available(look.style))
        if (looks.length > 0) {
          const { group } = field('Presets', sets)
          const presetGroup = document.createElement('div')
          presetGroup.className = 'grid grid-cols-3 gap-2'
          for (let i = 0; i < looks.length; i++) {
            const look = looks[i]
            const outfit = keepEquippedJetpack(wearStreetOutfit(style, look.style), style)
            const presetIndex = streetLooks.indexOf(look)
            const item = meshChoice(look.label, 'look', presetIndex % 3, outfit, `preset:${presetIndex}`)
            item.title = look.outfit
            item.setAttribute('aria-pressed', String(Object.entries(outfit).every(([key, value]) => style[key as keyof PlayerStyle] === value)))
            item.onclick = () => {
              changeOutfit(outfit)
              renderFields()
              fields.querySelectorAll<HTMLButtonElement>('[data-sets] button')[i].focus({ preventScroll: true })
            }
            presetGroup.append(item)
          }
          group.append(presetGroup)
        }

        sets.dataset.sets = ''
        fields.append(sets)
        break
      }
      case 'Face':
        choices('Expression', faces, 'faceIndex', { columns: 'grid-cols-4' })
        if (canWearFacialHair(style.bodyIndex, style.ageIndex)) {
          choices('Facial hair', facialHairStyles, 'facialHairIndex', { columns: 'grid-cols-4' })
        }
        break
      case 'Hair': {
        swatches('Hair color', hairPalette, hairColors, 'hairColorIndex')
        choices('Colored tips', ['Off', 'On'], 'tipColorEnabled', { columns: 'grid-cols-2', text: true })
        const style = options.getStyle()
        if (style.tipColorEnabled) {
          swatches('Tip color', hairPalette, hairColors, 'tipColorIndex')
        }
        const hair = options.getHair()
        hairCount = hair.length
        const values = [0, ...haircutsForBody(style.bodyIndex).filter(index => index <= hairCount)]
        choices('Hairstyle', values.map(index => index ? hair[index - 1].name : 'Bald'), 'hairIndex', { values })
        break
      }
      case 'Tops': {
        clothing('Top', 'topStyleIndex', topColors, variant => topPalette(variant.mode), top => {
          const allowed = clubWardrobe ? kitkatTops.includes(top.mode) : top.mode !== 'chest' && top.mode !== 'bra'
          return allowed && canWearTop(style.ageIndex, style.bodyIndex, top.mode, !!clubWardrobe)
        })
        if (clubWardrobe) break
        if (topColors[style.topStyleIndex].colorCount > 1) {
          choices('Fabric pattern', fabricPatterns, 'patternIndex', { columns: 'grid-cols-3' })
        }
        if (canUntuck(topColors[style.topStyleIndex].mode)) {
          choices('Shirt hem', ['Tucked', 'Untucked'], 'untuckedIndex', { columns: 'grid-cols-2', text: true })
        }
        if (['hoodie', 'pullover'].includes(topColors[style.topStyleIndex].mode)) {
          choices('Hood', ['Down', 'Up'], 'hoodIndex', { columns: 'grid-cols-2', text: true })
        }
        break
      }
      case 'Bottoms':
        clothing('Bottoms', 'bottomStyleIndex', bottomColors, bottomPalette, bottom => {
          const allowed = clubWardrobe ? kitkatBottoms.includes(bottom.label) : !isLingerieBottom(bottom.cut)
          return allowed && canWearBottom(style.bodyIndex, bottom.cut, style.ageIndex, !!clubWardrobe)
        })
        break
      case 'Shoes': {
        const colorField = style.footwearIndex === 1 ? 'bootColorIndex' : 'shoeColorIndex'
        const matchBottoms = scale(bottomPalette(bottomColors[style.bottomStyleIndex])[bottomColors[style.bottomStyleIndex].colorIndex], 0.72)
        swatches(
          style.footwearIndex === 1 ? 'Boot color' : 'Shoe color',
          [matchBottoms, ...(clubWardrobe ? clubPalette : jewelPalette)],
          ['Match bottoms', ...(clubWardrobe ? clubColorLabels : clothingColors)],
          colorField,
          0,
          clubWardrobe ? [0, ...clubColorIndices.map(index => index + 1)] : undefined
        )
        if (clubWardrobe) {
          choices('Footwear', kitkatFootwear.map(piece => piece.label), 'footwearIndex', {
            columns: 'grid-cols-2',
            values: kitkatFootwear.map(piece => piece.index)
          })
          choices('Socks', kitkatSocks.map(piece => piece.label), 'sockIndex', {
            columns: 'grid-cols-2',
            values: kitkatSocks.map(piece => piece.index)
          })
        } else {
          choices('Footwear', footwear, 'footwearIndex', { columns: 'grid-cols-4' })
          choices('Socks', sockStyles.map(sock => sock.label), 'sockIndex', { columns: 'grid-cols-3' })
        }
        break
      }
      case 'More':
        clubAccessories(style)
        break
      case 'Logos': {
        const placement = field('Placement')
        const sides = document.createElement('div')
        sides.className = 'grid grid-cols-2 gap-1.5'
        for (const side of ['frontLogoIndex', 'backLogoIndex'] as const) {
          const item = button(side === 'frontLogoIndex' ? 'Front' : 'Back', `${option} py-2 text-xs font-medium`)
          item.setAttribute('aria-pressed', String(printSide === side))
          item.onclick = () => {
            printSide = side
            frameGroup()
            renderFields()
            fields.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
          }
          sides.append(item)
        }
        placement.group.append(sides)
        choices('Print', logos, printSide, { columns: 'grid-cols-4' })
        break
      }
      case 'Hats':
        choices('Hat', hatOptions.map(hat => hat.label), 'hatIndex', { values: hatOptions.map(hat => hat.index) })
        break
      case 'Accessories':
      case 'Gear':
        accessoryChoices(group === 'Gear')
        break
    }
  }

  function clubAccessories(style: PlayerStyle) {
    const mesh = torsoMeshIndex(style.necklaceLengthIndex)
    const neckwear = style.accessoryIndex & accessories.Necklace ? withTorsoMesh(style.necklaceLengthIndex, 0) : -1
    moreChoices('Torso mesh', ['Off', ...clubColorLabels], mesh, index => {
      changeSetting('necklaceLengthIndex', withTorsoMesh(style.necklaceLengthIndex, index))
    })
    const choker = style.headphoneIndex === kitkatChokerIndex
    moreChoices('Choker', ['Off', 'On'], Number(choker), index => {
      changeSetting('headphoneIndex', index ? kitkatChokerIndex : 0)
    })
    moreChoices('Neckwear', kitkatNeckwear.map(piece => piece.label), kitkatNeckwear.findIndex(piece => piece.index === neckwear), index => {
      const current = options.getStyle()
      const selected = kitkatNeckwear[index].index
      changeOutfit({
        ...current,
        accessoryIndex: selected < 0 ? current.accessoryIndex & ~accessories.Necklace : current.accessoryIndex | accessories.Necklace,
        necklaceLengthIndex: selected < 0 ? current.necklaceLengthIndex : withTorsoMesh(selected, mesh)
      })
    })
    if (choker || neckwear >= 0) swatches('Neckwear hardware', jewelryPalette, jewelryLabels, 'necklaceColorIndex')

    const wristwear = style.accessoryIndex & accessories.Bracelet
      ? style.braceletColorIndex >= handcuffColorIndex ? style.braceletColorIndex - handcuffColorIndex + 2 : 1
      : 0
    moreChoices('Wristwear', ['Off', 'Bracelets', 'Handcuffs', 'Leather cuffs'], wristwear, index => {
      const current = options.getStyle()
      const braceletColor = current.braceletColorIndex < handcuffColorIndex ? current.braceletColorIndex : 1
      changeOutfit({
        ...current,
        accessoryIndex: index ? current.accessoryIndex | accessories.Bracelet : current.accessoryIndex & ~accessories.Bracelet,
        braceletColorIndex: [current.braceletColorIndex, braceletColor, handcuffColorIndex, leatherCuffColorIndex][index]
      })
    })
    if (wristwear) choices('Wrist', jewelrySides, 'braceletWristIndex', jewelrySideOptions)
    if (wristwear === 1) swatches('Bracelet color', jewelryPalette, jewelryLabels, 'braceletColorIndex')

    const earrings = style.accessoryIndex & accessories.Earrings ? style.earringStyleIndex + 1 : 0
    moreChoices('Earrings', ['Off', ...earringStyles], earrings, index => {
      const current = options.getStyle()
      changeOutfit({
        ...current,
        accessoryIndex: index ? current.accessoryIndex | accessories.Earrings : current.accessoryIndex & ~accessories.Earrings,
        earringStyleIndex: index ? index - 1 : current.earringStyleIndex
      })
    })
    if (earrings) choices('Earring side', jewelrySides, 'earringSideIndex', jewelrySideOptions)
    for (const [label, accessory] of [['Belt', accessories.Belt], ['Glasses', accessories.Glasses]] as const) {
      moreChoices(label, ['Off', 'On'], Number(!!(style.accessoryIndex & accessory)), index => {
        changeSetting('accessoryIndex', index ? style.accessoryIndex | accessory : style.accessoryIndex & ~accessory)
      })
    }
  }

  function moreChoices(title: string, labels: readonly string[], selected: number, select: (index: number) => void) {
    const { group } = field(title)
    group.dataset.clubSetting = title
    const row = document.createElement('div')
    row.className = `grid gap-1 ${labels.length === 2 ? 'grid-cols-2' : 'grid-cols-4'}`
    for (const [index, label] of labels.entries()) {
      const item = button(label, `${option} min-h-8 px-1 text-[11px] font-medium`)
      item.setAttribute('aria-pressed', String(index === selected))
      item.onclick = () => {
        const scroll = fields.scrollTop
        select(index)
        renderFields()
        fields.scrollTop = scroll
        fields.querySelectorAll<HTMLButtonElement>(`[data-club-setting="${title}"] button`)[index]?.focus({ preventScroll: true })
      }
      row.append(item)
    }
    group.append(row)
  }

  function accessoryChoices(showGear: boolean) {
    const row = document.createElement('div')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', showGear ? 'Gear' : 'Accessories')
    row.className = `grid gap-1 ${showGear ? 'grid-cols-1' : 'grid-cols-5'}`
    const items = (showGear ? gear : wearables).map(({ label, icon, value }) => {
      const item = button(label, iconOption, icon)
      item.onclick = () => {
        const selected = options.getStyle().accessoryIndex ^ value
        changeSetting('accessoryIndex', selected)
        update()
      }
      row.append(item)
      return { item, value }
    })
    fields.append(row)
    if (!showGear) choices('Headphones', headphones, 'headphoneIndex', { columns: 'grid-cols-3' })
    const bagIndex = options.getStyle().backpackColorIndex
    const bagColor = bagIndex % jewelPalette.length
    const bagStart = bagIndex - bagColor
    const accessoryFields = showGear
      ? [
        [
          accessories.Backpack,
          choices('Bag style', bagStyles.map(bag => bag.label), 'backpackColorIndex', {
            columns: 'grid-cols-2',
            values: bagStyles.map((_, i) => bagColor + i * jewelPalette.length)
          })
        ],
        [accessories.Backpack, swatches('Bag color', jewelPalette, clothingColors, 'backpackColorIndex', bagStart)]
      ] as const
      : [
        [accessories.Earrings, choices('Earring style', earringStyles, 'earringStyleIndex', { columns: 'grid-cols-3' })],
        [accessories.Earrings, choices('Earring side', jewelrySides, 'earringSideIndex', jewelrySideOptions)],
        [accessories.Necklace, choices('Neckwear', ['Short', 'Long', 'Layered'], 'necklaceLengthIndex', { columns: 'grid-cols-3', text: true })],
        [accessories.Necklace, swatches('Necklace color', jewelryPalette, jewelryLabels, 'necklaceColorIndex')],
        [accessories.Bracelet, choices('Bracelet wrist', jewelrySides, 'braceletWristIndex', jewelrySideOptions)],
        [accessories.Bracelet, swatches('Bracelet color', jewelryPalette, jewelryLabels, 'braceletColorIndex')]
      ] as const
    const bagPrintFields = showGear && bagStyleForColor(bagIndex).printable
      ? [
        choices('Bag pattern', bagPatterns, 'bagPatternIndex', { columns: 'grid-cols-3' }),
        choices('Bag logo', logos, 'bagLogoIndex', { columns: 'grid-cols-4' })
      ]
      : []
    update()

    function update() {
      const outfit = options.getStyle()
      for (const [accessory, field] of accessoryFields) field.hidden = !(outfit.accessoryIndex & accessory)
      for (const field of bagPrintFields) field.hidden = !(outfit.accessoryIndex & accessories.Backpack)
      for (const { item, value } of items) {
        item.setAttribute('aria-pressed', String(Boolean(outfit.accessoryIndex & value)))
      }
    }
  }

  function field(title: string, parent: HTMLElement = fields) {
    const group = document.createElement('fieldset')
    group.className = 'min-w-0'
    const legend = document.createElement('legend')
    legend.className = 'mb-2 w-full text-sm'
    const line = document.createElement('span')
    line.className = 'flex items-baseline justify-between gap-2'
    const label = document.createElement('span')
    label.className = 'guide-title shrink-0 text-xs'
    label.textContent = title
    const selected = document.createElement('span')
    selected.className = 'min-w-0 truncate text-xs text-guide-muted'
    selected.setAttribute('aria-hidden', 'true')
    line.append(label, selected)
    legend.append(line)
    group.append(legend)
    parent.append(group)
    return { group, selected }
  }

  function tile(label: string, picture: HTMLElement, backdrop: string, hideLabel = false) {
    const item = button('', meshTile)
    item.setAttribute('aria-label', label)
    item.title = label
    const well = document.createElement('span')
    well.className = `grid place-items-center ${backdrop}`
    well.append(picture)
    const check = document.createElement('span')
    check.className =
      'guide-keycap pointer-events-none absolute top-1.5 left-1.5 hidden size-4 place-items-center text-[10px] leading-none font-bold group-aria-pressed:grid'
    check.append(phosphorIcon('✓'))
    check.setAttribute('aria-hidden', 'true')
    const children: HTMLElement[] = [well]
    if (!hideLabel) {
      const caption = document.createElement('span')
      caption.className = 'flex min-h-7 flex-1 items-center justify-center px-1 py-1 text-[11px] leading-tight font-medium'
      caption.textContent = label
      children.push(caption)
    }
    children.push(check)
    item.append(...children)
    return item
  }

  function meshChoice(
    label: string,
    field: AvatarThumbnail['field'],
    value: number,
    directStyle?: PlayerStyle,
    directId?: string,
    hideLabel = false
  ) {
    const id = directId ?? `${field}:${value}`
    const style = directStyle ?? thumbnailStyle(field, value, options.getStyle())
    let thumbnail = thumbnails.get(id)
    const cached = thumbnail?.style
    if (!thumbnail || styleFields.some(key => cached?.[key] !== style[key])) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 0
      canvas.className = 'pointer-events-none size-full object-contain'
      canvas.setAttribute('aria-hidden', 'true')
      thumbnail = { canvas, field, style }
      thumbnails.set(id, thumbnail)
    }
    const aspect = field === 'look' ? 'aspect-square' : 'aspect-[1.35]'
    const item = tile(label, thumbnail.canvas, `${aspect} bg-linear-to-br from-guide-selected to-guide-well`, hideLabel)
    if (!thumbnail.canvas.width) {
      observed.set(item, thumbnail)
      observer.observe(item)
    }
    return item
  }

  function choiceTile(label: string, key: keyof PlayerStyle, value: number) {
    if (label === 'None') return button(label, iconOption, '⊘')
    if (key === 'faceIndex' || key === 'frontLogoIndex' || key === 'backLogoIndex' || key === 'bagLogoIndex') {
      const face = key === 'faceIndex'
      const image = artworkThumbnail(face ? 'face' : 'logo', value)
      image.className = face ? 'size-12' : 'size-10'
      image.setAttribute('aria-hidden', 'true')
      return tile(label, image, face ? 'h-12 bg-[#e7b892]' : 'h-12 bg-guide-selected')
    }
    switch (key) {
      case 'patternIndex':
      case 'bagPatternIndex':
      case 'backpackColorIndex':
      case 'headphoneIndex':
      case 'earringStyleIndex':
      case 'sockIndex':
      case 'hairIndex':
      case 'facialHairIndex':
      case 'hatIndex':
      case 'bottomStyleIndex':
      case 'topStyleIndex':
      case 'footwearIndex':
        return meshChoice(label, key, value)
      default:
        throw new Error(`No avatar picker tile for ${key}`)
    }
  }

  function choices(
    title: string,
    labels: readonly string[],
    key: keyof PlayerStyle,
    optionsForField: { parent?: HTMLElement; columns?: string; text?: boolean; values?: number[] } = {}
  ) {
    const { parent, columns = 'grid-cols-4', text, values = labels.map((_, index) => index) } = optionsForField
    const { group, selected } = field(title, parent)
    group.dataset.setting = key
    const row = document.createElement('div')
    row.className = `grid ${columns} gap-1`
    const current = options.getStyle()[key]
    const showSelection = !text
    if (showSelection) selected.textContent = labels[values.indexOf(current)] ?? ''
    const items = labels.map((label, index) => {
      const item = text ? button(label, `${option} min-h-8 px-0.5 text-[11px] font-medium`) : choiceTile(label, key, values[index])
      item.setAttribute('aria-pressed', String(values[index] === current))
      item.onclick = () => {
        changeSetting(key, values[index])
        if (
          [
            'topStyleIndex',
            'bottomStyleIndex',
            'footwearIndex',
            'sockIndex',
            'backpackColorIndex',
            'bagPatternIndex',
            'bagLogoIndex',
            'patternIndex',
            'untuckedIndex',
            'tipColorEnabled'
          ].includes(key)
        ) {
          const scroll = fields.scrollTop
          renderFields()
          fields.scrollTop = scroll
          fields.querySelectorAll<HTMLButtonElement>(`[data-setting="${key}"] button`)[index].focus({ preventScroll: true })
        } else {
          if (showSelection) selected.textContent = label
          items.forEach((other, i) => other.setAttribute('aria-pressed', String(i === index)))
        }
      }
      return item
    })
    row.append(...items)
    group.append(row)
    return group
  }

  function swatches(
    title: string,
    palette: Vec3[],
    labels: readonly string[],
    key: keyof PlayerStyle,
    offset = 0,
    values = palette.map((_, index) => offset + index)
  ) {
    const { group, selected } = field(title)
    const row = document.createElement('div')
    const isHairOrTip = key === 'hairColorIndex' || key === 'tipColorIndex'
    row.className = isHairOrTip ? 'grid w-fit grid-cols-6 gap-1' : 'flex flex-wrap gap-1'
    const current = values.indexOf(options.getStyle()[key])
    selected.textContent = labels[current] ?? ''
    const matchBottoms = key === 'shoeColorIndex' || key === 'bootColorIndex'
    const items = palette.map((color, index) => {
      const shade = `rgb(${color.map(channel => Math.round(channel * 255)).join(' ')})`
      const matches = matchBottoms && values[index] === 0
      const item = matches ? button(labels[index], `${option} mb-1.5 inline-flex h-7 items-center gap-1.5 px-2 text-xs`) : button('', swatchOption)
      if (matches) {
        const sample = document.createElement('span')
        sample.className = 'size-3 rounded-full border border-white/25'
        sample.style.backgroundColor = shade
        sample.setAttribute('aria-hidden', 'true')
        item.prepend(sample)
        group.append(item)
      } else {
        item.style.backgroundColor = shade
        item.append(phosphorIcon('✓'))
        item.setAttribute('aria-label', labels[index])
        row.append(item)
      }
      item.title = labels[index]
      item.setAttribute('aria-pressed', String(current === index))
      item.onclick = () => {
        changeSetting(key, values[index])
        if (key === 'backpackColorIndex' || key === 'topStyleIndex' || key === 'bottomStyleIndex' || matchBottoms || isHairOrTip) {
          const scroll = fields.scrollTop
          renderFields()
          fields.scrollTop = scroll
          fields.querySelector<HTMLButtonElement>(`button[aria-label="${labels[index]}"]`)?.focus({ preventScroll: true })
        }
        selected.textContent = labels[index]
        items.forEach((other, i) => other.setAttribute('aria-pressed', String(i === index)))
      }
      return item
    })
    group.append(row)
    return group
  }

  function clothing<T extends { label: string; colorIndex: number; firstIndex: number; colorCount: number }>(
    title: string,
    key: 'topStyleIndex' | 'bottomStyleIndex',
    colors: readonly T[],
    paletteFor: (variant: T) => Vec3[] = () => jewelPalette,
    allowed: (variant: T) => boolean = () => true
  ) {
    const chosen = colors[options.getStyle()[key]]
    const palette = paletteFor(chosen)
    const color = palette[chosen.colorIndex]
    const variants = colors.filter(style => style.colorIndex === 0 && allowed(style))
    // Bare torso is last in the picker while saved garment indices stay stable.
    if (key === 'topStyleIndex') variants.sort((a, b) => Number(a.colorCount === 1) - Number(b.colorCount === 1))
    const values = variants.map(style => style.firstIndex + Math.min(Math.max(0, jewelPalette.indexOf(color)), style.colorCount - 1))
    if (chosen.colorCount > 1) {
      const paletteLen = Math.min(chosen.colorCount, jewelPalette.length)
      if (clubWardrobe) {
        swatches(`${title} color`, clubPalette, clubColorLabels, key, chosen.firstIndex, clubColorIndices.map(index => chosen.firstIndex + index))
      } else swatches(`${title} color`, jewelPalette.slice(0, paletteLen), clothingColors.slice(0, paletteLen), key, chosen.firstIndex)
    }
    choices(title, variants.map(style => style.label), key, { values, columns: 'grid-cols-3' })
  }

  function showCloseUp(active: boolean) {
    closeUp = active
    closer.setAttribute('aria-pressed', String(active))
  }

  function frameGroup() {
    showCloseUp(group === 'Hair' || group === 'Face' || group === 'Hats' || group === 'Logos' || group === 'Shoes' || group === 'More')
    turn = group === 'Logos' && printSide === 'backLogoIndex' ? Math.PI - 0.12 : group === 'Logos' || group === 'Face' ? -0.10 : -0.30
    pitch = 0.055
  }

  function tilt(amount: number) {
    pitch = Math.max(-0.4, Math.min(0.54, pitch + amount))
  }

  let firstVisit = false
  function open(setup = false) {
    if (dialog.open) return
    firstVisit = setup
    close.lastChild!.textContent = setup ? 'Enter hallucinate' : 'Done'
    if (!setup && options.scene && !reducedMotion.matches) {
      sceneCover?.remove()
      const cover = document.createElement('canvas')
      cover.className = 'pointer-events-none fixed inset-x-0 bottom-0 z-60 h-[var(--city-viewport-height)] w-dvw'
      cover.setAttribute('aria-hidden', 'true')
      cover.width = options.scene.width
      cover.height = options.scene.height
      const context = cover.getContext('2d')
      if (context) {
        context.drawImage(options.scene, 0, 0)
        document.body.append(cover)
        sceneCover = cover
        animateSceneCover(0)
      }
    }
    category = categories[0]
    group = category.groups[0]
    nickname.value = options.getNickname()
    profileStatus.textContent = ''
    history.length = 0
    undo.disabled = true
    errorMessage.hidden = true
    clubWardrobe = options.getClubWardrobe?.()
    if (clubWardrobe) group = clubGroups[0]
    menu.hidden = Boolean(clubWardrobe)
    frameGroup()
    renderGroups()
    options.onOpen()
    dialog.showModal()
    document.body.dataset.avatarDesigner = ''
    if (!reducedMotion.matches) {
      const fade = switchFade = layout.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: screenFadeDuration,
        direction: 'reverse',
        easing: screenFadeEasing
      })
      void Promise.allSettled([fade.finished]).then(() => {
        if (switchFade === fade) switchFade = undefined
      })
    }
  }
  options.trigger?.addEventListener('click', () => open(), listen)
  dialog.addEventListener('close', () => {
    delete document.body.dataset.avatarDesigner
    releaseThumbnails()
    drag = undefined
    switchFade?.cancel()
    switchFade = undefined
    layout.inert = false
    options.onClose?.()
    const cover = sceneCover
    sceneCover = undefined
    if (cover) requestAnimationFrame(() => requestAnimationFrame(() => cover.remove()))
  }, listen)
  async function closeDesigner() {
    if (layout.inert) return
    if (!clubWardrobe) saveNickname()
    if (!reducedMotion.matches) animateSceneCover(1)
    await fadeOut()
    if (dialog.open) dialog.close()
  }
  close.onclick = closeDesigner
  undo.onclick = () => {
    const previous = history.pop()
    if (!previous) return
    changeOutfit(previous, false)
    renderFields()
  }
  closer.onclick = () => showCloseUp(!closeUp)
  resetView.onclick = frameGroup

  stage.addEventListener('pointerdown', event => {
    if (event.button === 0 && event.isPrimary && event.target === stage) {
      event.preventDefault()
      stage.setPointerCapture(event.pointerId)
      stage.focus({ preventScroll: true })
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    }
  }, listen)
  stage.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) {
      turn += (event.clientX - drag.x) * 0.012
      tilt((event.clientY - drag.y) * 0.007)
      drag.x = event.clientX
      drag.y = event.clientY
    }
  }, listen)
  stage.addEventListener('lostpointercapture', () => {
    drag = undefined
  }, listen)
  stage.addEventListener('keydown', event => {
    if (event.target !== stage) return
    switch (event.key) {
      case 'ArrowLeft':
        turn -= 0.17
        break
      case 'ArrowRight':
        turn += 0.17
        break
      case 'ArrowUp':
        tilt(-0.08)
        break
      case 'ArrowDown':
        tilt(0.08)
        break
      default:
        return
    }
    event.preventDefault()
  }, listen)

  function animateSceneCover(opacity: number) {
    if (!sceneCover) return
    const from = Number(getComputedStyle(sceneCover).opacity)
    sceneFade?.cancel()
    sceneFade = sceneCover.animate([{ opacity: from }, { opacity }], { duration: screenFadeDuration, easing: screenFadeEasing, fill: 'forwards' })
  }

  async function fadeOut() {
    layout.inert = true
    const opacity = Number(getComputedStyle(layout).opacity)
    switchFade?.cancel()
    const duration = reducedMotion.matches ? 0 : screenFadeDuration
    switchFade = layout.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: screenFadeEasing, fill: 'forwards' })
    if (duration && opacity < 1) switchFade.currentTime = duration * (1 - opacity)
    await Promise.allSettled([switchFade.finished])
  }
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    if (!firstVisit) void closeDesigner()
  }, listen)

  return {
    open,
    fadeForSwitch: fadeOut,
    restoreAfterSwitch() {
      layout.inert = false
      const fade = switchFade
      if (!fade) return
      if (dialog.open && !options.signal.aborted && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        fade.reverse()
        void Promise.allSettled([fade.finished]).then(() => {
          if (switchFade === fade) {
            fade.cancel()
            switchFade = undefined
          }
        })
      } else {
        fade.cancel()
        switchFade = undefined
      }
    },
    get previewOpacity() {
      if (sceneFade?.playState === 'running') return 1
      return 1 - (switchFade?.effect?.getComputedTiming().progress ?? 0)
    },
    get active() {
      return dialog.open
    },
    nextThumbnail() {
      if (group === 'Hair' && hairCount !== options.getHair().length) renderFields()
      const thumbnail = pending.values().next().value
      if (thumbnail) {
        pending.delete(thumbnail)
        const button = thumbnail.canvas.closest('button')
        if (button) observer.unobserve(button)
      }
      return thumbnail
    },
    preview(canvas: HTMLCanvasElement) {
      const rect = frame.getBoundingClientRect()
      const ratioX = canvas.width / canvas.clientWidth
      const ratioY = canvas.height / canvas.clientHeight
      const x = Math.floor(rect.left * ratioX)
      const y = canvas.height - Math.floor(rect.bottom * ratioY)
      const width = Math.max(1, Math.floor(rect.right * ratioX) - x)
      const height = Math.max(1, canvas.height - Math.floor(rect.top * ratioY) - y)
      const style = options.getStyle()
      const age = avatarAge(style)
      const showStroller = age.stroller && !closeUp
      const showDog = hasWalkingDog(style) && !closeUp
      const center = showStroller ? 0.48 : 0
      const heading = turn - (showStroller ? 0.55 : 0)
      const dog = showDog ? createWalkingDog(position, heading) : undefined
      const elevation = pitch + (showStroller || showDog ? 0.20 : 0.045)
      target[0] = dog ? dog.position[0] * 0.5 : Math.sin(heading) * center
      const detailHeight = group === 'Shoes'
        ? 0.16
        : group === 'Bottoms'
        ? 0.34
        : group === 'Logos' || group === 'Tops' || group === 'More'
        ? 0.68
        : 0.91
      target[1] = characterHeight * age.size * (closeUp ? detailHeight : 0.57)
      target[2] = dog ? dog.position[2] * 0.5 : Math.cos(heading) * center
      const portrait = height / width
      // Leave space for the feet as they move toward the camera at low angles.
      const lowAngle = Math.max(0, -elevation) * 0.25
      // A longer studio lens keeps the head and shoes in proportion in both framings.
      const lens = 2.4
      const framing = closeUp
        ? Math.max(0.80, 0.63 * portrait) * age.size
        : showStroller || showDog
        ? Math.max(2.4, 1.58 * portrait)
        : Math.max(1.96 + lowAngle, 0.96 * portrait) * age.size
      const distance = framing * lens
      eye[0] = target[0]
      eye[1] = target[1] + Math.sin(elevation) * distance
      eye[2] = target[2] + Math.cos(elevation) * distance
      updateCameraMatrix(matrix, eye, target, width, height, lens)
      const vp = matrix.viewProjection
      const floorX = (x + (1 + vp[12] / vp[15]) * width * 0.5) / canvas.width
      const floorY = (y + (1 + vp[13] / vp[15]) * height * 0.5) / canvas.height
      const radius = 0.48 * age.size * vp[0] / vp[15] * width * 0.5
      const floorShadow = [floorX, floorY, radius / canvas.width, radius * (0.12 + 0.5 * Math.abs(Math.sin(elevation))) / canvas.height] as const
      return {
        viewport: { x, y, width, height },
        floorShadow,
        matrix: vp,
        scene: { character: { position, turn: heading, motionBlend: 0, idleClipIndex: 0, style, dog }, camera, players: [], width, height }
      }
    },
    close() {
      sceneCover?.remove()
      sceneFade?.cancel()
      releaseThumbnails()
      dialog.remove()
      delete document.body.dataset.avatarDesigner
    }
  }
}

function button(label: string, classes: string, icon = buttonIcons[label]) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = classes
  button.append(label === '↺' ? phosphorIcon(label) : label)
  if (icon) {
    const glyph = document.createElement('span')
    glyph.append(phosphorIcon(icon))
    glyph.setAttribute('aria-hidden', 'true')
    button.prepend(glyph, document.createTextNode(' '))
  }
  return button
}
