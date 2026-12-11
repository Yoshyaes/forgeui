/**
 * Studio style library — curated, general-purpose looks for the Studio generation path.
 *
 * PURE DATA + LOOKUPS. No node/electron imports, so both the main process and the
 * renderer can import this file directly.
 *
 * Authoring rules (enforced by StudioStyles.test.ts):
 *  - Looks are described generically (techniques, media, eras). No living artists,
 *    studios or brand names inside prompt text.
 *  - Every style carries affixes for every model family, because each family wants
 *    to be prompted differently:
 *      flux            natural-language; prefix usually binds to the subject ("Watercolor painting of ")
 *      sdxl            comma-separated descriptive phrases + a real negative
 *      illustrious     danbooru-style tags + tag negatives
 *      sdxl-lightning  same positive as sdxl, short negative (derived unless overridden)
 *  - Prefix convention (all families): a prefix that ENDS WITH A SPACE is glued straight
 *    onto the user's prompt ("Watercolor painting of " + prompt); otherwise it is joined
 *    like any other term (", " for tag families, ". " for flux).
 *  - Suffix / negative are comma-separated terms. Terms must not contain commas.
 *  - Parentheses are prompt-weight syntax in ComfyUI, so literal danbooru qualifiers are
 *    written escaped: "watercolor \\(medium\\)".
 *
 * Game-asset styles (pixel art, sprites, tilesets) deliberately live elsewhere
 * (src/renderer/lib/gameassets/).
 */
import type { StudioModelFamily } from '../../shared/studio'

export type StudioStyleCategory = 'photography' | 'illustration' | '3d' | 'design' | 'stylized'

/** Broad medium, used by the prompt compiler to pick subject-aware additions. */
export type StudioStyleMedium = 'photo' | 'art' | 'anime' | '3d' | 'design'

export interface StudioStyleFamilyPrompt {
  /** Placed before the user's prompt. Ends with a space => glued directly onto the prompt. */
  prefix: string
  /** Comma-separated terms placed after the user's prompt. */
  suffix: string
  /** Comma-separated negative terms. Always '' for flux (negative is ignored there). */
  negative: string
}

export interface StudioStyleRecommended {
  /** Labels from STUDIO_ASPECT_RATIOS, best first. */
  aspectRatios?: string[]
  /** Absolute FLUX distilled-guidance suggestion (engine default is ~3.5). */
  guidance?: number
  /** Relative CFG nudge for the sdxl-based families (e.g. -1 for softer, +1 for stricter). */
  cfgNudge?: number
}

export interface StudioStyle {
  id: string
  name: string
  category: StudioStyleCategory
  /** One line, shown in the style picker. */
  description: string
  /** Family this look works best on; used by the engine when model is 'auto'. */
  preferredFamily: StudioModelFamily
  medium: StudioStyleMedium
  /** Deliberately simple look: the compiler must not append "highly detailed"-type terms. */
  lowDetail?: boolean
  prompts: Record<StudioModelFamily, StudioStyleFamilyPrompt>
  recommended?: StudioStyleRecommended
}

export const STUDIO_STYLE_CATEGORIES: ReadonlyArray<{ id: StudioStyleCategory; name: string; description: string }> = [
  { id: 'photography', name: 'Photography', description: 'Camera-real looks: portraits, products, places, film' },
  { id: 'illustration', name: 'Illustration', description: 'Drawn and painted media, from anime to oil paint' },
  { id: '3d', name: '3D', description: 'Rendered looks: clay, dioramas, low-poly, voxels' },
  { id: 'design', name: 'Design', description: 'Logos, icons, posters, stickers, patterns, UI' },
  { id: 'stylized', name: 'Stylized', description: 'Strong aesthetic treatments that work on any subject' },
]

// ---------------------------------------------------------------------------
// Authoring helper
// ---------------------------------------------------------------------------

/** [prefix, suffix] for flux; [prefix, suffix, negative] for the others. */
type FluxSpec = [prefix: string, suffix: string]
type TagSpec = [prefix: string, suffix: string, negative: string]

interface StyleSpec {
  flux: FluxSpec
  sdxl: TagSpec
  illustrious: TagSpec
  /** Override for sdxl-lightning. Default: sdxl positive + first few sdxl negative terms. */
  lightning?: TagSpec
  medium?: StudioStyleMedium
  lowDetail?: boolean
  recommended?: StudioStyleRecommended
}

const CATEGORY_MEDIUM: Record<StudioStyleCategory, StudioStyleMedium> = {
  photography: 'photo',
  illustration: 'art',
  '3d': '3d',
  design: 'design',
  stylized: 'art',
}

/** Distilled 8-step models run at low CFG where long negatives do little — keep the first few terms. */
const LIGHTNING_NEGATIVE_TERMS = 5

function shortNegative(negative: string): string {
  return negative
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)
    .slice(0, LIGHTNING_NEGATIVE_TERMS)
    .join(', ')
}

function def(
  id: string,
  name: string,
  category: StudioStyleCategory,
  description: string,
  preferredFamily: StudioModelFamily,
  spec: StyleSpec
): StudioStyle {
  const lightning: TagSpec = spec.lightning ?? [spec.sdxl[0], spec.sdxl[1], shortNegative(spec.sdxl[2])]
  return {
    id,
    name,
    category,
    description,
    preferredFamily,
    medium: spec.medium ?? CATEGORY_MEDIUM[category],
    ...(spec.lowDetail ? { lowDetail: true } : {}),
    prompts: {
      flux: { prefix: spec.flux[0], suffix: spec.flux[1], negative: '' },
      sdxl: { prefix: spec.sdxl[0], suffix: spec.sdxl[1], negative: spec.sdxl[2] },
      illustrious: { prefix: spec.illustrious[0], suffix: spec.illustrious[1], negative: spec.illustrious[2] },
      'sdxl-lightning': { prefix: lightning[0], suffix: lightning[1], negative: lightning[2] },
    },
    ...(spec.recommended ? { recommended: spec.recommended } : {}),
  }
}

// Shared negative fragments (plain strings so each style stays readable and tunable).
const NOT_PHOTO = 'cartoon, illustration, painting, drawing, anime, 3d render, cgi'
const NOT_PHOTO_TAGS = 'anime coloring, flat color, sketch, lineart, chibi'
const NOT_REAL = 'photograph, photorealistic, realistic, 3d render'
const NOT_REAL_TAGS = 'photorealistic, realistic, 3d, photo \\(medium\\)'

// ---------------------------------------------------------------------------
// The library
// ---------------------------------------------------------------------------

export const STUDIO_STYLES: StudioStyle[] = [
  // ======================= PHOTOGRAPHY =======================
  def('photo-portrait', 'Portrait Photo', 'photography', 'Flattering natural-light portrait with a soft, blurred background', 'sdxl', {
    flux: ['Portrait photograph of ', 'shot on an 85mm lens at f/1.8, soft window light, shallow depth of field, natural skin texture, softly blurred background'],
    sdxl: ['portrait photograph', '85mm lens, f/1.8, soft natural window light, shallow depth of field, detailed skin texture, creamy bokeh, catchlights in the eyes', `${NOT_PHOTO}, plastic skin, airbrushed, oversaturated, harsh flash`],
    illustrious: ['', 'realistic, photorealistic, portrait, upper body, depth of field, blurry background, soft lighting, looking at viewer', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['4:5', '3:4', '2:3'], guidance: 2.8 },
  }),
  def('photo-cinematic', 'Cinematic Still', 'photography', 'Widescreen movie frame with moody, motivated lighting and a graded palette', 'sdxl', {
    flux: ['Cinematic film still of ', 'anamorphic widescreen framing, shallow depth of field, moody motivated lighting, subtle film grain, rich teal and amber color grade'],
    sdxl: ['cinematic film still', 'anamorphic lens, shallow depth of field, moody motivated lighting, volumetric haze, subtle film grain, rich color grading, dramatic composition', `${NOT_PHOTO}, flat lighting, snapshot, overexposed, amateur`],
    illustrious: ['', 'realistic, cinematic lighting, depth of field, film grain, letterboxed, dramatic lighting, chromatic aberration', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['21:9', '16:9', '3:2'], guidance: 3 },
  }),
  def('photo-product', 'Product Shot', 'photography', 'Clean studio product photography on a seamless backdrop', 'flux', {
    flux: ['Professional studio product photograph of ', 'centered on a seamless backdrop, softbox lighting with gentle gradient reflections, crisp edges, soft contact shadow, commercial advertising quality'],
    sdxl: ['studio product photography', 'seamless backdrop, softbox lighting, gentle gradient reflections, crisp edges, soft contact shadow, commercial advertising photo, centered composition', `${NOT_PHOTO}, cluttered background, harsh shadows, fingerprints, dust, people, hands`],
    illustrious: ['', 'realistic, photorealistic, still life, simple background, gradient background, studio lighting, reflection, shadow', `${NOT_PHOTO_TAGS}, messy background`],
    recommended: { aspectRatios: ['1:1', '4:5', '4:3'], guidance: 3.5 },
  }),
  def('photo-street', 'Street Photography', 'photography', 'Candid documentary moment in available city light', 'flux', {
    flux: ['Candid street photograph of ', 'shot on a 35mm lens, available light, authentic unposed moment, layered urban background, documentary feel, natural color'],
    sdxl: ['candid street photography', '35mm lens, available light, unposed moment, layered urban background, documentary style, natural color, slight motion', `${NOT_PHOTO}, studio lighting, posed, staged, oversaturated`],
    illustrious: ['', 'realistic, photorealistic, street, city, outdoors, candid, depth of field, natural lighting', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['3:2', '4:3', '2:3'], guidance: 2.5 },
  }),
  def('photo-macro', 'Macro', 'photography', 'Extreme close-up with razor-thin focus and fine surface detail', 'flux', {
    flux: ['Extreme macro photograph of ', 'shot on a 100mm macro lens, razor-thin plane of focus, intricate surface detail, soft diffused light, smooth out-of-focus background'],
    sdxl: ['macro photography', 'extreme close-up, 100mm macro lens, razor-thin depth of field, intricate surface detail, soft diffused light, smooth bokeh background', `${NOT_PHOTO}, wide shot, everything in focus, motion blur`],
    illustrious: ['', 'realistic, photorealistic, macro, close-up, depth of field, blurry background, bokeh', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['1:1', '3:2', '4:3'], guidance: 3 },
  }),
  def('photo-film-analog', 'Analog Film', 'photography', 'Warm 35mm color-negative look with grain and gentle halation', 'sdxl', {
    flux: ['Analog 35mm film photograph of ', 'color negative film look, visible fine grain, soft halation around highlights, slightly faded warm tones, imperfect natural exposure'],
    sdxl: ['analog 35mm film photograph', 'color negative film, visible fine grain, soft halation, slightly faded warm tones, natural imperfect exposure, nostalgic mood', `${NOT_PHOTO}, digital look, oversharpened, hdr, clean noise-free, neon colors`],
    illustrious: ['', 'realistic, photo \\(medium\\), film grain, retro, muted color, soft focus, natural lighting', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['3:2', '2:3', '4:3'], guidance: 2.5, cfgNudge: -0.5 },
  }),
  def('photo-fashion-editorial', 'Fashion Editorial', 'photography', 'High-end magazine fashion shoot with bold styling and sculpted light', 'sdxl', {
    flux: ['High-fashion editorial photograph of ', 'confident pose, bold styling, sculpted studio lighting with a crisp key light, refined color palette, glossy magazine quality'],
    sdxl: ['high-fashion editorial photograph', 'confident pose, bold styling, sculpted studio lighting, crisp key light, refined color palette, magazine spread, medium format look', `${NOT_PHOTO}, casual snapshot, plain clothing, flat lighting, plastic skin`],
    illustrious: ['', 'realistic, photorealistic, fashion, model pose, studio lighting, full body, magazine cover style', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['4:5', '2:3', '3:4'], guidance: 3 },
  }),
  def('photo-architecture', 'Architecture', 'photography', 'Straight, clean architectural photography with corrected verticals', 'flux', {
    flux: ['Architectural photograph of ', 'shot on a tilt-shift lens with perfectly straight verticals, clean geometric composition, balanced natural light, crisp material detail'],
    sdxl: ['architectural photography', 'tilt-shift lens, straight verticals, clean geometric composition, balanced natural light, crisp material detail, wide angle', `${NOT_PHOTO}, distorted perspective, converging verticals, cluttered, crooked horizon`],
    illustrious: ['', 'realistic, photorealistic, architecture, building, scenery, wide shot, natural lighting', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['3:2', '4:5', '16:9'], guidance: 3.5 },
  }),
  def('photo-food', 'Food Photography', 'photography', 'Appetizing editorial food shot with soft side light', 'flux', {
    flux: ['Editorial food photograph of ', 'soft diffused side light, shallow depth of field, fresh appetizing textures, thoughtful plating and props, restaurant menu quality'],
    sdxl: ['editorial food photography', 'soft diffused side light, shallow depth of field, fresh appetizing textures, thoughtful plating, styled props, restaurant menu photo', `${NOT_PHOTO}, unappetizing, greasy, messy, harsh flash, plastic looking`],
    illustrious: ['', 'realistic, photorealistic, food focus, still life, depth of field, soft lighting, blurry background', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['4:5', '1:1', '3:2'], guidance: 3 },
  }),
  def('photo-landscape', 'Landscape', 'photography', 'Sweeping natural vista with deep focus and dramatic light', 'flux', {
    flux: ['Landscape photograph of ', 'wide-angle lens, deep focus from foreground to horizon, dramatic natural light, layered atmospheric depth, rich but natural color'],
    sdxl: ['landscape photography', 'wide-angle lens, deep focus, dramatic natural light, layered atmospheric depth, foreground interest, rich natural color', `${NOT_PHOTO}, oversaturated, hdr halos, flat light, tilted horizon`],
    illustrious: ['', 'realistic, photorealistic, scenery, landscape, outdoors, wide shot, natural lighting, atmospheric perspective', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['16:9', '3:2', '21:9'], guidance: 3 },
  }),
  def('photo-aerial', 'Aerial', 'photography', 'Top-down or high-angle drone view that turns terrain into pattern', 'flux', {
    flux: ['Aerial drone photograph of ', 'seen from high above, strong graphic shapes and patterns in the terrain, long shadows, crisp detail across the whole frame'],
    sdxl: ['aerial drone photography', "bird's-eye view, high altitude, graphic terrain patterns, long shadows, crisp detail across the frame", `${NOT_PHOTO}, ground level view, eye level, blurry, tilted horizon`],
    illustrious: ['', 'realistic, photorealistic, from above, aerial view, scenery, outdoors, wide shot', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['4:3', '16:9', '1:1'], guidance: 3 },
  }),
  def('photo-black-white', 'Black & White', 'photography', 'Fine-art monochrome with deep blacks and a full tonal range', 'sdxl', {
    flux: ['Black and white fine-art photograph of ', 'monochrome with deep blacks and a full tonal range, strong directional light, fine silver-gelatin grain, timeless composition'],
    sdxl: ['black and white fine-art photograph', 'monochrome, deep blacks, full tonal range, strong directional light, fine silver-gelatin grain, timeless composition', `${NOT_PHOTO}, color, sepia, washed out, flat contrast`],
    illustrious: ['', 'realistic, photo \\(medium\\), monochrome, greyscale, high contrast, film grain, dramatic lighting', `${NOT_PHOTO_TAGS}, colorful`],
    recommended: { aspectRatios: ['4:5', '3:2', '1:1'], guidance: 3 },
  }),
  def('photo-wildlife', 'Wildlife', 'photography', 'Telephoto animal portrait in natural habitat', 'flux', {
    flux: ['Wildlife photograph of ', 'shot on a long telephoto lens, tack-sharp eyes, natural habitat softly blurred behind, warm low-angle natural light'],
    sdxl: ['wildlife photography', 'telephoto lens, tack-sharp eyes, softly blurred natural habitat, warm low-angle natural light, fine fur and feather detail', `${NOT_PHOTO}, zoo enclosure, fence, taxidermy, motion blur`],
    illustrious: ['', 'realistic, photorealistic, animal focus, nature, outdoors, depth of field, blurry background', NOT_PHOTO_TAGS],
    recommended: { aspectRatios: ['3:2', '4:3', '16:9'], guidance: 3 },
  }),

  // ======================= ILLUSTRATION =======================
  def('anime', 'Anime', 'illustration', 'Modern TV-anime look with clean lines and cel shading', 'illustrious', {
    medium: 'anime',
    flux: ['Modern anime illustration of ', 'clean confident linework, cel shading with crisp shadows, vibrant colors, expressive eyes, detailed background'],
    sdxl: ['modern anime illustration', 'clean linework, cel shading, vibrant colors, expressive eyes, detailed background, key visual', `${NOT_REAL}, western cartoon, rough sketch, muddy colors`],
    illustrious: ['', 'anime coloring, anime screencap, cel shading, vibrant colors, detailed background', NOT_REAL_TAGS],
    recommended: { aspectRatios: ['2:3', '3:4', '16:9'] },
  }),
  def('anime-retro', 'Retro Anime', 'illustration', 'Hand-inked cel animation look from the late 80s and 90s', 'illustrious', {
    medium: 'anime',
    flux: ['Retro 1990s cel-animation style illustration of ', 'hand-inked outlines, flat painted cels, slightly muted colors, soft analog video grain, nostalgic broadcast-era look'],
    sdxl: ['retro 1990s cel animation illustration', 'hand-inked outlines, flat painted cels, slightly muted colors, soft analog grain, nostalgic broadcast-era look', `${NOT_REAL}, modern digital shading, glossy gradients`],
    illustrious: ['', 'retro artstyle, 1990s \\(style\\), anime screencap, anime coloring, film grain, muted color', `${NOT_REAL_TAGS}, glossy`],
    recommended: { aspectRatios: ['4:3', '3:4', '1:1'] },
  }),
  def('anime-film-painted', 'Painted Anime Film', 'illustration', 'Hand-painted animated-feature look with lush gouache backgrounds', 'illustrious', {
    medium: 'anime',
    flux: ['Hand-painted animated feature film still of ', 'lush gouache-painted background, soft natural daylight, gentle warm color palette, simple expressive character design, tranquil storybook atmosphere'],
    sdxl: ['hand-painted animated film still', 'lush gouache background painting, soft natural daylight, gentle warm color palette, simple expressive character design, tranquil storybook atmosphere', `${NOT_REAL}, harsh shading, neon colors, dark and gritty`],
    illustrious: ['', 'anime screencap, traditional media, painterly, scenery, soft lighting, pastel colors, detailed background, cloud', `${NOT_REAL_TAGS}, dark, harsh shadows`],
    recommended: { aspectRatios: ['16:9', '3:2', '4:3'], cfgNudge: -0.5 },
  }),
  def('manga', 'Manga', 'illustration', 'Black-and-white manga page art with screentone shading', 'illustrious', {
    medium: 'anime',
    flux: ['Black and white manga illustration of ', 'crisp ink linework, screentone shading, dynamic composition, expressive faces, high-contrast blacks on white paper'],
    sdxl: ['black and white manga illustration', 'crisp ink linework, screentone shading, dynamic composition, expressive faces, high contrast, white paper', `${NOT_REAL}, color, grey wash, blurry lines`],
    illustrious: ['', 'monochrome, greyscale, manga, screentone, ink, lineart, high contrast', `${NOT_REAL_TAGS}, color, colorful`],
    recommended: { aspectRatios: ['2:3', '3:4', '1:1'] },
  }),
  def('chibi', 'Chibi', 'illustration', 'Cute super-deformed characters with big heads and simple shapes', 'illustrious', {
    lowDetail: true,
    medium: 'anime',
    flux: ['Cute chibi-style illustration of ', 'super-deformed proportions with a large head and small body, big sparkling eyes, simple rounded shapes, soft pastel colors, clean outlines'],
    sdxl: ['cute chibi illustration', 'super-deformed proportions, large head, small body, big sparkling eyes, simple rounded shapes, soft pastel colors, clean outlines', `${NOT_REAL}, realistic proportions, scary, gritty`],
    illustrious: ['', 'chibi, cute, simple background, big head, sparkling eyes, pastel colors, full body', `${NOT_REAL_TAGS}, realistic proportions`],
    recommended: { aspectRatios: ['1:1', '4:5'] },
  }),
  def('comic-book', 'Comic Book', 'illustration', 'Bold inked superhero-comic art with halftone color', 'flux', {
    flux: ['Comic book illustration of ', 'bold black ink outlines, dynamic foreshortened pose, flat saturated colors with halftone dot shading, dramatic action composition'],
    sdxl: ['comic book illustration', 'bold black ink outlines, dynamic pose, flat saturated colors, halftone dot shading, dramatic action composition, printed comic look', `${NOT_REAL}, soft painterly shading, pastel, blurry`],
    illustrious: ['', 'western comics \\(style\\), comic, bold outline, halftone, flat color, dynamic pose, high contrast', NOT_REAL_TAGS],
    recommended: { aspectRatios: ['2:3', '3:4', '1:1'] },
  }),
  def('childrens-book', "Children's Book", 'illustration', 'Warm, friendly picture-book illustration with soft textures', 'flux', {
    lowDetail: true,
    flux: ["Children's picture book illustration of ", 'soft rounded shapes, warm friendly colors, gentle hand-painted texture, simple charming characters, cozy inviting mood'],
    sdxl: ["children's picture book illustration", 'soft rounded shapes, warm friendly colors, gentle hand-painted texture, simple charming characters, cozy mood, whimsical', `${NOT_REAL}, scary, dark, gritty, sharp edges, complex detail`],
    illustrious: ['', 'storybook illustration, traditional media, soft colors, pastel colors, cute, simple shapes, warm lighting', `${NOT_REAL_TAGS}, dark, horror`],
    recommended: { aspectRatios: ['4:3', '1:1', '3:2'], cfgNudge: -0.5 },
  }),
  def('watercolor', 'Watercolor', 'illustration', 'Loose transparent washes on textured paper', 'sdxl', {
    flux: ['Watercolor painting of ', 'loose transparent washes, soft wet-on-wet color bleeds, visible cold-press paper texture, delicate pencil underdrawing, white paper left showing'],
    sdxl: ['watercolor painting', 'loose transparent washes, wet-on-wet color bleeds, cold-press paper texture, delicate pencil underdrawing, soft edges, white paper showing', `${NOT_REAL}, digital art, hard edges, opaque paint, vector`],
    illustrious: ['', 'watercolor \\(medium\\), traditional media, painting \\(medium\\), soft colors, paper texture, color bleed', `${NOT_REAL_TAGS}, digital media, hard shading`],
    recommended: { aspectRatios: ['4:5', '3:4', '1:1'], cfgNudge: -0.5 },
  }),
  def('ink-drawing', 'Ink Drawing', 'illustration', 'Pen-and-ink with cross-hatching and confident line', 'sdxl', {
    flux: ['Pen and ink drawing of ', 'confident black linework on white paper, cross-hatched shading, varied line weight, fine hand-drawn detail, no color'],
    sdxl: ['pen and ink drawing', 'black ink on white paper, cross-hatching, varied line weight, fine hand-drawn detail, monochrome', `${NOT_REAL}, color, grey gradients, soft shading, blurry`],
    illustrious: ['', 'ink \\(medium\\), traditional media, monochrome, hatching \\(texture\\), lineart, white background', `${NOT_REAL_TAGS}, colorful, soft shading`],
    recommended: { aspectRatios: ['1:1', '4:5', '3:4'] },
  }),
  def('ink-wash', 'Ink Wash', 'illustration', 'East Asian brush-and-ink wash painting with generous empty space', 'sdxl', {
    lowDetail: true,
    flux: ['Traditional ink wash painting of ', 'expressive brush strokes, graded washes of black ink, generous empty space, rice paper texture, quiet contemplative mood'],
    sdxl: ['traditional ink wash painting', 'expressive brush strokes, graded black ink washes, generous negative space, rice paper texture, minimal, contemplative', `${NOT_REAL}, saturated colors, cluttered, hard outlines`],
    illustrious: ['', 'ink wash painting, sumi-e, traditional media, monochrome, brush stroke, negative space', `${NOT_REAL_TAGS}, colorful, cluttered`],
    recommended: { aspectRatios: ['2:3', '3:4', '1:1'], cfgNudge: -0.5 },
  }),
  def('oil-painting', 'Oil Painting', 'illustration', 'Classical oil on canvas with visible brushwork and rich light', 'sdxl', {
    flux: ['Classical oil painting of ', 'visible brushstrokes and impasto texture on canvas, rich deep colors, dramatic chiaroscuro lighting, old-master composition'],
    sdxl: ['classical oil painting', 'visible brushstrokes, impasto texture, canvas weave, rich deep colors, chiaroscuro lighting, old-master composition', `${NOT_REAL}, digital art, flat color, vector, smooth plastic`],
    illustrious: ['', 'oil painting \\(medium\\), traditional media, painterly, impasto, dramatic lighting, realistic proportions', 'photo \\(medium\\), 3d, flat color, anime coloring'],
    recommended: { aspectRatios: ['4:5', '3:4', '4:3'] },
  }),
  def('gouache', 'Gouache', 'illustration', 'Matte opaque paint with flat shapes and a mid-century feel', 'sdxl', {
    lowDetail: true,
    flux: ['Gouache painting of ', 'matte opaque paint, flat simplified shapes with visible dry-brush edges, limited harmonious palette, textured paper, mid-century illustration feel'],
    sdxl: ['gouache painting', 'matte opaque paint, flat simplified shapes, dry-brush edges, limited harmonious palette, textured paper, mid-century illustration', `${NOT_REAL}, glossy, digital gradients, hard vector edges`],
    illustrious: ['', 'gouache \\(medium\\), traditional media, painting \\(medium\\), flat color, limited palette, paper texture', `${NOT_REAL_TAGS}, glossy`],
    recommended: { aspectRatios: ['4:5', '1:1', '3:4'], cfgNudge: -0.5 },
  }),
  def('digital-painting', 'Digital Painting', 'illustration', 'Polished painterly digital illustration with soft rendered light', 'sdxl', {
    flux: ['Polished digital painting of ', 'painterly brushwork with soft blended edges, carefully rendered light and shadow, rich color harmony, strong focal point'],
    sdxl: ['polished digital painting', 'painterly brushwork, soft blended edges, rendered light and shadow, rich color harmony, strong focal point, illustration', `${NOT_REAL}, flat color, rough sketch, line art`],
    illustrious: ['', 'digital painting, painterly, soft shading, detailed background, dramatic lighting', NOT_REAL_TAGS],
    recommended: { aspectRatios: ['2:3', '4:5', '16:9'] },
  }),
  def('concept-art', 'Concept Art', 'illustration', 'Production-style environment and design painting with strong mood', 'sdxl', {
    flux: ['Production concept art of ', 'painterly matte-painting style, strong silhouette and clear focal point, atmospheric perspective, cinematic lighting, sense of scale'],
    sdxl: ['production concept art', 'matte painting, strong silhouette, clear focal point, atmospheric perspective, cinematic lighting, sense of scale, painterly', `${NOT_REAL}, flat color, chibi, cluttered, amateur`],
    illustrious: ['', 'concept art, scenery, painterly, atmospheric perspective, cinematic lighting, wide shot, detailed background', NOT_REAL_TAGS],
    recommended: { aspectRatios: ['16:9', '21:9', '3:2'] },
  }),
  def('fantasy-art', 'Fantasy Art', 'illustration', 'Epic painted high-fantasy illustration with luminous light', 'sdxl', {
    flux: ['Epic fantasy illustration of ', 'richly painted in a classic high-fantasy book-cover style, luminous magical light, ornate detail, sweeping dramatic composition'],
    sdxl: ['epic fantasy illustration', 'classic high-fantasy book cover painting, luminous magical light, ornate detail, sweeping dramatic composition, rich colors', `${NOT_REAL}, modern setting, sci-fi, flat color, minimal`],
    illustrious: ['', 'fantasy, painterly, magic, glowing, ornate, dramatic lighting, detailed background, epic', NOT_REAL_TAGS],
    recommended: { aspectRatios: ['2:3', '4:5', '16:9'] },
  }),
  def('scifi-art', 'Sci-Fi Art', 'illustration', 'Hard-surface science-fiction illustration with vast scale', 'flux', {
    flux: ['Science fiction illustration of ', 'sleek hard-surface design, vast sense of scale, cool atmospheric lighting with glowing accents, detailed futuristic technology'],
    sdxl: ['science fiction illustration', 'sleek hard-surface design, vast scale, cool atmospheric lighting, glowing accents, detailed futuristic technology, painterly', `${NOT_REAL}, medieval, fantasy, rustic, flat color`],
    illustrious: ['', 'science fiction, mecha, futuristic, glowing, cinematic lighting, detailed background, scenery', NOT_REAL_TAGS],
    lightning: ['science fiction illustration', 'sleek hard-surface design, vast scale, cool atmospheric lighting, glowing accents, futuristic technology', 'photograph, realistic, medieval, flat color'],
    recommended: { aspectRatios: ['16:9', '21:9', '2:3'] },
  }),
  def('vector-flat', 'Flat Vector', 'illustration', 'Clean geometric vector illustration with flat color', 'flux', {
    medium: 'design',
    flux: ['Flat vector illustration of ', 'clean geometric shapes, solid flat colors with no gradients, limited modern palette, crisp edges, simple minimal composition'],
    sdxl: ['flat vector illustration', 'clean geometric shapes, solid flat colors, limited modern palette, crisp edges, simple minimal composition', `${NOT_REAL}, gradients, texture, shading, detailed, sketch`],
    illustrious: ['', 'vector art, flat color, simple background, no lineart, limited palette, minimalism', `${NOT_REAL_TAGS}, gradient, shading, sketch`],
    recommended: { aspectRatios: ['1:1', '4:3', '16:9'], guidance: 4 },
  }),
  def('line-art', 'Line Art', 'illustration', 'Pure clean outlines on white with no shading', 'flux', {
    medium: 'design',
    flux: ['Clean line art drawing of ', 'uniform black outlines on a pure white background, no shading and no color, elegant continuous contours, coloring-page clarity'],
    sdxl: ['clean line art drawing', 'uniform black outlines, pure white background, monochrome, unshaded, elegant contours, coloring page', `${NOT_REAL}, color, shading, grey, gradients, hatching, sketchy lines`],
    illustrious: ['', 'lineart, monochrome, white background, simple background, clean lines, no shading', `${NOT_REAL_TAGS}, color, shading, sketch`],
    recommended: { aspectRatios: ['1:1', '4:5', '3:4'], guidance: 4 },
  }),
  def('pencil-sketch', 'Pencil Sketch', 'illustration', 'Graphite sketchbook drawing with soft tonal shading', 'sdxl', {
    lowDetail: true,
    flux: ['Graphite pencil sketch of ', 'loose construction lines, soft tonal shading with visible pencil strokes, textured sketchbook paper, unfinished hand-drawn charm'],
    sdxl: ['graphite pencil sketch', 'loose construction lines, soft tonal shading, visible pencil strokes, textured sketchbook paper, hand-drawn, monochrome', `${NOT_REAL}, color, ink, digital, clean vector lines`],
    illustrious: ['', 'sketch, graphite \\(medium\\), traditional media, monochrome, greyscale, pencil shading, paper texture', `${NOT_REAL_TAGS}, colorful, digital media`],
    recommended: { aspectRatios: ['4:5', '1:1', '3:4'] },
  }),
  def('pastel-drawing', 'Soft Pastel', 'illustration', 'Chalky soft-pastel drawing with powdery blended color', 'sdxl', {
    lowDetail: true,
    flux: ['Soft pastel drawing of ', 'chalky powdery strokes, gently smudged blended color, toned textured paper showing through, luminous delicate light'],
    sdxl: ['soft pastel drawing', 'chalky powdery strokes, smudged blended color, toned textured paper, luminous delicate light, impressionistic', `${NOT_REAL}, hard edges, digital art, glossy, vector`],
    illustrious: ['', 'pastel \\(medium\\), traditional media, soft colors, pastel colors, paper texture, soft lighting', `${NOT_REAL_TAGS}, hard shading`],
    recommended: { aspectRatios: ['4:5', '1:1', '4:3'], cfgNudge: -0.5 },
  }),

  // ======================= 3D =======================
  def('3d-render', '3D Render', '3d', 'Polished physically-based render with global illumination', 'flux', {
    flux: ['High-quality 3D render of ', 'physically based materials, soft global illumination, ray-traced reflections, subtle depth of field, clean studio-grade lighting'],
    sdxl: ['high-quality 3d render', 'physically based materials, global illumination, ray-traced reflections, subtle depth of field, clean studio lighting', 'photograph, drawing, painting, sketch, flat 2d, low-poly, noisy render'],
    illustrious: ['', '3d, realistic, reflection, depth of field, studio lighting, shiny', 'sketch, lineart, flat color, traditional media'],
    recommended: { aspectRatios: ['1:1', '16:9', '4:5'] },
  }),
  def('3d-cartoon', '3D Cartoon', '3d', 'Friendly animated-feature character look with soft subsurface light', 'flux', {
    flux: ['Stylized 3D animated-feature style render of ', 'appealing rounded character design, large expressive eyes, soft subsurface skin shading, warm rim light, colorful polished family-film look'],
    sdxl: ['stylized 3d animated film render', 'appealing rounded character design, large expressive eyes, soft subsurface shading, warm rim light, colorful, polished', 'photograph, realistic proportions, drawing, sketch, flat 2d, creepy, uncanny'],
    illustrious: ['', '3d, cute, big eyes, soft lighting, rim lighting, colorful, smooth shading', 'sketch, lineart, flat color, traditional media, photo \\(medium\\)'],
    recommended: { aspectRatios: ['1:1', '4:5', '16:9'] },
  }),
  def('3d-clay', 'Clay', '3d', 'Handmade modelling-clay figures with stop-motion charm', 'flux', {
    lowDetail: true,
    flux: ['Handmade modelling-clay sculpture of ', 'soft matte clay surfaces with visible fingerprints and tool marks, chunky simplified forms, stop-motion miniature set, gentle studio lighting'],
    sdxl: ['handmade modelling clay sculpture', 'matte clay surface, visible fingerprints, tool marks, chunky simplified forms, stop-motion miniature set, soft studio lighting', 'photograph of real subject, drawing, painting, flat 2d, glossy plastic, sharp fine detail'],
    illustrious: ['', '3d, clay, claymation, simple shapes, soft lighting, miniature', 'sketch, lineart, flat color, anime coloring, glossy'],
    recommended: { aspectRatios: ['1:1', '4:3', '4:5'] },
  }),
  def('3d-isometric-diorama', 'Isometric Diorama', '3d', 'Tiny self-contained world viewed from an isometric angle', 'flux', {
    flux: ['Isometric 3D diorama of ', 'a miniature self-contained scene on a floating square base, viewed from a 45-degree isometric angle, soft studio lighting, charming tiny details, plain pastel background'],
    sdxl: ['isometric 3d diorama', 'miniature scene, floating square base, 45-degree isometric view, soft studio lighting, charming tiny details, plain pastel background, tilt-shift', 'photograph, drawing, flat 2d, perspective distortion, eye level view, cluttered background'],
    illustrious: ['', 'isometric, 3d, diorama, miniature, simple background, soft lighting, from above', 'sketch, lineart, flat color, perspective, close-up'],
    recommended: { aspectRatios: ['1:1', '4:5'] },
  }),
  def('3d-low-poly', 'Low Poly', '3d', 'Faceted low-polygon forms with flat-shaded color', 'flux', {
    lowDetail: true,
    flux: ['Low-poly 3D render of ', 'built from large flat-shaded triangular facets, simplified geometric forms, clean bright color palette, soft ambient lighting'],
    sdxl: ['low-poly 3d render', 'large flat-shaded triangular facets, simplified geometric forms, clean bright color palette, soft ambient lighting', 'photograph, realistic, smooth surfaces, high detail textures, drawing, sketch'],
    illustrious: ['', 'low poly, 3d, flat shading, geometric, simple background, polygonal', 'sketch, lineart, traditional media, realistic, detailed texture'],
    recommended: { aspectRatios: ['1:1', '16:9', '4:3'] },
  }),
  def('3d-voxel', 'Voxel', '3d', 'Scenes built from tiny uniform cubes', 'flux', {
    lowDetail: true,
    flux: ['Voxel art 3D render of ', 'constructed entirely from small uniform cubes, blocky stepped silhouettes, bright simple colors, soft ambient occlusion, isometric view'],
    sdxl: ['voxel art 3d render', 'made of small uniform cubes, blocky stepped silhouettes, bright simple colors, ambient occlusion, isometric view', 'photograph, realistic, smooth curves, round shapes, drawing, sketch'],
    illustrious: ['', 'voxel art, 3d, blocky, cube, isometric, simple background', 'sketch, lineart, traditional media, realistic, smooth'],
    recommended: { aspectRatios: ['1:1', '4:3'] },
  }),
  def('3d-paper-craft', 'Paper Craft', '3d', 'Layered cut-paper scene with real depth and soft shadows', 'flux', {
    lowDetail: true,
    flux: ['Layered paper-craft diorama of ', 'cut from stacked sheets of colored paper, crisp hand-cut edges, real depth between layers with soft drop shadows, subtle paper grain'],
    sdxl: ['layered paper craft diorama', 'stacked cut colored paper, crisp cut edges, depth between layers, soft drop shadows, paper grain, handmade', 'photograph of real subject, painting, glossy, smooth gradients, 3d plastic'],
    illustrious: ['', 'papercraft, paper cutout, layered, traditional media, flat color, drop shadow, simple shapes', 'sketch, realistic, glossy, anime coloring'],
    recommended: { aspectRatios: ['1:1', '4:5', '4:3'] },
  }),

  // ======================= DESIGN =======================
  def('logo', 'Logo', 'design', 'Simple, memorable vector mark on a plain background', 'flux', {
    flux: ['Minimalist vector logo design of ', 'a single simple memorable mark, flat solid colors, clean geometric construction, balanced negative space, centered on a plain white background'],
    sdxl: ['minimalist vector logo design', 'single simple memorable mark, flat solid colors, clean geometric construction, balanced negative space, centered, plain white background', 'photograph, realistic, 3d, gradients, shading, complex detail, cluttered, mockup, busy background'],
    illustrious: ['', 'logo, vector art, flat color, simple background, white background, minimalism, symbol', 'realistic, 3d, shading, gradient, detailed background, sketch'],
    recommended: { aspectRatios: ['1:1'], guidance: 4, cfgNudge: 0.5 },
  }),
  def('app-icon', 'App Icon', 'design', 'Rounded-square app icon with one bold central symbol', 'flux', {
    flux: ['Modern app icon of ', 'a single bold central symbol on a rounded-square tile, smooth vibrant gradient, soft inner shadow and subtle depth, simple and readable at small sizes'],
    sdxl: ['modern app icon', 'single bold central symbol, rounded square tile, smooth vibrant gradient, soft inner shadow, subtle depth, simple, centered', 'photograph, realistic, text, letters, complex detail, cluttered, multiple icons, busy background'],
    illustrious: ['', 'icon, vector art, simple background, gradient, rounded corners, symbol, centered', 'realistic, sketch, detailed background, text, multiple views'],
    recommended: { aspectRatios: ['1:1'], guidance: 4 },
  }),
  def('poster', 'Poster', 'design', 'Bold graphic poster with strong hierarchy and limited color', 'flux', {
    flux: ['Graphic design poster of ', 'bold simplified imagery, strong visual hierarchy, limited high-contrast color palette, generous margins, clean modern typography layout'],
    sdxl: ['graphic design poster', 'bold simplified imagery, strong visual hierarchy, limited high-contrast color palette, generous margins, screen-printed look', 'photograph, cluttered, low contrast, messy layout, garbled lettering'],
    illustrious: ['', 'poster \\(medium\\), graphic design, flat color, limited palette, high contrast, bold', 'realistic, sketch, cluttered, messy'],
    recommended: { aspectRatios: ['2:3', '3:4', '4:5'], guidance: 4 },
  }),
  def('sticker', 'Sticker', 'design', 'Die-cut sticker with a thick white border', 'flux', {
    flux: ['Die-cut sticker illustration of ', 'thick white border around the silhouette, bold clean outlines, bright flat colors with simple cel shading, isolated on a plain flat background'],
    sdxl: ['die-cut sticker illustration', 'thick white border, bold clean outlines, bright flat colors, simple cel shading, isolated, plain flat background', 'photograph, realistic, detailed background, scenery, cropped, cut off, blurry'],
    illustrious: ['', 'sticker, white outline, simple background, bold outline, flat color, chibi, full body', 'realistic, detailed background, scenery, cropped'],
    recommended: { aspectRatios: ['1:1'], guidance: 4 },
  }),
  def('seamless-pattern', 'Pattern', 'design', 'Evenly distributed repeating motif for surfaces and textiles', 'flux', {
    flux: ['Repeating surface pattern design of ', 'evenly spaced motifs covering the entire frame edge to edge, flat illustration style, limited harmonious palette, uniform density, textile print look'],
    sdxl: ['repeating surface pattern design', 'evenly spaced motifs, edge to edge, flat illustration, limited harmonious palette, uniform density, textile print', 'photograph, realistic, perspective, single centered subject, vignette, border, frame'],
    illustrious: ['', 'pattern, repeating pattern, flat color, simple background, limited palette, wallpaper \\(object\\)', 'realistic, perspective, depth of field, border'],
    recommended: { aspectRatios: ['1:1'], guidance: 4 },
  }),
  def('ui-mockup', 'UI Mockup', 'design', 'Clean modern interface screen design', 'flux', {
    flux: ['High-fidelity user interface design mockup of ', 'clean modern layout on a consistent grid, clear visual hierarchy, legible typography, generous whitespace, subtle shadows, flat front-on view of the screen'],
    sdxl: ['high-fidelity user interface design mockup', 'clean modern layout, consistent grid, clear visual hierarchy, generous whitespace, subtle shadows, flat front-on view', 'photograph, hands, device in perspective, cluttered, misaligned elements, garbled lettering, blurry'],
    illustrious: ['', 'user interface, graphic design, flat color, simple background, clean, minimalism', 'realistic, sketch, cluttered, perspective'],
    recommended: { aspectRatios: ['16:9', '9:16', '4:3'], guidance: 4 },
  }),
  def('tshirt-graphic', 'T-Shirt Graphic', 'design', 'Bold self-contained print graphic with limited ink colors', 'flux', {
    flux: ['Bold t-shirt print graphic of ', 'self-contained centered composition, thick outlines, limited screen-print ink colors, slightly distressed vintage texture, isolated on a plain flat background'],
    sdxl: ['bold t-shirt print graphic', 'self-contained centered composition, thick outlines, limited screen-print colors, distressed vintage texture, isolated, plain flat background', 'photograph, person wearing shirt, mockup, folded fabric, detailed background, gradients'],
    illustrious: ['', 'graphic design, bold outline, limited palette, flat color, simple background, centered', 'realistic, detailed background, gradient, shirt'],
    recommended: { aspectRatios: ['1:1', '4:5'], guidance: 4 },
  }),
  def('infographic-isometric', 'Isometric Illustration', 'design', 'Tidy isometric vector illustration for explainers and tech visuals', 'flux', {
    flux: ['Isometric vector illustration of ', 'precise 30-degree isometric projection, clean flat-shaded surfaces in three tones, tidy simplified objects, modern tech-explainer palette, plain light background'],
    sdxl: ['isometric vector illustration', '30-degree isometric projection, clean flat-shaded surfaces, tidy simplified objects, modern explainer palette, plain light background', 'photograph, realistic, perspective distortion, sketch, texture, cluttered'],
    illustrious: ['', 'isometric, vector art, flat color, simple background, clean lines, limited palette', 'realistic, sketch, perspective, detailed background'],
    recommended: { aspectRatios: ['4:3', '1:1', '16:9'], guidance: 4 },
  }),

  // ======================= STYLIZED =======================
  def('cyberpunk', 'Cyberpunk', 'stylized', 'Rain-slick neon megacity with holograms and dense tech', 'flux', {
    flux: ['', 'cyberpunk aesthetic, rain-slick streets reflecting magenta and cyan neon signs, holographic advertisements, dense high-tech urban clutter, hazy night atmosphere'],
    sdxl: ['cyberpunk', 'neon magenta and cyan lighting, rain-slick reflective streets, holographic signs, dense high-tech urban clutter, hazy night atmosphere, cinematic', 'daylight, rural, pastoral, clean minimal, medieval, washed out'],
    illustrious: ['', 'cyberpunk, neon lights, night, rain, city lights, hologram, science fiction, cinematic lighting', 'daytime, rural, simple background'],
    recommended: { aspectRatios: ['16:9', '21:9', '2:3'] },
  }),
  def('noir', 'Film Noir', 'stylized', 'High-contrast black-and-white crime-drama mood', 'sdxl', {
    medium: 'photo',
    flux: ['Film noir still of ', 'high-contrast black and white, hard low-key lighting, deep shadows cut by venetian-blind light, cigarette-smoke haze, 1940s crime-drama mood'],
    sdxl: ['film noir still', 'high-contrast black and white, hard low-key lighting, deep shadows, venetian blind light, smoke haze, 1940s crime drama mood', 'color, bright cheerful lighting, flat lighting, cartoon, modern setting'],
    illustrious: ['', 'monochrome, greyscale, high contrast, dramatic lighting, shadow, film grain, smoke, retro', 'colorful, bright, flat color'],
    recommended: { aspectRatios: ['16:9', '3:2', '4:3'] },
  }),
  def('vaporwave', 'Vaporwave', 'stylized', 'Pink-and-teal retro-digital dreamscape with grids and sunsets', 'flux', {
    flux: ['', 'vaporwave aesthetic, pastel pink and teal gradient sky, glowing perspective grid floor, retro 1980s computer graphics, soft sunset glow, dreamy nostalgic mood'],
    sdxl: ['vaporwave aesthetic', 'pastel pink and teal gradients, glowing perspective grid, retro 1980s computer graphics, sunset glow, dreamy nostalgic mood', 'realistic photograph, muted earth tones, gritty, dark, desaturated'],
    illustrious: ['', 'vaporwave, pastel colors, pink theme, gradient, retro artstyle, sunset, grid, glowing', 'realistic, dark, muted color'],
    recommended: { aspectRatios: ['16:9', '1:1', '4:5'] },
  }),
  def('synthwave', 'Synthwave', 'stylized', 'Neon 80s night-drive look with chrome and laser horizons', 'flux', {
    flux: ['', 'synthwave aesthetic, deep purple night sky, hot neon magenta and electric blue glow, chrome highlights, laser-lined horizon, 1980s retro-futurism'],
    sdxl: ['synthwave aesthetic', 'deep purple night sky, neon magenta and electric blue glow, chrome highlights, laser-lined horizon, 1980s retro-futurism', 'daylight, muted earth tones, pastel, rustic, washed out'],
    illustrious: ['', 'synthwave, neon lights, purple theme, night, glowing, retro artstyle, 1980s \\(style\\)', 'daytime, muted color, realistic'],
    recommended: { aspectRatios: ['16:9', '21:9', '1:1'] },
  }),
  def('vintage', 'Vintage', 'stylized', 'Faded mid-century print look with warm, aged color', 'sdxl', {
    medium: 'photo',
    flux: ['Vintage mid-century photograph of ', 'faded warm colors with a slight yellow cast, soft focus, visible grain and light paper wear, 1960s printed-photo look'],
    sdxl: ['vintage mid-century photograph', 'faded warm colors, slight yellow cast, soft focus, visible grain, light paper wear, 1960s printed photo', 'modern, digital, oversharpened, neon, hdr, clean'],
    illustrious: ['', 'retro, vintage, muted color, sepia, film grain, soft focus, 1960s \\(style\\)', 'neon, glossy, modern'],
    recommended: { aspectRatios: ['4:3', '1:1', '3:2'], cfgNudge: -0.5 },
  }),
  def('minimalist', 'Minimalist', 'stylized', 'One subject, lots of empty space, two or three calm colors', 'flux', {
    medium: 'design',
    flux: ['', 'minimalist composition, a single subject surrounded by generous empty space, simple clean shapes, restrained palette of two or three muted colors, calm and uncluttered'],
    sdxl: ['minimalist composition', 'single subject, generous negative space, simple clean shapes, restrained muted palette, calm, uncluttered', 'cluttered, busy, ornate, complex detail, noisy texture, many objects'],
    illustrious: ['', 'minimalism, simple background, negative space, limited palette, flat color, clean', 'cluttered, detailed background, ornate'],
    recommended: { aspectRatios: ['1:1', '4:5', '16:9'] },
  }),
  def('surreal', 'Surreal', 'stylized', 'Dreamlike impossible scenes rendered with calm precision', 'flux', {
    flux: ['Surreal dreamlike image of ', 'impossible juxtapositions and scale, rendered with calm precise realism, vast empty landscape, long soft shadows, quiet uncanny atmosphere'],
    sdxl: ['surreal dreamlike painting', 'impossible juxtapositions, distorted scale, precise realism, vast empty landscape, long soft shadows, uncanny atmosphere', 'ordinary, mundane, cluttered, cartoon, flat color'],
    illustrious: ['', 'surreal, dreamlike, abstract, floating object, scenery, soft lighting, long shadow', 'simple background, chibi, sketch'],
    recommended: { aspectRatios: ['4:5', '1:1', '16:9'] },
  }),
  def('dark-fantasy', 'Dark Fantasy', 'stylized', 'Grim, gothic fantasy with fog, ruin and low ember light', 'sdxl', {
    flux: ['Dark fantasy illustration of ', 'grim gothic atmosphere, desaturated palette with deep shadows, drifting fog, weathered ancient ruins, faint ember and moonlight glow, ominous mood'],
    sdxl: ['dark fantasy illustration', 'grim gothic atmosphere, desaturated palette, deep shadows, drifting fog, weathered ancient ruins, ember glow, ominous mood, painterly', 'bright, cheerful, colorful, cute, cartoon, flat lighting, modern setting'],
    illustrious: ['', 'dark fantasy, gothic, dark, fog, ruins, muted color, dramatic lighting, horror \\(theme\\)', 'bright, colorful, cute, chibi, simple background'],
    recommended: { aspectRatios: ['2:3', '16:9', '4:5'] },
  }),
  def('steampunk', 'Steampunk', 'stylized', 'Victorian brass-and-steam machinery in warm gaslight', 'sdxl', {
    flux: ['', 'steampunk aesthetic, polished brass and copper machinery, exposed gears and riveted pipes, hissing steam, Victorian-era details, warm gaslight glow'],
    sdxl: ['steampunk', 'polished brass and copper machinery, exposed gears, riveted pipes, steam, victorian details, warm gaslight glow, intricate', 'modern technology, plastic, neon, minimal, clean futuristic'],
    illustrious: ['', 'steampunk, gears, brass, steam, victorian, goggles, warm lighting, detailed background', 'modern, neon, simple background'],
    recommended: { aspectRatios: ['2:3', '4:5', '16:9'] },
  }),
  def('pop-art', 'Pop Art', 'stylized', 'Loud mid-century pop print with halftone dots and flat primaries', 'flux', {
    lowDetail: true,
    flux: ['Pop art print of ', 'bold black outlines, flat saturated primary colors, halftone dot patterns, high-contrast graphic simplification, 1960s screen-print look'],
    sdxl: ['pop art print', 'bold black outlines, flat saturated primary colors, halftone dot pattern, high-contrast graphic simplification, 1960s screen print', 'photograph, realistic, muted colors, soft shading, gradients, pastel'],
    illustrious: ['', 'pop art, halftone, bold outline, flat color, high contrast, limited palette, colorful', 'realistic, muted color, soft shading'],
    recommended: { aspectRatios: ['1:1', '4:5', '2:3'] },
  }),
  def('woodblock-print', 'Woodblock Print', 'stylized', 'Traditional Japanese woodblock look with flat color and flowing outline', 'sdxl', {
    lowDetail: true,
    flux: ['Traditional Japanese woodblock print of ', 'flowing carved outlines, flat areas of muted natural pigment, soft graded sky, visible wood-grain and handmade paper texture, Edo-period composition'],
    sdxl: ['traditional japanese woodblock print', 'flowing carved outlines, flat muted natural pigments, soft graded sky, wood-grain texture, handmade paper, edo-period composition', 'photograph, realistic, 3d, glossy, neon, modern digital shading'],
    illustrious: ['', 'ukiyo-e, traditional media, woodblock print, flat color, muted color, bold outline, paper texture', 'realistic, 3d, glossy, anime coloring'],
    recommended: { aspectRatios: ['2:3', '3:4', '3:2'] },
  }),
  def('art-deco', 'Art Deco', 'stylized', '1920s glamour: symmetry, sunbursts, gold and black geometry', 'flux', {
    medium: 'design',
    flux: ['Art deco style illustration of ', 'elegant 1920s geometry, strong symmetry, sunburst and stepped motifs, gold and black with jewel-tone accents, streamlined luxurious forms'],
    sdxl: ['art deco illustration', 'elegant 1920s geometry, strong symmetry, sunburst motifs, stepped forms, gold and black, jewel-tone accents, streamlined, luxurious', 'photograph, rustic, messy, organic chaos, pastel, grunge'],
    illustrious: ['', 'art deco, symmetry, geometric, gold, black theme, ornate, flat color, 1920s \\(style\\)', 'realistic, messy, sketch'],
    recommended: { aspectRatios: ['2:3', '3:4', '1:1'] },
  }),
  def('double-exposure', 'Double Exposure', 'stylized', 'Two images blended inside one silhouette', 'flux', {
    medium: 'photo',
    flux: ['Double exposure photograph of ', 'a clean silhouette filled with a second blended scene, soft transitions between the two images, misty muted tones, plain pale background'],
    sdxl: ['double exposure photograph', 'clean silhouette, blended second scene inside, soft transitions, misty muted tones, plain pale background, fine-art', 'cartoon, cluttered, hard collage edges, oversaturated, busy background'],
    illustrious: ['', 'double exposure, silhouette, monochrome, muted color, simple background, white background', 'cluttered, colorful, detailed background'],
    recommended: { aspectRatios: ['4:5', '2:3', '1:1'] },
  }),
  def('stained-glass', 'Stained Glass', 'stylized', 'Jewel-colored glass panels divided by dark lead lines', 'flux', {
    medium: 'design',
    flux: ['Stained glass window depicting ', 'jewel-toned translucent glass panels separated by bold dark lead lines, light glowing through the glass, simplified ornamental shapes'],
    sdxl: ['stained glass window', 'jewel-toned translucent glass panels, bold dark lead lines, backlit glow, simplified ornamental shapes, symmetrical', 'photograph of real scene, soft gradients, 3d render, sketch, muted colors'],
    illustrious: ['', 'stained glass, colorful, bold outline, flat color, backlighting, ornate, glowing', 'realistic, 3d, sketch, muted color'],
    recommended: { aspectRatios: ['2:3', '3:4', '1:1'] },
  }),
]

const STYLE_INDEX: ReadonlyMap<string, StudioStyle> = new Map(STUDIO_STYLES.map(s => [s.id, s]))

/** Look up a style by id. Unknown / empty ids return undefined (callers treat that as "no style"). */
export function getStudioStyle(id?: string | null): StudioStyle | undefined {
  return id ? STYLE_INDEX.get(id) : undefined
}

/** All styles, or just one category's, in library order. */
export function getStudioStyles(category?: StudioStyleCategory): StudioStyle[] {
  return category ? STUDIO_STYLES.filter(s => s.category === category) : STUDIO_STYLES
}

// ---------------------------------------------------------------------------
// Aspect ratios
// ---------------------------------------------------------------------------

export interface StudioAspectRatio {
  /** e.g. '16:9' */
  label: string
  /** width / height of the nominal ratio. */
  ratio: number
  orientation: 'square' | 'portrait' | 'landscape'
  /** ~1 megapixel, both sides multiples of 64, per family. */
  sizes: Record<StudioModelFamily, { width: number; height: number }>
}

/**
 * Sizes are the standard SDXL ~1MP training buckets (all multiples of 64). FLUX is
 * resolution-flexible and is comfortable at the same sizes, so every family currently
 * shares one size per ratio — the per-family record exists so one can be tuned alone.
 * Bucket sizes are the nearest bucket, not the exact ratio (e.g. 16:9 -> 1344x768 = 1.75).
 */
function ar(label: string, width: number, height: number): StudioAspectRatio {
  const [a, b] = label.split(':').map(Number)
  const size = { width, height }
  return {
    label,
    ratio: a / b,
    orientation: a === b ? 'square' : a < b ? 'portrait' : 'landscape',
    sizes: { flux: { ...size }, sdxl: { ...size }, illustrious: { ...size }, 'sdxl-lightning': { ...size } },
  }
}

export const STUDIO_ASPECT_RATIOS: StudioAspectRatio[] = [
  ar('1:1', 1024, 1024),
  ar('4:5', 896, 1088),
  ar('3:4', 896, 1152),
  ar('2:3', 832, 1216),
  ar('9:16', 768, 1344),
  ar('5:4', 1088, 896),
  ar('4:3', 1152, 896),
  ar('3:2', 1216, 832),
  ar('16:9', 1344, 768),
  ar('21:9', 1536, 640),
]

export function getStudioAspectRatio(label: string): StudioAspectRatio | undefined {
  return STUDIO_ASPECT_RATIOS.find(r => r.label === label)
}
