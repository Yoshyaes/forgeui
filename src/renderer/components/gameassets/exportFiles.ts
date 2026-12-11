/**
 * Game Asset Studio UI — builds the list of files written by "Export to folder".
 *
 *   kebab(text)                               "A Knight's Cape!" -> "a-knights-cape"
 *   assetBaseName(subject, styleId, w, h)     "knight-pixel-16bit-256x256"
 *   renderExportImage(processed, scale)       native image -> export-size image (+ scaled atlas)
 *   buildExportFiles(input)                   { folderName, baseName, files } for assets.saveFiles
 */
import {
  pixelImageToDataUrl,
  scaleAtlas,
  toAsepriteJson,
  toCssSprites,
  toGodotSpriteFrames,
  toJsonHash,
  toUnityJson,
  upscaleNearest,
  type Atlas,
  type PixelImage,
} from '@/lib/gameassets'

export type AtlasFormat = 'json-hash' | 'aseprite' | 'godot' | 'unity' | 'css'

export interface AtlasFormatInfo {
  id: AtlasFormat
  label: string
  /** Appended to the base name. */
  suffix: string
  /** Shown as a tooltip. `untested` formats could not be imported into the real engine by the library author. */
  hint: string
  untested?: boolean
}

export const ATLAS_FORMATS: AtlasFormatInfo[] = [
  { id: 'json-hash', label: 'JSON hash (Phaser / PixiJS)', suffix: '.json', hint: 'TexturePacker "JSON (Hash)" layout. Loads with Phaser load.atlas and PixiJS Assets.load.' },
  { id: 'aseprite', label: 'Aseprite JSON', suffix: '.aseprite.json', hint: 'Aseprite-style JSON array with frame durations and frame tags.' },
  {
    id: 'godot',
    label: 'Godot SpriteFrames (.tres)',
    suffix: '.tres',
    hint: 'Untested in engine: generated from the Godot 4 SpriteFrames text format but never imported into Godot. Check it before relying on it.',
    untested: true,
  },
  {
    id: 'unity',
    label: 'Unity JSON',
    suffix: '.unity.json',
    hint: 'Untested in engine: plain JSON (bottom-left rects, pivots, pixels per unit) for your own importer script. Unity does not read it natively.',
    untested: true,
  },
  { id: 'css', label: 'CSS sprites', suffix: '.css', hint: 'CSS classes per frame plus a steps() keyframe animation.' },
]

export function getAtlasFormat(id: AtlasFormat): AtlasFormatInfo {
  return ATLAS_FORMATS.find(f => f.id === id) ?? ATLAS_FORMATS[0]
}

export function kebab(text: string, maxLength = 48): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug.length <= maxLength) return slug
  return slug.slice(0, maxLength).replace(/-+[^-]*$/, '') || slug.slice(0, maxLength)
}

export function assetBaseName(subject: string, styleId: string, width: number, height: number): string {
  const parts = [kebab(subject) || 'asset', kebab(styleId, 32)].filter(Boolean)
  return `${parts.join('-')}-${width}x${height}`
}

export function serializeAtlas(atlas: Atlas, format: AtlasFormat): string {
  switch (format) {
    case 'aseprite':
      return toAsepriteJson(atlas)
    case 'godot':
      return toGodotSpriteFrames(atlas)
    case 'unity':
      return toUnityJson(atlas)
    case 'css':
      return toCssSprites(atlas)
    default:
      return toJsonHash(atlas)
  }
}

/** Apply the export scale to the native image (and atlas, when there is one). */
export function renderExportImage(image: PixelImage, scale: number, atlas?: Atlas): { image: PixelImage; atlas?: Atlas } {
  const s = Math.max(1, Math.floor(scale))
  return {
    image: s > 1 ? upscaleNearest(image, s) : image,
    ...(atlas ? { atlas: s > 1 ? scaleAtlas(atlas, s) : atlas } : {}),
  }
}

export interface ExportInput {
  subject: string
  styleId: string
  /** Processed image at its native grid. */
  image: PixelImage
  scale: number
  atlas?: Atlas
  atlasFormat?: AtlasFormat
  /** Original image as it came from the model / file, written untouched when `includeRaw` is set. */
  rawDataUrl?: string
  includeRaw?: boolean
}

export interface ExportFile {
  name: string
  dataUrl?: string
  text?: string
}

export interface ExportBundle {
  folderName: string
  baseName: string
  width: number
  height: number
  files: ExportFile[]
}

export function buildExportFiles(input: ExportInput): ExportBundle {
  const out = renderExportImage(input.image, input.scale, input.atlas)
  const { width, height } = out.image
  const baseName = assetBaseName(input.subject, input.styleId, width, height)
  const pngName = `${baseName}.png`
  const files: ExportFile[] = [{ name: pngName, dataUrl: pixelImageToDataUrl(out.image) }]
  if (out.atlas && input.atlasFormat) {
    const format = getAtlasFormat(input.atlasFormat)
    // Every exporter writes atlas.image into the file, so it has to be the real PNG name.
    files.push({ name: `${baseName}${format.suffix}`, text: serializeAtlas({ ...out.atlas, image: pngName }, format.id) })
  }
  if (input.includeRaw && input.rawDataUrl) files.push({ name: `source/${baseName}-original.png`, dataUrl: input.rawDataUrl })
  return { folderName: kebab(input.subject) || 'game-asset', baseName, width, height, files }
}
