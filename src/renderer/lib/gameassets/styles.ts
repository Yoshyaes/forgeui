/**
 * Game Asset Studio — game art style catalog (data only).
 *
 * GAME_ART_STYLES            every style, in display order
 * STYLE_CATEGORIES           category id -> label, for grouping in the UI
 * getStyle(id)               lookup, undefined when unknown
 * searchStyles(query)        matches name, id, category, era and aliases ("8 bit", "unreal", "ghibli", "n64")
 * getStylePrompt(style, fam) resolved { medium, details, negative } for a model family
 *
 * Prompt text lives ONLY in this file (styles) and assetTypes.ts (framing) so it is easy to tune.
 * Rules for the templates:
 *   - never mention a background, a view angle or a layout here — the asset type owns those;
 *   - `medium` leads the prompt ("16-bit pixel art"), `details` trails it;
 *   - aliases are for search only and are never sent to the model (no studio / artist names in prompts);
 *   - FLUX templates are natural language; SDXL / Illustrious templates are comma-separated tags.
 * No LoRAs are required. `recommendedLoras` are search keywords the UI may show as an optional upgrade.
 */
import type { StudioModelFamily } from '../../../shared/studio'
import type { GameArtStyle, StyleCategory, StylePromptTemplate } from './types'

export const STYLE_CATEGORIES: Record<StyleCategory, string> = {
  'retro-pixel': 'Retro pixel (8/16/32-bit)',
  'modern-pixel': 'Modern pixel art',
  'retro-3d': 'Retro 3D (32/64-bit)',
  isometric: 'Isometric',
  anime: 'Anime',
  painted: 'Painted',
  'stylized-3d': 'Stylized 3D',
  realistic: 'Realistic',
  flat: 'Flat / vector',
  craft: 'Handcrafted',
  line: 'Line art',
}

const PIXEL_NEG =
  'blurry, smooth shading, soft gradients, anti-aliasing, photo, photorealistic, 3d render, high resolution details, jpeg artifacts, text, watermark, signature'
const PAINT_NEG = 'photo, photorealistic, 3d render, pixel art, blurry, low quality, jpeg artifacts, text, watermark, signature'
const RENDER_NEG = 'photo of a real place, 2d, flat illustration, sketch, pixel art, blurry, low quality, jpeg artifacts, text, watermark, signature'
const ANIME_NEG = '3d, photorealistic, realistic, pixel art, blurry, sketch, monochrome, text, watermark, signature'

export const GAME_ART_STYLES: GameArtStyle[] = [
  // ---------------------------------------------------------------- retro pixel
  {
    id: 'pixel-8bit',
    name: '8-bit (NES-like)',
    aliases: ['8 bit', '8bit', 'nes', 'famicom', 'master system', 'retro', '80s'],
    category: 'retro-pixel',
    era: '1983-1990 · 8-bit consoles',
    description:
      'Small sprites, a handful of flat colours, hard dark outlines, no gradients. Post-processed to a 48px grid and 6 colours from the NES-like palette (like a large NES character built from two layered 3-colour sprites). Set 32px / 4 colours for the strict single-sprite limit — faces and teeth rarely survive it.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: '8-bit pixel art',
        details:
          'Very large chunky square pixels with crisp hard edges, only four flat colors, black outline, no gradients, no anti-aliasing, 1980s 8-bit console game graphics.',
        negative: '',
      },
      sdxl: {
        medium: '8-bit pixel art',
        details: 'large chunky pixels, sharp pixel edges, 4 colors, flat colors, black outline, 1980s console game graphics, retro',
        negative: PIXEL_NEG + ', detailed, many colors',
      },
      illustrious: {
        medium: 'pixel art, 8-bit',
        details: 'chunky pixels, lowres pixel art, limited palette, flat color, black outline, retro artstyle',
        negative: PIXEL_NEG + ', detailed, many colors',
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 96, retroGrid: 48, paletteId: 'nes', maxColors: 10, retroMaxColors: 6, sceneMaxColors: 20, dither: 'none', removeBackground: true, upscale: 5 },
    recommendedLoras: ['pixel art', '8-bit', 'nes style'],
  },
  {
    id: 'pixel-gameboy',
    name: '4-colour handheld (Game Boy-like)',
    aliases: ['game boy', 'gameboy', 'gb', 'dmg', 'handheld', '4 color', '4 colour', 'green screen', '8 bit'],
    category: 'retro-pixel',
    era: '1989-1998 · monochrome handheld',
    description: 'Four shades of green on a 32px grid. Readable silhouettes matter more than detail.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Monochrome 4-shade pixel art',
        details:
          'Very large chunky square pixels with crisp hard edges, only four shades from dark to light, strong readable silhouette, dark outline, no gradients, no anti-aliasing, classic handheld console game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'monochrome pixel art, 4 shades',
        details: 'large chunky pixels, sharp pixel edges, greyscale, flat shading, dark outline, classic handheld game graphics, retro',
        negative: PIXEL_NEG + ', colorful, many colors',
      },
      illustrious: {
        medium: 'pixel art, monochrome, greyscale',
        details: 'chunky pixels, lowres pixel art, limited palette, flat color, retro artstyle',
        negative: PIXEL_NEG + ', colorful',
      },
    },
    baseSize: 1024,
    post: { backgroundKey: 'white', pixelGrid: 64, retroGrid: 32, paletteId: 'gameboy', maxColors: 4, dither: 'none', removeBackground: true, upscale: 8 },
    recommendedLoras: ['pixel art', 'gameboy style'],
  },
  {
    id: 'pixel-1bit',
    name: '1-bit (black & white)',
    aliases: ['1 bit', '1bit', 'monochrome', 'black and white', 'macintosh', 'playdate', 'dither'],
    category: 'retro-pixel',
    era: '1984 · 1-bit displays',
    description: 'Pure black and white with ordered dithering for shading, on a 48px grid.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: '1-bit black and white pixel art',
        details:
          'Pure black and pure white only, no grey, bold shapes, strong contrast, dithering pattern for shading, large chunky square pixels with crisp hard edges, no anti-aliasing.',
        negative: '',
      },
      sdxl: {
        medium: '1-bit pixel art, black and white',
        details: 'monochrome, high contrast, dithering, chunky pixels, sharp pixel edges, bold shapes',
        negative: PIXEL_NEG + ', color, colorful, grey gradients',
      },
      illustrious: {
        medium: 'pixel art, monochrome, 1-bit',
        details: 'high contrast, dithering, chunky pixels, lowres pixel art, black and white',
        negative: PIXEL_NEG + ', color, colorful',
      },
    },
    baseSize: 1024,
    post: { backgroundKey: 'white', pixelGrid: 96, retroGrid: 48, paletteId: '1bit', maxColors: 2, dither: 'bayer4', removeBackground: true, upscale: 5 },
    recommendedLoras: ['1-bit pixel art', 'pixel art'],
  },
  {
    id: 'pixel-16bit',
    name: '16-bit (SNES / Genesis-like)',
    aliases: ['16 bit', '16bit', 'snes', 'super nintendo', 'genesis', 'mega drive', 'jrpg', '90s', 'retro'],
    category: 'retro-pixel',
    era: '1988-1996 · 16-bit consoles',
    description: 'The classic console sprite: 64px grid, about 16 colours per sprite, dark outlines and 2-3 shade ramps.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: '16-bit pixel art',
        details:
          'Chunky visible square pixels with crisp hard edges, limited color palette, clean dark outlines, simple cel shading with two or three shades per color, no anti-aliasing, 1990s 16-bit console game graphics.',
        negative: '',
      },
      sdxl: {
        medium: '16-bit pixel art',
        details: 'chunky pixels, sharp pixel edges, limited color palette, dark outlines, cel shading, 1990s console game graphics, retro',
        negative: PIXEL_NEG,
      },
      illustrious: {
        medium: 'pixel art, 16-bit',
        details: 'chunky pixels, lowres pixel art, limited palette, dark outline, retro artstyle, game sprite',
        negative: PIXEL_NEG,
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 96, retroGrid: 64, paletteId: 'rgb555', maxColors: 24, retroMaxColors: 16, sceneMaxColors: 64, dither: 'none', removeBackground: true, upscale: 5 },
    recommendedLoras: ['pixel art', '16-bit', 'snes sprite'],
  },
  {
    id: 'pixel-32bit',
    name: '32-bit era pixel art',
    aliases: ['32 bit', '32bit', 'ps1 2d', 'saturn', 'arcade', 'cps', 'neo geo', 'fighting game', 'metroidvania'],
    category: 'retro-pixel',
    era: '1994-2000 · 32-bit consoles & arcade boards',
    description: 'Large, richly shaded 2D sprites as on 32-bit consoles and arcade boards: 96px grid, about 32 colours.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Detailed 32-bit era pixel art',
        details:
          'Visible square pixels, large detailed sprite work, rich but limited color palette, smooth hand-placed shading ramps, selective dark outlines, no anti-aliasing blur, late 1990s arcade and 32-bit console 2D game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'detailed pixel art, 32-bit',
        details: 'visible pixels, large detailed sprite, rich limited palette, shading ramps, 1990s arcade game graphics',
        negative: PIXEL_NEG,
      },
      illustrious: {
        medium: 'pixel art, detailed pixel art',
        details: 'visible pixels, limited palette, game sprite, retro artstyle, 1990s (style)',
        negative: PIXEL_NEG,
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 128, retroGrid: 96, paletteId: 'rgb555', maxColors: 32, sceneMaxColors: 96, dither: 'none', removeBackground: true, upscale: 4 },
    recommendedLoras: ['pixel art', 'arcade sprite', 'fighting game sprite'],
  },

  // ---------------------------------------------------------------- modern pixel
  {
    id: 'pixel-hd',
    name: 'Modern HD pixel art',
    aliases: ['hd pixel', 'hi-bit', 'hi bit', 'indie pixel', 'modern pixel', 'pixel art', 'hd-2d'],
    category: 'modern-pixel',
    era: '2010s-now · indie',
    description: 'High-resolution modern pixel art with rich lighting and colour: 128px grid, up to 48 colours.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Modern high-detail pixel art',
        details:
          'Crisp visible square pixels, rich vibrant color palette, atmospheric lighting, careful hand-placed shading and highlights, clean readable shapes, no blur, contemporary indie game pixel art.',
        negative: '',
      },
      sdxl: {
        medium: 'modern detailed pixel art',
        details: 'crisp pixels, vibrant colors, atmospheric lighting, detailed shading, indie game pixel art',
        negative: PIXEL_NEG.replace('high resolution details, ', ''),
      },
      illustrious: {
        medium: 'pixel art, detailed pixel art',
        details: 'crisp pixels, vibrant colors, detailed shading, game cg',
        negative: PIXEL_NEG.replace('high resolution details, ', ''),
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 128, paletteId: 'adaptive', maxColors: 48, sceneMaxColors: 128, dither: 'none', removeBackground: true, upscale: 4 },
    recommendedLoras: ['pixel art xl', 'pixel art'],
  },
  {
    id: 'pixel-topdown-rpg',
    name: 'Top-down RPG pixel art',
    aliases: ['top down', 'topdown', 'rpg', 'zelda-like', 'overworld', 'jrpg', 'rpg maker', '16 bit'],
    category: 'modern-pixel',
    era: '16-bit style · top-down adventure/RPG',
    description: 'Overhead 3/4 top-down view used by adventure and RPG overworlds. 48px grid, Endesga-like saturated colours.',
    preferredFamily: 'flux',
    view: 'top-down',
    prompts: {
      flux: {
        medium: 'Top-down RPG pixel art',
        details:
          'Chunky visible square pixels with crisp hard edges, bright limited color palette, clean dark outlines, simple flat shading, no anti-aliasing, classic 16-bit top-down adventure game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'top-down rpg pixel art',
        details: 'chunky pixels, sharp pixel edges, bright limited palette, dark outlines, flat shading, 16-bit adventure game graphics',
        negative: PIXEL_NEG + ', side view, perspective',
      },
      illustrious: {
        medium: 'pixel art, top-down rpg',
        details: 'chunky pixels, lowres pixel art, limited palette, from above, retro artstyle',
        negative: PIXEL_NEG + ', from side',
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 96, retroGrid: 48, paletteId: 'endesga32', maxColors: 24, retroMaxColors: 16, sceneMaxColors: 48, dither: 'none', removeBackground: true, upscale: 5 },
    recommendedLoras: ['pixel art', 'top down rpg', 'rpg maker'],
  },
  {
    id: 'pixel-platformer',
    name: 'Side-scroller platformer pixel art',
    aliases: ['platformer', 'side scroller', 'sidescroller', 'side-scroller', 'metroidvania', 'run and gun', '2d platformer'],
    category: 'modern-pixel',
    era: '16-bit style · side view',
    description: 'Flat side-on view for platformers: sprites face right, tiles are seen straight on. 64px grid.',
    preferredFamily: 'flux',
    view: 'side',
    prompts: {
      flux: {
        medium: 'Side-scrolling platformer pixel art',
        details:
          'Chunky visible square pixels with crisp hard edges, bright limited color palette, clean dark outlines, simple cel shading, flat side-on orthographic look with no perspective, no anti-aliasing, 2D platformer game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'side-scroller platformer pixel art',
        details: 'chunky pixels, sharp pixel edges, bright limited palette, dark outlines, cel shading, 2d platformer game graphics, orthographic',
        negative: PIXEL_NEG + ', perspective, top-down',
      },
      illustrious: {
        medium: 'pixel art, platformer',
        details: 'chunky pixels, lowres pixel art, limited palette, from side, retro artstyle, game sprite',
        negative: PIXEL_NEG + ', from above',
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 96, retroGrid: 64, paletteId: 'adaptive', maxColors: 32, retroMaxColors: 24, sceneMaxColors: 64, dither: 'none', removeBackground: true, upscale: 5 },
    recommendedLoras: ['pixel art', 'platformer tileset'],
  },

  // ---------------------------------------------------------------- retro 3D
  {
    id: 'lowpoly-32bit',
    name: '32-bit early 3D (PS1-like)',
    aliases: ['ps1', 'psx', 'playstation', 'saturn', '32 bit', '32bit', 'low poly', 'lowpoly', 'affine', 'retro 3d', 'psx horror'],
    category: 'retro-3d',
    era: '1994-2000 · first 3D consoles',
    description:
      'Early real-time 3D: a few hundred triangles, tiny warped pixelated textures, vertex lighting, no filtering. Downsampled to a 240p-like grid.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Retro 1990s low-poly 3D',
        details:
          'Very low polygon count with sharp angular faceted geometry, tiny low-resolution pixelated textures with visible texture warping, no texture filtering, flat vertex lighting, dithered color banding, jagged aliased edges, PS1-style early 3D console game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'retro low poly 3d, ps1 graphics',
        details: 'very low polygon count, angular geometry, low resolution pixelated textures, vertex lighting, dithering, aliased edges, 1990s 3d game',
        negative: 'smooth, high poly, detailed, photorealistic, modern graphics, ray tracing, 2d, blurry, text, watermark',
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 160, paletteId: 'rgb555', maxColors: 64, sceneMaxColors: 256, dither: 'bayer4', removeBackground: true, upscale: 3 },
    recommendedLoras: ['ps1 style', 'psx graphics', 'low poly'],
  },
  {
    id: 'lowpoly-64bit',
    name: '64-bit era low-poly (N64-like)',
    aliases: ['n64', 'nintendo 64', '64 bit', '64bit', 'low poly', 'lowpoly', 'dreamcast', 'retro 3d', 'collectathon'],
    category: 'retro-3d',
    era: '1996-2001 · 64-bit consoles',
    description: 'Chunky low-poly models with smooth shading and soft, blurry bilinear-filtered textures in bright colours.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Late 1990s low-poly 3D',
        details:
          'Low polygon count with simple chunky rounded shapes, smooth gouraud shading, soft blurry low-resolution filtered textures, bright saturated colors, simple vertex lighting, N64-style 64-bit console game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'low poly 3d, n64 graphics',
        details: 'low polygon count, chunky shapes, gouraud shading, blurry low resolution textures, bright saturated colors, 1990s 3d platformer game',
        negative: 'high poly, detailed, photorealistic, modern graphics, ray tracing, 2d, pixel art, text, watermark',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['n64 style', 'low poly'],
  },

  // ---------------------------------------------------------------- isometric
  {
    id: 'iso-pixel',
    name: 'Isometric pixel art',
    aliases: ['isometric', 'iso', 'isometric pixel', 'tactics', 'city builder', 'sim', '2.5d'],
    category: 'isometric',
    era: '1990s strategy / tactics',
    description: 'Dimetric 2:1 pixel art as in classic strategy and tactics games. 96px grid.',
    preferredFamily: 'flux',
    view: 'isometric',
    prompts: {
      flux: {
        medium: 'Isometric pixel art',
        details:
          'Classic 2:1 dimetric projection, visible square pixels with crisp hard edges, limited color palette, clean dark outlines, simple shading with light from the top left, no anti-aliasing, 1990s strategy game graphics.',
        negative: '',
      },
      sdxl: {
        medium: 'isometric pixel art',
        details: 'dimetric projection, visible pixels, sharp pixel edges, limited palette, dark outlines, 1990s strategy game graphics',
        negative: PIXEL_NEG + ', perspective, side view, top-down',
      },
      illustrious: {
        medium: 'pixel art, isometric',
        details: 'visible pixels, lowres pixel art, limited palette, retro artstyle',
        negative: PIXEL_NEG + ', from side',
      },
    },
    baseSize: 1024,
    post: { pixelGrid: 128, retroGrid: 96, paletteId: 'adaptive', maxColors: 32, sceneMaxColors: 64, dither: 'none', removeBackground: true, upscale: 4 },
    recommendedLoras: ['isometric pixel art', 'pixel art'],
  },
  {
    id: 'iso-painted',
    name: 'Isometric painted / 3D',
    aliases: ['isometric', 'iso', 'isometric 3d', 'city builder', 'moba', 'strategy', 'mobile strategy', 'diorama'],
    category: 'isometric',
    era: 'Modern strategy / builder games',
    description: 'Clean isometric 3D-rendered or hand-painted assets as used by modern strategy and builder games.',
    preferredFamily: 'flux',
    view: 'isometric',
    prompts: {
      flux: {
        medium: 'Isometric stylized 3D',
        details:
          'Stylized 3D render with hand-painted textures, soft even studio lighting, slightly exaggerated proportions, clean readable shapes, crisp edges, high detail, modern strategy game art.',
        negative: '',
      },
      sdxl: {
        medium: 'isometric stylized 3d render',
        details: 'hand-painted textures, soft even lighting, clean readable shapes, high detail, strategy game asset, game art',
        negative: 'perspective distortion, side view, photo, blurry, low quality, pixel art, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['isometric', 'game asset', 'stylized 3d'],
  },

  // ---------------------------------------------------------------- anime
  {
    id: 'anime-film',
    name: 'Hand-painted anime film (Ghibli-like)',
    aliases: ['ghibli', 'studio ghibli', 'ghibli style', 'miyazaki', 'anime film', 'anime movie', 'hand painted anime', 'cozy'],
    category: 'anime',
    era: 'Traditional cel animation feature films',
    description:
      'The warm hand-painted look of traditional animated feature films: gouache backgrounds, simple flat-coloured characters with thin lines, soft natural light.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Hand-painted traditional anime film style',
        details:
          'Soft gouache and watercolor painted look, simple flat-colored cel animation shading with thin clean line art, gentle natural lighting, warm nostalgic color palette, lush painterly detail, traditional cel animation feature film aesthetic.',
        negative: '',
      },
      sdxl: {
        medium: 'hand-painted anime film style',
        details: 'gouache painting, watercolor background, flat cel shading, thin line art, soft natural lighting, warm nostalgic colors, traditional cel animation, painterly',
        negative: ANIME_NEG + ', harsh lighting, neon',
      },
      illustrious: {
        medium: 'anime screencap, traditional media, gouache (medium)',
        details: 'retro artstyle, flat color, thin lineart, soft lighting, warm colors, painterly, scenery',
        negative: ANIME_NEG + ', glossy, neon',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['hand painted anime film', 'anime background painting', 'retro anime'],
  },
  {
    id: 'anime-cel',
    name: 'Cel-shaded anime',
    aliases: ['anime', 'cel shaded', 'cel-shaded', 'cel shading', 'jrpg', 'gacha', 'visual novel', 'toon'],
    category: 'anime',
    era: 'Modern anime games',
    description: 'Crisp modern anime with hard-edged two-tone shading and clean line art, as in anime action RPGs and visual novels.',
    preferredFamily: 'illustrious',
    prompts: {
      flux: {
        medium: 'Cel-shaded anime game art',
        details:
          'Crisp clean line art, hard-edged two-tone cel shading, vivid saturated colors, sharp highlights, polished modern anime game illustration.',
        negative: '',
      },
      sdxl: {
        medium: 'cel-shaded anime game art',
        details: 'clean line art, hard cel shading, vivid colors, sharp highlights, anime game illustration',
        negative: ANIME_NEG,
      },
      illustrious: {
        medium: 'anime coloring, cel shading, game cg',
        details: 'clean lineart, vivid colors, sharp highlights, official art',
        negative: ANIME_NEG,
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['cel shading', 'anime game cg', 'flat color anime'],
  },
  {
    id: 'chibi',
    name: 'Chibi',
    aliases: ['chibi', 'super deformed', 'sd', 'cute', 'kawaii', 'gacha', 'mascot'],
    category: 'anime',
    era: 'Mobile / gacha / RPG',
    description: 'Super-deformed cute characters: huge head, tiny body, simple shading.',
    preferredFamily: 'illustrious',
    prompts: {
      flux: {
        medium: 'Cute chibi anime',
        details:
          'Super-deformed proportions with a very large head and a tiny body, big expressive eyes, thick clean outlines, simple flat cel shading, bright cheerful colors, cute mobile game art.',
        negative: '',
      },
      sdxl: {
        medium: 'cute chibi anime',
        details: 'super deformed, big head, small body, big eyes, thick outlines, flat cel shading, bright colors, mobile game art',
        negative: ANIME_NEG + ', realistic proportions, long legs',
      },
      illustrious: {
        medium: 'chibi, anime coloring',
        details: 'big head, cute, thick outline, flat color, bright colors, game cg',
        negative: ANIME_NEG + ', realistic proportions',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['chibi', 'super deformed'],
  },

  // ---------------------------------------------------------------- flat
  {
    id: 'cartoon-flat',
    name: 'Cartoon / flat vector (mobile)',
    aliases: ['cartoon', 'vector', 'flat', 'mobile', 'casual', 'hyper casual', 'kenney', 'svg'],
    category: 'flat',
    era: 'Casual & mobile games',
    description: 'Bold flat-colour vector cartoon with thick outlines and simple shapes — the casual/mobile game look.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Flat vector cartoon',
        details:
          'Bold simple shapes, thick uniform dark outlines, flat solid colors with at most one shadow tone, bright cheerful palette, smooth clean curves, no texture, no gradients, casual mobile game art.',
        negative: '',
      },
      sdxl: {
        medium: 'flat vector cartoon',
        details: 'bold simple shapes, thick outlines, flat colors, bright palette, clean curves, mobile game art, vector illustration',
        negative: 'photo, photorealistic, 3d render, detailed texture, gradients, painterly, pixel art, blurry, text, watermark, signature',
      },
      illustrious: {
        medium: 'vector art, flat color, cartoon',
        details: 'bold shapes, thick outline, bright colors, simple, no lineart shading',
        negative: 'photorealistic, 3d, detailed texture, gradient, painterly, pixel art, blurry, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['vector illustration', 'flat design', 'mobile game asset'],
  },

  // ---------------------------------------------------------------- painted
  {
    id: 'handpainted-stylized',
    name: 'Hand-painted stylized (MMO-like)',
    aliases: ['hand painted', 'handpainted', 'stylized', 'mmo', 'wow', 'warcraft', 'moba', 'fantasy', 'blizzard'],
    category: 'painted',
    era: '2004-now · stylized fantasy MMOs / MOBAs',
    description: 'Chunky exaggerated shapes with fully hand-painted colour, lighting baked into the paint, saturated fantasy palette.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Hand-painted stylized fantasy game art',
        details:
          'Chunky exaggerated proportions, bold silhouettes, visible confident brush strokes, painted highlights and shadows, saturated warm fantasy colors, slightly beveled chunky edges, stylized fantasy MMO game asset.',
        negative: '',
      },
      sdxl: {
        medium: 'hand-painted stylized fantasy game art',
        details: 'chunky exaggerated proportions, bold silhouette, visible brush strokes, painted highlights, saturated colors, stylized mmo game asset',
        negative: PAINT_NEG,
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['hand painted texture', 'stylized game asset', 'fantasy mmo'],
  },
  {
    id: 'dark-fantasy',
    name: 'Dark fantasy',
    aliases: ['dark fantasy', 'souls', 'soulslike', 'gothic', 'grimdark', 'diablo', 'horror'],
    category: 'painted',
    era: 'Action RPG / soulslike',
    description: 'Grim, desaturated, high-contrast painted realism: worn metal, tattered cloth, moody rim light.',
    preferredFamily: 'sdxl',
    prompts: {
      flux: {
        medium: 'Dark fantasy game art',
        details:
          'Grim gothic atmosphere, desaturated muted color palette with deep shadows, dramatic moody rim lighting, worn weathered metal and tattered cloth, intricate realistic painted detail, action RPG concept art quality.',
        negative: '',
      },
      sdxl: {
        medium: 'dark fantasy game art',
        details: 'grim gothic atmosphere, desaturated colors, deep shadows, dramatic rim lighting, weathered metal, tattered cloth, intricate detail, digital painting',
        negative: 'bright colors, cheerful, cartoon, anime, pixel art, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['dark fantasy', 'soulslike concept art'],
  },
  {
    id: 'crpg-painted',
    name: 'Retro CRPG painted',
    aliases: ['crpg', 'infinity engine', 'baldur', 'classic rpg', 'pre-rendered', 'prerendered', 'oil painting', '90s pc'],
    category: 'painted',
    era: '1996-2002 · PC role-playing games',
    description: 'Late-90s PC RPG look: richly painted, earthy, slightly grainy portraits and pre-rendered scenery.',
    preferredFamily: 'sdxl',
    prompts: {
      flux: {
        medium: 'Classic 1990s computer RPG painted art',
        details:
          'Traditional oil painting look with rich earthy colors, realistic proportions, soft directional light, fine painted detail, slightly grainy, old-school fantasy role-playing game illustration.',
        negative: '',
      },
      sdxl: {
        medium: 'classic 1990s computer rpg art, oil painting',
        details: 'rich earthy colors, realistic proportions, soft directional light, painted detail, old-school fantasy illustration',
        negative: 'anime, cartoon, 3d render, modern, neon, pixel art, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['classic fantasy oil painting', 'crpg portrait'],
  },
  {
    id: 'watercolor-storybook',
    name: 'Watercolour storybook',
    aliases: ['watercolor', 'watercolour', 'storybook', 'childrens book', 'cozy', 'picture book', 'ink wash'],
    category: 'painted',
    era: 'Cozy / narrative indie',
    description: 'Soft watercolour washes on textured paper with loose pencil or ink lines — picture-book warmth.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Watercolor storybook illustration',
        details:
          'Soft translucent watercolor washes, visible paper texture, loose delicate pencil and ink line work, gentle pastel color palette, color bleeding softly at the edges, charming picture-book feel.',
        negative: '',
      },
      sdxl: {
        medium: 'watercolor storybook illustration',
        details: 'soft watercolor washes, paper texture, delicate ink lines, pastel colors, picture book illustration, traditional media',
        negative: 'photo, photorealistic, 3d render, pixel art, harsh lighting, digital gloss, blurry, text, watermark, signature',
      },
      illustrious: {
        medium: 'watercolor (medium), traditional media',
        details: 'soft colors, pastel colors, paper texture, sketch lines, picture book',
        negative: '3d, photorealistic, pixel art, glossy, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { backgroundKey: 'white', removeBackground: true },
    recommendedLoras: ['watercolor', 'storybook illustration'],
  },

  // ---------------------------------------------------------------- stylized 3D
  {
    id: 'stylized-lowpoly',
    name: 'Stylized low-poly (Unity-like)',
    aliases: ['unity', 'low poly', 'lowpoly', 'flat shaded', 'polygonal', 'synty', 'indie 3d', 'mobile 3d'],
    category: 'stylized-3d',
    era: 'Modern indie 3D',
    description: 'Clean flat-shaded low-poly models with solid colours, soft lighting and no textures — the classic indie asset-pack look.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Stylized low-poly 3D',
        details:
          'Clean faceted flat-shaded polygons, simple geometric shapes, solid untextured colors, bright pleasant color palette, soft ambient lighting with gentle shading, crisp edges, modern indie game asset render.',
        negative: '',
      },
      sdxl: {
        medium: 'stylized low poly 3d render',
        details: 'flat shaded polygons, simple geometric shapes, solid colors, bright palette, soft ambient lighting, indie game asset',
        negative: 'high poly, photorealistic, detailed textures, 2d, sketch, pixel art, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['low poly', 'polygon style', 'game asset'],
  },
  {
    id: 'render-3d',
    name: 'Stylized 3D render (toon)',
    aliases: ['3d', '3d render', 'toon', 'pixar', 'blender', 'cgi', 'stylized 3d', 'fortnite', 'overwatch'],
    category: 'stylized-3d',
    era: 'Modern stylized 3D games',
    description: 'Smooth, appealing stylized 3D with soft global illumination — the animated-film-like look of modern hero shooters and adventure games.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Stylized 3D render',
        details:
          'Smooth appealing stylized shapes with slightly exaggerated proportions, soft subsurface shading, clean simplified materials, soft global illumination with gentle rim light, vibrant colors, high quality animated-film-like game character art.',
        negative: '',
      },
      sdxl: {
        medium: 'stylized 3d render',
        details: 'smooth stylized shapes, exaggerated proportions, soft shading, clean materials, global illumination, rim light, vibrant colors, 3d game art',
        negative: RENDER_NEG,
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['3d render style', 'stylized 3d character'],
  },
  {
    id: 'voxel',
    name: 'Voxel',
    aliases: ['voxel', 'minecraft', 'blocky', 'cubes', 'magicavoxel', 'crossy'],
    category: 'stylized-3d',
    era: 'Voxel games',
    description: 'Everything built from small cubes, with soft ambient-occlusion lighting.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Voxel art',
        details:
          'Built entirely from small uniform cubes, blocky stepped shapes, flat solid color per cube, soft ambient occlusion shading, clean bright lighting, cute 3D voxel game model render.',
        negative: '',
      },
      sdxl: {
        medium: 'voxel art, 3d voxel model',
        details: 'made of small cubes, blocky, flat colors, ambient occlusion, bright lighting, voxel game',
        negative: 'smooth surfaces, round, photorealistic, 2d, sketch, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['voxel', 'voxel art'],
  },

  // ---------------------------------------------------------------- realistic
  {
    id: 'realistic-pbr',
    name: 'Realistic PBR / AAA (Unreal-like)',
    aliases: ['unreal', 'unreal engine', 'ue5', 'aaa', 'pbr', 'realistic', 'photoreal', 'photorealistic', 'next gen'],
    category: 'realistic',
    era: 'Current-gen AAA',
    description: 'Photoreal physically-based materials, ray-traced lighting and fine surface detail.',
    preferredFamily: 'sdxl',
    prompts: {
      flux: {
        medium: 'Photorealistic AAA video game',
        details:
          'Physically based materials with realistic roughness and metal reflections, fine surface detail and wear, ray-traced global illumination, cinematic lighting, sharp focus, current-generation real-time game engine render quality.',
        negative: '',
      },
      sdxl: {
        medium: 'photorealistic AAA video game',
        details:
          'physically based rendering, realistic materials, fine surface detail, ray traced global illumination, cinematic lighting, sharp focus, unreal engine 5 render, 8k textures',
        negative: 'cartoon, anime, painting, illustration, sketch, pixel art, low poly, flat colors, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['unreal engine', 'photoreal game asset', 'detail enhancer'],
  },
  {
    id: 'scifi-hardsurface',
    name: 'Sci-fi hard-surface',
    aliases: ['sci-fi', 'scifi', 'sci fi', 'hard surface', 'mecha', 'mech', 'space', 'cyberpunk', 'futuristic'],
    category: 'realistic',
    era: 'Sci-fi shooters / space games',
    description: 'Engineered panels, bevels and decals: clean industrial sci-fi machinery with emissive accents.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Sci-fi hard-surface game',
        details:
          'Precise engineered mechanical design with panel lines, bevels, vents and bolts, painted metal and carbon materials with subtle edge wear, small glowing emissive accents, clean industrial look, high detail realistic 3D render.',
        negative: '',
      },
      sdxl: {
        medium: 'sci-fi hard surface game',
        details: 'mechanical design, panel lines, bevels, painted metal, edge wear, emissive accents, industrial design, high detail 3d render',
        negative: 'organic, fantasy, medieval, cartoon, anime, sketch, pixel art, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['hard surface', 'sci-fi concept', 'mecha'],
  },

  // ---------------------------------------------------------------- craft
  {
    id: 'clay',
    name: 'Clay / stop-motion',
    aliases: ['clay', 'claymation', 'stop motion', 'stop-motion', 'plasticine', 'handmade'],
    category: 'craft',
    era: 'Handcrafted look',
    description: 'Modelling-clay figures with fingerprints and soft studio light, like a stop-motion set.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Claymation stop-motion',
        details:
          'Hand-sculpted modelling clay with visible fingerprints and slightly uneven surfaces, rounded chunky shapes, matte plasticine material, soft studio lighting with shallow shadows, handmade miniature look.',
        negative: '',
      },
      sdxl: {
        medium: 'claymation, stop motion clay model',
        details: 'modelling clay, fingerprints, rounded chunky shapes, matte plasticine, soft studio lighting, handmade miniature',
        negative: 'drawing, 2d, flat, painting, pixel art, cgi gloss, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['claymation', 'clay style'],
  },
  {
    id: 'paper-cutout',
    name: 'Paper cutout',
    aliases: ['paper', 'papercraft', 'cutout', 'cut-out', 'collage', 'paper mario', 'layered paper'],
    category: 'craft',
    era: 'Handcrafted look',
    description: 'Layered cut paper with visible fibres and small drop shadows between layers.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Layered paper cutout',
        details:
          'Made of flat pieces of cut colored paper stacked in layers, visible paper fiber texture, slightly rough cut edges, subtle shadows between the layers, simple bold shapes, handmade papercraft look.',
        negative: '',
      },
      sdxl: {
        medium: 'layered paper cutout art, papercraft',
        details: 'cut colored paper, layered, paper texture, subtle layer shadows, simple bold shapes, handmade',
        negative: 'photo of a person, 3d render, glossy, painting, pixel art, blurry, low quality, text, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { removeBackground: true },
    recommendedLoras: ['paper cutout', 'papercraft'],
  },

  // ---------------------------------------------------------------- line
  {
    id: 'comic-ink',
    name: 'Comic / ink',
    aliases: ['comic', 'ink', 'graphic novel', 'borderlands', 'cel', 'halftone', 'manga', 'inked'],
    category: 'line',
    era: 'Comic-book styled games',
    description: 'Heavy black ink lines, flat colours and halftone shading — the comic-book look.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Comic book ink',
        details:
          'Bold black ink outlines with varied line weight, heavy black spot shadows, flat saturated colors, halftone dot shading, hand-inked hatching, graphic novel illustration style.',
        negative: '',
      },
      sdxl: {
        medium: 'comic book art, ink illustration',
        details: 'bold black outlines, heavy shadows, flat colors, halftone shading, hatching, graphic novel style',
        negative: 'photo, photorealistic, 3d render, soft shading, painterly, pixel art, blurry, low quality, watermark, signature',
      },
      illustrious: {
        medium: 'comic, ink (medium), western comics (style)',
        details: 'bold outline, flat color, halftone, hatching (texture), high contrast',
        negative: '3d, photorealistic, soft shading, pixel art, blurry, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { backgroundKey: 'white', removeBackground: true },
    recommendedLoras: ['comic book style', 'ink illustration'],
  },
  {
    id: 'lineart-blueprint',
    name: 'Line art / blueprint',
    aliases: ['line art', 'lineart', 'blueprint', 'schematic', 'technical drawing', 'wireframe', 'sketch', 'orthographic'],
    category: 'line',
    era: 'Design documents / UI art',
    description: 'Clean monochrome technical line drawing with no fill or shading — for schematics, codex entries and design sheets.',
    preferredFamily: 'flux',
    prompts: {
      flux: {
        medium: 'Clean technical line art drawing',
        details:
          'Thin precise uniform black lines only, no color fill, no shading, no gradients, orthographic technical drawing with construction lines, blueprint schematic style.',
        negative: '',
      },
      sdxl: {
        medium: 'technical line art drawing, blueprint',
        details: 'thin precise black lines, monochrome, no shading, orthographic, schematic, clean line drawing',
        negative: 'color, shading, gradients, photo, 3d render, painterly, pixel art, blurry, low quality, watermark, signature',
      },
      illustrious: {
        medium: 'lineart, monochrome, blueprint',
        details: 'thin lines, no shading, technical drawing, greyscale',
        negative: 'color, shading, gradient, 3d, photorealistic, pixel art, blurry, watermark, signature',
      },
    },
    baseSize: 1024,
    post: { backgroundKey: 'white', removeBackground: true },
    recommendedLoras: ['line art', 'blueprint', 'technical drawing'],
  },
]

const STYLE_BY_ID = new Map(GAME_ART_STYLES.map(s => [s.id, s]))

export function getStyle(id: string | undefined): GameArtStyle | undefined {
  return id ? STYLE_BY_ID.get(id) : undefined
}

/** Case-insensitive search over name, id, category label, era and aliases. Every word must match somewhere. Empty query returns all. */
export function searchStyles(query: string): GameArtStyle[] {
  const words = query.toLowerCase().replace(/-/g, ' ').split(/\s+/).filter(Boolean)
  if (words.length === 0) return GAME_ART_STYLES.slice()
  return GAME_ART_STYLES.filter(s => {
    const hay = [s.name, s.id, STYLE_CATEGORIES[s.category], s.era, ...s.aliases].join(' | ').toLowerCase().replace(/-/g, ' ')
    return words.every(w => hay.includes(w))
  })
}

/** The template used for a family: 'sdxl-lightning' uses SDXL's; Illustrious falls back to SDXL's when it has none. */
export function getStylePrompt(style: GameArtStyle, family: StudioModelFamily): StylePromptTemplate {
  if (family === 'flux') return style.prompts.flux
  if (family === 'illustrious') return style.prompts.illustrious ?? style.prompts.sdxl
  return style.prompts.sdxl
}

/** True when the style is post-processed onto a real pixel grid. */
export function isPixelStyle(style: GameArtStyle): boolean {
  return style.post.pixelGrid !== undefined
}
