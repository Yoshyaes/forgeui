/**
 * Game Asset Studio — shared types.
 *
 * Everything in src/renderer/lib/gameassets is pure TypeScript (no DOM, no IPC)
 * except canvasIO.ts, which holds the thin canvas / data-URL adapters.
 *
 * Flow the UI is expected to follow:
 *   1. buildGameAssetRequest(...)      -> { request, postProcess, notes }
 *   2. window.forgeAPI.comfyui.generateStudio(request)     (done by the UI, not here)
 *   3. loadPixelImage(url)             -> PixelImage                    (canvasIO.ts)
 *   4. applyRecipe(image, postProcess) -> PixelImage                    (pixelOps.ts)
 *   5. optional: sliceGrid / normalizeFrames / packFrames / exporters   (spriteSheet.ts)
 */
import type { StudioModelFamily } from '../../../shared/studio'

/** ImageData-compatible RGBA8 buffer. A real `ImageData` can be passed wherever this is accepted. */
export interface PixelImage {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** [r, g, b], each 0-255. */
export type RGB = [number, number, number]

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type DitherMode = 'none' | 'bayer2' | 'bayer4' | 'bayer8' | 'floyd-steinberg'

/** dominant = most common colour in the block (crisp), center = single centre sample, average = box filter (blurry; for painted styles only). */
export type PixelSampleMode = 'dominant' | 'center' | 'average'

/**
 * flood       — remove only background connected to the image border (never punches interior holes).
 * flood-holes — flood, then also remove enclosed background-coloured regions above a minimum area
 *               (gaps between an arm and the body). Can eat subject areas that match the background.
 * chroma      — remove every pixel close to the background colour, anywhere. Use with a key colour
 *               the subject does not contain (magenta/green).
 * black-to-alpha — for glows/VFX rendered on black: brightness becomes alpha (additive-style), no hard edge.
 */
export type BackgroundMode = 'flood' | 'flood-holes' | 'chroma' | 'black-to-alpha'

/**
 * A declarative post-process recipe. Every section is optional; an empty recipe is a no-op.
 * applyRecipe runs the sections in this fixed order (which is NOT the field order a user sees):
 *
 *   seamless -> background -> defringe -> trim-to-content (when pixelate.fit === 'content')
 *   -> pixelate -> alphaThreshold -> peelFringe -> despeckle -> palette -> trim -> outline
 *   -> frame -> padPowerOfTwo -> upscale
 */
export interface PostProcessRecipe {
  /**
   * Make the image tile (makeTileable): crop a drawn frame, flatten a vignette, then cross-fade the
   * edges when a seam remains. `blend` 0..1 is the fraction of the half-size used for the fade.
   */
  seamless?: { blend?: number; trimBorder?: boolean; flatten?: boolean; keepSize?: boolean; force?: boolean }

  background?: {
    mode: BackgroundMode
    /** Hex colour, or 'auto' (default) to detect from the image border. */
    color?: string | 'auto'
    /** RGB euclidean distance 0-441 treated as background. Default 48. */
    tolerance?: number
    /** Skip removal when fewer than this fraction of border pixels match the detected colour (busy background). Default 0.5. */
    minConfidence?: number
    /**
     * Also remove darker shades of the background hue (soft cast shadows). Only takes effect when the
     * background is a saturated key colour (magenta/green/blue); ignored on white/grey/black. Default true.
     */
    removeShadows?: boolean
  }

  /** Decontaminate the 1px edge ring left by background removal into soft alpha. For non-pixel styles. */
  defringe?: boolean

  pixelate?: {
    /** Target size in real pixels of the LONGEST side. 'auto' uses detectPixelGrid and falls back to `fallbackSize`. */
    size: number | 'auto'
    fallbackSize?: number
    /** frame = downscale the whole image; content = trim to the subject first so the subject fills the grid. */
    fit?: 'frame' | 'content'
    sample?: PixelSampleMode
  }

  /** Binarise alpha: >= threshold becomes 255, else 0. */
  alphaThreshold?: number

  /**
   * Pixel styles only: after pixelation, remove up to this many rings of edge pixels that are still
   * tinted with the background colour (the pale halo left by soft source edges).
   */
  peelFringe?: number

  /** Remove opaque islands smaller than this many pixels (measured after pixelation). */
  despeckle?: number

  palette?: {
    /** Id from PALETTES (palettes.ts). 'adaptive' or omitted = derive from the image. */
    id?: string
    /** Explicit hex colours; overrides `id`. */
    colors?: string[]
    /** Cap on distinct colours in the result (transparent not counted). */
    maxColors?: number
    dither?: DitherMode
    /** 0..1, default 0.5. */
    ditherStrength?: number
  }

  /** Trim to content bounds, leaving `padding` transparent pixels. */
  trim?: { padding?: number }

  /** 1px outline. outer grows the silhouette by one pixel (canvas expands by 1 on each side); inner recolours its edge. */
  outline?: { mode: 'outer' | 'inner'; color: string }

  /** Place the result on a fixed transparent canvas (a uniform sprite cell). Larger content is clipped. */
  frame?: { width: number; height: number; anchor?: 'center' | 'bottom' }

  /** Pad (centred, transparent) to the next power-of-two on both axes. */
  padPowerOfTwo?: boolean

  /** Final integer nearest-neighbour upscale for display/export. 1 or omitted = native grid. */
  upscale?: number
}

export interface ApplyRecipeResult {
  image: PixelImage
  /** Size before the final `upscale` step — the asset's true pixel grid. */
  nativeWidth: number
  nativeHeight: number
  /** Colours of the result: every distinct opaque colour when there are at most 256, otherwise the 16 most representative. */
  palette?: RGB[]
  /** Background colour that was detected/used, when a background step ran. */
  backgroundColor?: RGB
  /** Fraction of border pixels matching the background colour. Low = removal was skipped or is unreliable. */
  backgroundConfidence?: number
  /** Human-readable warnings ("background not flat, removal skipped"). */
  warnings: string[]
}

// ---------------------------------------------------------------------------
// Catalog types
// ---------------------------------------------------------------------------

export type StyleCategory =
  | 'retro-pixel'
  | 'modern-pixel'
  | 'retro-3d'
  | 'isometric'
  | 'anime'
  | 'painted'
  | 'stylized-3d'
  | 'realistic'
  | 'flat'
  | 'craft'
  | 'line'

/** Prompt fragments for one model family. Plain data so they are easy to tune. */
export interface StylePromptTemplate {
  /** Leads the prompt: the medium / look, e.g. "16-bit pixel art". */
  medium: string
  /** Trailing style detail: rendering, palette, lighting. */
  details: string
  /** Negative prompt terms (ignored for FLUX). */
  negative: string
}

/** Style-level post-process defaults. Combined with the asset type's defaults by buildGameAssetRequest. */
export interface StylePostDefaults {
  /**
   * Real pixels across one "sprite unit" (a character). Omit for non-pixel styles. Defaults sit
   * above the era's real resolution so the result stays close to what the model drew (a smaller
   * grid drops features like eyes); `retroGrid` is the era-authentic size, offered one click away.
   */
  pixelGrid?: number
  /** Era-authentic pixelGrid (e.g. 48 for 8-bit). Omit when pixelGrid already is authentic. */
  retroGrid?: number
  paletteId?: string
  /** Colour cap for one sprite / isolated asset. */
  maxColors?: number
  /** Era-authentic colour cap that goes with retroGrid. Omit to keep maxColors. */
  retroMaxColors?: number
  /** Colour cap for full scenes, sheets and tilesets (defaults to 2x maxColors). */
  sceneMaxColors?: number
  dither?: DitherMode
  outline?: { mode: 'outer' | 'inner'; color: string }
  /** Whether background removal makes sense for this look on isolated assets. */
  removeBackground: boolean
  /** Key colour to request behind isolated assets when the style cannot use the default (monochrome / paper styles need white). */
  backgroundKey?: BackgroundKey
  /** Integer display upscale applied to pixel styles. */
  upscale?: number
}

export interface GameArtStyle {
  id: string
  name: string
  /** Lower-case search terms: "8 bit", "unreal", "ghibli"... never injected into prompts. */
  aliases: string[]
  category: StyleCategory
  /** Hardware/era label for display, e.g. "1985-1990 · 8-bit consoles". */
  era: string
  description: string
  preferredFamily: StudioModelFamily
  /** A camera the style implies (isometric, top-down, side-on). Overrides the asset type's default view. */
  view?: AssetView
  /** Per-family templates. 'sdxl-lightning' falls back to 'sdxl'; 'illustrious' falls back to 'sdxl' when absent. */
  prompts: {
    flux: StylePromptTemplate
    sdxl: StylePromptTemplate
    illustrious?: StylePromptTemplate
  }
  /** Longest-side generation size in px (multiple of 64). */
  baseSize: number
  post: StylePostDefaults
  /** Hints only — nothing depends on these being installed. */
  recommendedLoras?: string[]
}

/** Camera / view angle vocabulary shared by styles, asset types and overrides. */
export type AssetView = 'front' | 'side' | 'three-quarter' | 'back' | 'top-down' | 'isometric'

export type AssetAspect = 'square' | 'portrait' | 'landscape' | 'wide' | 'ultrawide'

export type AssetCategory = 'character' | 'item' | 'environment' | 'texture' | 'ui' | 'vfx' | 'illustration'

/** How the asset wants its background handled in the prompt. */
export type AssetBackground = 'isolated' | 'scene' | 'fill'

export interface AssetTypePrompt {
  /** Noun phrase following the style medium, e.g. "game character sprite". */
  noun: string
  /** View / layout / centring instructions. May contain {cols} {rows} {frames} {action}. */
  framing: string
  /** Extra negative terms (ignored for FLUX). */
  negative?: string
}

export interface GameAssetType {
  id: string
  name: string
  category: AssetCategory
  description: string
  /** True when diffusion cannot produce this reliably; `caveat` says why. */
  experimental?: boolean
  /** Honest limitation to show the user. May be present on non-experimental types too. */
  caveat?: string
  prompts: {
    /** Natural language (FLUX). */
    natural: AssetTypePrompt
    /** Comma-separated tags (SDXL / Illustrious / Lightning). */
    tags: AssetTypePrompt
  }
  aspect: AssetAspect
  /**
   * isolated — subject on a flat key-colour background, removed in post.
   * scene    — full-bleed scene, background kept.
   * fill     — texture/tile filling the whole frame edge to edge.
   */
  background: AssetBackground
  /** Grid layout for sheets/sets. */
  grid?: { rows: number; cols: number }
  /** Sets `tileable` on the request and adds the seamless step. */
  tileable?: boolean
  /** Longest side of the result, in style "sprite units" (style.post.pixelGrid). 1 = one character. */
  gridUnits: number
  /** content = trim to subject before pixelating; frame = keep the full frame. */
  fit: 'content' | 'frame'
  /** Where content sits in its cell: characters stand on the bottom edge, items are centred. */
  anchor: 'center' | 'bottom'
  /** View used for the {view} placeholder unless the style or an override sets one. */
  defaultView?: AssetView
  /** Force a background key colour (VFX uses black). Otherwise chosen by buildGameAssetRequest. */
  backgroundKey?: BackgroundKey
}

/** Colour of the flat background requested from the model for isolated assets. */
export type BackgroundKey = 'white' | 'black' | 'gray' | 'light-gray' | 'green' | 'magenta' | 'blue'

export type PaletteKind = 'fixed' | 'adaptive' | 'bitdepth'

export interface GamePalette {
  id: string
  name: string
  kind: PaletteKind
  description: string
  /** Hex colours '#rrggbb' for fixed palettes; empty otherwise. */
  colors: string[]
  /** Bits per channel for 'bitdepth' palettes (5 = 15-bit SNES-like colour). */
  bitsPerChannel?: number
}
