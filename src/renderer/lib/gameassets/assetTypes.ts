/**
 * Game Asset Studio — asset type catalog (data only).
 *
 * GAME_ASSET_TYPES        every asset type, in display order
 * ASSET_CATEGORIES        category id -> label
 * getAssetType(id)        lookup, undefined when unknown
 * searchAssetTypes(q)     name / id / category / description substring search
 * ANIMATION_ACTIONS       actions for sprite sheets (idle, walk, run, attack, jump) with prompt phrase + default frame count
 * VIEW_PHRASES            wording for each AssetView, natural-language and tag form
 * BACKGROUND_KEYS         wording + nominal colour for each flat background key colour
 *
 * Framing strings may contain placeholders filled by buildGameAssetRequest:
 *   {view} {cols} {rows} {frames} {action}
 * Asset types never describe a rendering style — styles.ts owns that — and never describe the
 * background colour: `background` says which kind it is and buildRequest writes the sentence.
 *
 * `experimental: true` marks things a diffusion model cannot do reliably on its own; `caveat`
 * says exactly what goes wrong so the UI can show it.
 */
import type { AssetCategory, AssetView, BackgroundKey, GameAssetType } from './types'

export const ASSET_CATEGORIES: Record<AssetCategory, string> = {
  character: 'Characters',
  item: 'Items & props',
  environment: 'Environments',
  texture: 'Tiles & textures',
  ui: 'UI',
  vfx: 'VFX',
  illustration: 'Illustration',
}

export const VIEW_PHRASES: Record<AssetView, { natural: string; tags: string }> = {
  front: { natural: 'front view', tags: 'front view, facing viewer' },
  side: { natural: 'side view facing right', tags: 'side view, from side, facing right, profile' },
  'three-quarter': { natural: 'three-quarter view', tags: 'three-quarter view' },
  back: { natural: 'back view', tags: 'back view, from behind' },
  'top-down': { natural: 'top-down view seen from above', tags: 'top-down view, from above' },
  isometric: { natural: 'isometric view from above at a 30 degree angle', tags: 'isometric view, isometric' },
}

/** `rgb` is the nominal colour only; post-processing always detects the real one from the image border. */
export const BACKGROUND_KEYS: Record<BackgroundKey, { natural: string; tags: string; rgb: [number, number, number] }> = {
  white: { natural: 'pure white', tags: 'white background', rgb: [255, 255, 255] },
  black: { natural: 'pure black', tags: 'black background', rgb: [0, 0, 0] },
  gray: { natural: 'neutral medium gray', tags: 'grey background', rgb: [128, 128, 128] },
  'light-gray': { natural: 'light gray', tags: 'grey background, light grey background', rgb: [200, 200, 200] },
  green: { natural: 'bright green', tags: 'green background', rgb: [0, 255, 0] },
  magenta: { natural: 'bright magenta', tags: 'magenta background, pink background', rgb: [255, 0, 255] },
  blue: { natural: 'bright blue', tags: 'blue background', rgb: [0, 0, 255] },
}

export interface AnimationAction {
  id: string
  name: string
  /** Inserted for {action}. */
  phrase: string
  frames: number
  loop: boolean
  /** Sensible preview speed. */
  fps: number
}

export const ANIMATION_ACTIONS: AnimationAction[] = [
  { id: 'idle', name: 'Idle', phrase: 'idle breathing animation', frames: 4, loop: true, fps: 6 },
  { id: 'walk', name: 'Walk', phrase: 'walk cycle animation', frames: 6, loop: true, fps: 10 },
  { id: 'run', name: 'Run', phrase: 'run cycle animation', frames: 6, loop: true, fps: 12 },
  { id: 'attack', name: 'Attack', phrase: 'sword attack swing animation', frames: 4, loop: false, fps: 12 },
  { id: 'jump', name: 'Jump', phrase: 'jump animation from crouch to landing', frames: 4, loop: false, fps: 10 },
]

export const GAME_ASSET_TYPES: GameAssetType[] = [
  // ------------------------------------------------------------ characters
  {
    id: 'character-sprite',
    name: 'Character sprite',
    category: 'character',
    description: 'One character in one pose on a transparent background, trimmed and placed on a uniform cell.',
    prompts: {
      natural: {
        noun: 'game character sprite',
        framing: 'A single character shown once, full body from head to feet, {view}, standing pose, centered with empty space around it.',
      },
      tags: {
        noun: 'game character sprite',
        framing: 'solo, full body, {view}, standing, centered',
        negative: 'multiple characters, multiple views, cropped, out of frame, scenery, ground',
      },
    },
    defaultView: 'three-quarter',
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1,
    fit: 'content',
    anchor: 'bottom',
  },
  {
    id: 'character-turnaround',
    name: 'Character turnaround sheet',
    category: 'character',
    description: 'Front, side and back views of one character in a row, for modelling or animation reference.',
    experimental: true,
    caveat:
      'The model draws three similar characters, not three exact views of one: costume details, proportions and colours drift between views. Good as reference, not as production orthographics.',
    prompts: {
      natural: {
        noun: 'character turnaround reference sheet',
        framing:
          'The same character drawn three times side by side in a row: front view, side view and back view. Full body, neutral standing pose with arms slightly away from the body, identical outfit, proportions and colors in every view, evenly spaced with clear gaps between the figures.',
      },
      tags: {
        noun: 'character turnaround, reference sheet, character sheet',
        framing: 'multiple views, front view, side view, back view, full body, standing, same character, evenly spaced',
        negative: 'cropped, out of frame, scenery, different characters',
      },
    },
    aspect: 'wide',
    background: 'isolated',
    grid: { rows: 1, cols: 3 },
    gridUnits: 3,
    fit: 'frame',
    anchor: 'bottom',
  },
  {
    id: 'sprite-sheet',
    name: 'Sprite sheet / animation strip',
    category: 'character',
    description: 'One character repeated across a row as animation frames (idle, walk, run, attack, jump), sliced into uniform cells.',
    experimental: true,
    caveat:
      'Diffusion models do not animate. You get N plausible poses of a similar character, not a frame-consistent cycle: limb order, proportions and details change between frames and the count may be off. Expect to regenerate, hand-pick or redraw frames; slicing, re-centring and packing are reliable.',
    prompts: {
      natural: {
        noun: 'game character sprite sheet',
        framing:
          'A {action} shown as {frames} sequential frames laid out in a single horizontal row, the same character in every frame, full body, {view}, each frame the same size and evenly spaced with a clear gap between frames.',
      },
      tags: {
        noun: 'sprite sheet, game character sprite sheet',
        framing: '{action}, {frames} frames, multiple views, sequence, same character, full body, {view}, evenly spaced, in a row',
        negative: 'cropped, out of frame, scenery, different characters, overlapping',
      },
    },
    defaultView: 'side',
    aspect: 'ultrawide',
    background: 'isolated',
    grid: { rows: 1, cols: 4 },
    gridUnits: 4,
    fit: 'frame',
    anchor: 'bottom',
  },
  {
    id: 'enemy',
    name: 'Enemy / creature',
    category: 'character',
    description: 'One monster or creature on a transparent background.',
    prompts: {
      natural: {
        noun: 'game enemy creature sprite',
        framing: 'A single creature shown once, whole body visible, {view}, menacing readable pose, centered with empty space around it.',
      },
      tags: {
        noun: 'game enemy sprite, monster, creature',
        framing: 'solo, full body, {view}, centered',
        negative: 'multiple creatures, cropped, out of frame, scenery, ground',
      },
    },
    defaultView: 'three-quarter',
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1,
    fit: 'content',
    anchor: 'bottom',
  },
  {
    id: 'npc-portrait',
    name: 'NPC portrait',
    category: 'character',
    description: 'Head-and-shoulders bust for dialogue boxes and character select screens.',
    prompts: {
      natural: {
        noun: 'game character portrait',
        framing: 'Head and shoulders bust portrait of a single character, facing slightly to the side, clear readable expression, centered.',
      },
      tags: {
        noun: 'game character portrait',
        framing: 'solo, portrait, upper body, bust, looking at viewer, centered',
        negative: 'full body, multiple characters, cropped head, scenery',
      },
    },
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1,
    fit: 'content',
    anchor: 'bottom',
  },

  // ------------------------------------------------------------ items
  {
    id: 'item-icon',
    name: 'Item / inventory icon',
    category: 'item',
    description: 'A single item drawn large and readable for an inventory slot.',
    prompts: {
      natural: {
        noun: 'game inventory item icon',
        framing: 'A single object shown once, large and filling most of the frame, slightly angled for readability, bold clear silhouette, centered.',
      },
      tags: {
        noun: 'game item icon, inventory icon',
        framing: 'single object, still life, no humans, centered, bold silhouette',
        negative: 'multiple objects, hands, character, scenery, frame, border, ui',
      },
    },
    aspect: 'square',
    background: 'isolated',
    gridUnits: 0.5,
    fit: 'content',
    anchor: 'center',
  },
  {
    id: 'icon-set',
    name: 'Icon set (grid)',
    category: 'item',
    description: 'A grid of related item icons in one image, sliced into individual icons.',
    caveat:
      'The number of icons and their alignment to the grid are approximate. Slice with cell auto-detection and discard duplicates or malformed ones.',
    prompts: {
      natural: {
        noun: 'set of game inventory item icons',
        framing:
          'A collection of {frames} different separate objects arranged in a neat grid of {rows} rows and {cols} columns, each object the same size, evenly spaced with clear gaps between them, no overlapping.',
      },
      tags: {
        noun: 'game item icons, icon set, item sheet',
        framing: 'multiple objects, {frames} items, grid layout, evenly spaced, no humans, still life',
        negative: 'overlapping, hands, character, scenery, single object',
      },
    },
    aspect: 'square',
    background: 'isolated',
    grid: { rows: 4, cols: 4 },
    gridUnits: 2,
    fit: 'frame',
    anchor: 'center',
  },
  {
    id: 'weapon',
    name: 'Weapon',
    category: 'item',
    description: 'A single weapon laid out flat for use as a pickup, icon or equipment art.',
    prompts: {
      natural: {
        noun: 'game weapon asset',
        framing: 'A single weapon shown once, the whole weapon visible from end to end, laid diagonally across the frame, flat side-on profile, centered.',
      },
      tags: {
        noun: 'game weapon asset, weapon',
        framing: 'single object, no humans, weapon focus, still life, diagonal, centered',
        negative: 'hands, character, holding, multiple weapons, cropped, scenery',
      },
    },
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1,
    fit: 'content',
    anchor: 'center',
  },
  {
    id: 'prop',
    name: 'Prop / object',
    category: 'item',
    description: 'A single world object (crate, barrel, tree, chest) on a transparent background.',
    prompts: {
      natural: {
        noun: 'game prop asset',
        framing: 'A single object shown once, the whole object visible, {view}, centered with empty space around it.',
      },
      tags: {
        noun: 'game prop asset, object',
        framing: 'single object, no humans, {view}, centered',
        negative: 'character, multiple objects, cropped, scenery, room',
      },
    },
    defaultView: 'three-quarter',
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1,
    fit: 'content',
    anchor: 'bottom',
  },

  // ------------------------------------------------------------ environments
  {
    id: 'environment-background',
    name: 'Environment background',
    category: 'environment',
    description: 'A full scene backdrop with no characters, leaving the lower area readable for gameplay.',
    prompts: {
      natural: {
        noun: 'game environment background',
        framing: 'A wide scenic view filling the whole frame, no characters, no creatures, clear depth from foreground to distance, uncluttered composition.',
      },
      tags: {
        noun: 'game background, scenery, environment',
        framing: 'no humans, wide shot, landscape, depth',
        negative: 'character, person, creature, text, ui, hud, border',
      },
    },
    aspect: 'wide',
    background: 'scene',
    gridUnits: 5,
    fit: 'frame',
    anchor: 'center',
  },
  {
    id: 'parallax-layer',
    name: 'Parallax layer',
    category: 'environment',
    description: 'One horizontal band of scenery (far mountains, tree line, clouds) with empty space above, for a scrolling background stack.',
    experimental: true,
    caveat:
      'The left and right edges do not loop on their own — run make-seamless or mirror the layer before scrolling it. Layers generated separately will not match each other in palette or horizon height.',
    prompts: {
      natural: {
        noun: 'game parallax background layer',
        framing:
          'A single continuous horizontal band of scenery running along the bottom of the frame from the left edge to the right edge, seen straight from the side, with the whole area above it left completely empty, no characters.',
      },
      tags: {
        noun: 'game parallax background layer, scenery layer',
        framing: 'no humans, side view, horizontal strip, silhouette layer, wide shot',
        negative: 'character, person, sky details, sun, text, ui, border',
      },
    },
    aspect: 'ultrawide',
    background: 'isolated',
    gridUnits: 6,
    fit: 'frame',
    anchor: 'bottom',
  },
  {
    id: 'iso-building',
    name: 'Isometric building / tile',
    category: 'environment',
    description: 'A single building or terrain block in isometric view on a transparent background, for strategy and builder maps.',
    prompts: {
      natural: {
        noun: 'isometric game building asset',
        framing:
          'A single structure shown once, standing on a small square base, isometric view from above at a 30 degree angle, the whole structure visible, centered with empty space around it.',
      },
      tags: {
        noun: 'isometric game building asset',
        framing: 'isometric view, isometric, single object, no humans, building, centered',
        negative: 'perspective, side view, top-down, multiple buildings, scenery, landscape, cropped',
      },
    },
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1.5,
    fit: 'content',
    anchor: 'bottom',
  },

  // ------------------------------------------------------------ tiles & textures
  {
    id: 'tileset',
    name: 'Tileset (terrain grid)',
    category: 'texture',
    description: 'A grid of square terrain tiles in one image, sliced into individual tiles.',
    experimental: true,
    caveat:
      'Tiles come out as a plausible-looking sheet, not a working autotile set: edges of neighbouring tiles do not match, transitions and corners are not systematic, and tile boundaries rarely land exactly on the grid. Use it for individual tile ideas; build real tilesets from "Seamless tile / texture" one material at a time.',
    prompts: {
      natural: {
        noun: 'game terrain tileset',
        framing:
          'A sheet of square terrain tiles arranged in a strict grid of {rows} rows and {cols} columns, every tile the same size, tiles touching edge to edge and filling the whole frame, flat front-on view of each tile.',
      },
      tags: {
        noun: 'game tileset, terrain tiles, tile sheet',
        framing: 'grid of square tiles, {rows}x{cols} grid, no humans, flat, texture',
        negative: 'character, perspective, scenery, landscape, text, border',
      },
    },
    aspect: 'square',
    background: 'fill',
    grid: { rows: 4, cols: 4 },
    gridUnits: 2,
    fit: 'frame',
    anchor: 'center',
  },
  {
    id: 'seamless-texture',
    name: 'Seamless tile / texture',
    category: 'texture',
    description: 'One material filling the frame that repeats in both directions (ground, wall, water). Checked and fixed for seams in post.',
    prompts: {
      natural: {
        noun: 'seamless tileable game texture',
        framing:
          'A flat surface seen straight on from directly above, the material covering the entire image from edge to edge as one continuous even pattern that carries on past every side of the image, uniform flat lighting across the whole image.',
      },
      tags: {
        noun: 'seamless texture, tileable game texture',
        framing: 'top-down, flat surface, full frame, uniform pattern, no humans',
        negative: 'object, character, perspective, horizon, border, frame, vignette, shadow, text',
      },
    },
    aspect: 'square',
    background: 'fill',
    tileable: true,
    gridUnits: 1,
    fit: 'frame',
    anchor: 'center',
  },
  {
    id: 'pbr-basecolor',
    name: 'PBR base-colour texture',
    category: 'texture',
    description: 'A seamless albedo/base-colour map: the material with no baked lighting, for use in a PBR material.',
    caveat:
      'Only the base-colour map is produced. Models still bake some shading into it, and no normal/roughness/height maps are generated — derive those in a material tool.',
    prompts: {
      natural: {
        noun: 'seamless tileable material texture, albedo base color map',
        framing:
          'A flat surface photographed straight on from directly above under perfectly even diffuse lighting, the material covering the entire image from edge to edge as one continuous pattern that carries on past every side of the image, uniform brightness across the whole image, matte and shadowless.',
      },
      tags: {
        noun: 'seamless texture, albedo map, base color texture, material',
        framing: 'top-down, flat surface, full frame, even diffuse lighting, flat lighting, no humans',
        negative: 'shadows, highlights, reflections, object, perspective, horizon, border, vignette, text',
      },
    },
    aspect: 'square',
    background: 'fill',
    tileable: true,
    gridUnits: 2,
    fit: 'frame',
    anchor: 'center',
  },

  // ------------------------------------------------------------ UI
  {
    id: 'ui-element',
    name: 'UI element (button / panel / frame)',
    category: 'ui',
    description: 'A single blank button, panel or ornamental frame to cut out and use in menus.',
    caveat:
      'Models add fake text and uneven borders. Ask for it blank; borders are not guaranteed symmetric, so check before 9-slicing.',
    prompts: {
      natural: {
        noun: 'game user interface element',
        framing:
          'A single blank UI element shown once, flat straight-on front view, perfectly symmetrical, completely empty inside with no text, no letters and no icons, centered with empty space around it.',
      },
      tags: {
        noun: 'game ui element, game interface asset',
        framing: 'single object, front view, flat, symmetrical, blank, empty, no humans, centered',
        negative: 'text, letters, numbers, icons, character, perspective, multiple, scenery',
      },
    },
    aspect: 'square',
    background: 'isolated',
    gridUnits: 1.5,
    fit: 'content',
    anchor: 'center',
  },

  // ------------------------------------------------------------ VFX
  {
    id: 'vfx-strip',
    name: 'VFX frame strip',
    category: 'vfx',
    description: 'An effect (explosion, slash, magic burst) as a row of frames on black, converted to alpha by brightness.',
    experimental: true,
    caveat:
      'Frames are independent drawings of the effect at different sizes, not a simulated sequence: timing and shape continuity are rough and the frame count may be off. Usable for short impacts and bursts; not for smooth loops.',
    prompts: {
      natural: {
        noun: 'game visual effect sprite sheet',
        framing:
          'A {frames} frame animation sequence laid out in a single horizontal row, showing the effect growing from a small spark on the left to its full size and then fading out on the right, each frame the same size and evenly spaced with clear gaps between frames.',
      },
      tags: {
        noun: 'game vfx sprite sheet, effect animation frames',
        framing: '{frames} frames, sequence, in a row, evenly spaced, no humans, glowing',
        negative: 'character, scenery, ground, text, overlapping',
      },
    },
    aspect: 'ultrawide',
    background: 'isolated',
    backgroundKey: 'black',
    grid: { rows: 1, cols: 6 },
    gridUnits: 6,
    fit: 'frame',
    anchor: 'center',
  },

  // ------------------------------------------------------------ illustration
  {
    id: 'card-art',
    name: 'Card art',
    category: 'illustration',
    description: 'A portrait-format illustration for a trading/deck-building card, subject in the upper two thirds.',
    prompts: {
      natural: {
        noun: 'trading card game illustration',
        framing: 'Dramatic full-bleed illustration filling the whole frame, the main subject large in the upper two thirds, dynamic composition, no card frame, no border, no text.',
      },
      tags: {
        noun: 'trading card game illustration, card art',
        framing: 'dynamic composition, dramatic lighting, detailed background',
        negative: 'card frame, border, text, letters, ui',
      },
    },
    aspect: 'portrait',
    background: 'scene',
    gridUnits: 2,
    fit: 'frame',
    anchor: 'center',
  },
  {
    id: 'concept-art',
    name: 'Concept art',
    category: 'illustration',
    description: 'Exploratory key art for a character, place or prop — a mood and design reference, not an in-game asset.',
    prompts: {
      natural: {
        noun: 'game concept art',
        framing: 'Polished production concept art filling the whole frame, clear focal point, strong composition and mood, no text.',
      },
      tags: {
        noun: 'game concept art',
        framing: 'strong composition, clear focal point, atmospheric',
        negative: 'text, letters, border, ui, watermark',
      },
    },
    aspect: 'landscape',
    background: 'scene',
    gridUnits: 4,
    fit: 'frame',
    anchor: 'center',
  },
]

const ASSET_BY_ID = new Map(GAME_ASSET_TYPES.map(a => [a.id, a]))

export function getAssetType(id: string | undefined): GameAssetType | undefined {
  return id ? ASSET_BY_ID.get(id) : undefined
}

export function getAnimationAction(id: string | undefined): AnimationAction | undefined {
  return ANIMATION_ACTIONS.find(a => a.id === id)
}

/** Case-insensitive search over name, id, category label and description. Every word must match. Empty query returns all. */
export function searchAssetTypes(query: string): GameAssetType[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return GAME_ASSET_TYPES.slice()
  return GAME_ASSET_TYPES.filter(a => {
    const hay = [a.name, a.id, ASSET_CATEGORIES[a.category], a.description].join(' | ').toLowerCase()
    return words.every(w => hay.includes(w))
  })
}
