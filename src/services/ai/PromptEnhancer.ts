/**
 * Prompt Intelligence System for ForgeUI
 * Analyzes prompts and enhances them for better image generation
 */

export type PromptCategory = 'ui-design' | 'photo' | 'illustration' | 'abstract' | 'logo' | 'icon' | 'general'

export interface PromptAnalysis {
  category: PromptCategory
  confidence: number
  keywords: string[]
  suggestedModifiers: string[]
  suggestedNegative: string
  recommendedModel: 'flux-dev' | 'flux-schnell' | 'sdxl' | 'sdxl-lightning'
}

export interface EnhancedPrompt {
  prompt: string
  negativePrompt: string
  analysis: PromptAnalysis
}

export interface StylePreset {
  id: string
  name: string
  description: string
  category: PromptCategory | 'all'
  promptSuffix: string
  negativeSuffix: string
  recommendedSettings?: {
    cfg?: number
    steps?: number
    sampler?: string
  }
}

// Style presets for common UI/design aesthetics
export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'modern-minimal',
    name: 'Modern Minimal',
    description: 'Clean, minimal design with lots of whitespace',
    category: 'ui-design',
    promptSuffix: ', clean modern minimal design, lots of whitespace, simple shapes, professional UI, crisp edges, subtle shadows',
    negativeSuffix: 'cluttered, busy, noisy, complex patterns, gradients, ornate decorations',
  },
  {
    id: 'dark-sleek',
    name: 'Dark Sleek',
    description: 'Dark mode with sleek, modern appearance',
    category: 'ui-design',
    promptSuffix: ', dark mode UI, sleek modern interface, subtle gradients, glowing accents, professional dark theme, elegant shadows',
    negativeSuffix: 'bright colors, white background, childish, cartoonish, busy patterns',
  },
  {
    id: 'glassmorphism',
    name: 'Glassmorphism',
    description: 'Frosted glass effect with blur and transparency',
    category: 'ui-design',
    promptSuffix: ', glassmorphism design, frosted glass effect, translucent panels, soft blur background, subtle gradients, modern UI',
    negativeSuffix: 'solid colors, flat design, opaque elements, sharp edges',
  },
  {
    id: 'neumorphism',
    name: 'Neumorphism',
    description: 'Soft, extruded plastic appearance',
    category: 'ui-design',
    promptSuffix: ', neumorphic design, soft UI, extruded shapes, subtle shadows, monochromatic, soft rounded corners',
    negativeSuffix: 'flat design, sharp shadows, high contrast, colorful, gradients',
  },
  {
    id: 'gradient-vibrant',
    name: 'Vibrant Gradients',
    description: 'Bold, colorful gradients',
    category: 'ui-design',
    promptSuffix: ', vibrant gradient design, bold colors, smooth color transitions, modern colorful UI, energetic aesthetic',
    negativeSuffix: 'monochrome, muted colors, dull, gray, boring',
  },
  {
    id: 'professional-corporate',
    name: 'Professional Corporate',
    description: 'Business-appropriate, trustworthy design',
    category: 'ui-design',
    promptSuffix: ', professional corporate design, trustworthy appearance, clean layout, business UI, subtle colors, organized grid',
    negativeSuffix: 'playful, cartoon, childish, bright neon, informal',
  },
  {
    id: 'photorealistic',
    name: 'Photorealistic',
    description: 'Highly detailed, realistic photography',
    category: 'photo',
    promptSuffix: ', photorealistic, highly detailed, professional photography, sharp focus, natural lighting, 8k resolution',
    negativeSuffix: 'cartoon, illustration, painting, drawing, CGI, artificial',
    recommendedSettings: { cfg: 1.0, steps: 30 }
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    description: 'Movie-like dramatic lighting and composition',
    category: 'photo',
    promptSuffix: ', cinematic lighting, dramatic composition, film grain, movie still, depth of field, professional cinematography',
    negativeSuffix: 'flat lighting, amateur, snapshot, harsh light, overexposed',
    recommendedSettings: { cfg: 1.0, steps: 30 }
  },
  {
    id: 'flat-illustration',
    name: 'Flat Illustration',
    description: 'Clean, modern vector-style illustration',
    category: 'illustration',
    promptSuffix: ', flat vector illustration, clean shapes, minimal shading, modern illustration style, geometric shapes',
    negativeSuffix: '3D, realistic, photorealistic, detailed textures, complex gradients',
  },
  {
    id: 'hand-drawn',
    name: 'Hand Drawn',
    description: 'Organic, hand-drawn illustration style',
    category: 'illustration',
    promptSuffix: ', hand drawn illustration, organic lines, sketch style, artistic, whimsical, natural strokes',
    negativeSuffix: 'digital, vector, clean edges, geometric, mechanical',
  },
  {
    id: 'isometric',
    name: 'Isometric',
    description: '3D isometric design perspective',
    category: 'illustration',
    promptSuffix: ', isometric design, 3D perspective, clean edges, technical illustration, geometric precision',
    negativeSuffix: 'flat, 2D, perspective distortion, organic shapes',
  },
  {
    id: 'app-icon',
    name: 'App Icon',
    description: 'Modern app icon style',
    category: 'icon',
    promptSuffix: ', app icon design, rounded corners, simple recognizable symbol, vibrant colors, glossy finish, centered composition',
    negativeSuffix: 'complex details, text heavy, cluttered, multiple elements, realistic',
    recommendedSettings: { steps: 20 }
  },
  {
    id: 'logo-modern',
    name: 'Modern Logo',
    description: 'Clean, modern logo design',
    category: 'logo',
    promptSuffix: ', modern logo design, clean simple shapes, memorable symbol, professional branding, scalable design',
    negativeSuffix: 'complex, detailed, cluttered, realistic imagery, photographs',
    recommendedSettings: { steps: 20 }
  },
]

// Keyword patterns for category detection
const CATEGORY_PATTERNS: Record<PromptCategory, RegExp[]> = {
  'ui-design': [
    /\b(ui|ux|interface|dashboard|app|screen|webpage|website|landing page|mobile app)\b/i,
    /\b(button|form|input|modal|navigation|sidebar|header|footer|menu)\b/i,
    /\b(design system|component|widget|card|panel|layout)\b/i,
  ],
  'photo': [
    /\b(photo|photograph|portrait|headshot|product shot|food photo)\b/i,
    /\b(realistic|cinematic|studio|natural light|bokeh|depth of field)\b/i,
    /\b(person|people|model|face|landscape|nature|street)\b/i,
  ],
  'illustration': [
    /\b(illustration|cartoon|drawing|sketch|artwork|digital art)\b/i,
    /\b(character|scene|story|comic|anime|manga)\b/i,
    /\b(colorful|stylized|artistic|creative)\b/i,
  ],
  'abstract': [
    /\b(abstract|pattern|texture|geometric|shapes|lines)\b/i,
    /\b(background|wallpaper|gradient|fractal)\b/i,
  ],
  'logo': [
    /\b(logo|brand|branding|logotype|wordmark|symbol)\b/i,
    /\b(company|business|startup|corporate identity)\b/i,
  ],
  'icon': [
    /\b(icon|icons|iconography|glyph|symbol)\b/i,
    /\b(app icon|favicon|emoji|pictogram)\b/i,
  ],
  'general': [],
}

// Quality enhancers based on category
const QUALITY_MODIFIERS: Record<PromptCategory, string[]> = {
  'ui-design': [
    'professional UI design',
    'clean layout',
    'modern interface',
    'pixel perfect',
    'high fidelity mockup',
    'Figma quality',
    'Dribbble style',
  ],
  'photo': [
    '8k resolution',
    'highly detailed',
    'professional photography',
    'sharp focus',
    'masterful composition',
    'award winning photo',
  ],
  'illustration': [
    'detailed illustration',
    'professional artwork',
    'trending on ArtStation',
    'beautiful composition',
    'vibrant colors',
  ],
  'abstract': [
    'beautiful abstract',
    'harmonious colors',
    'flowing composition',
    'visually striking',
  ],
  'logo': [
    'professional logo design',
    'clean vector',
    'memorable symbol',
    'versatile design',
    'scalable',
  ],
  'icon': [
    'clean icon design',
    'recognizable symbol',
    'balanced composition',
    'consistent style',
  ],
  'general': [
    'high quality',
    'detailed',
    'professional',
    'beautiful',
  ],
}

// Default negative prompts by category
const DEFAULT_NEGATIVES: Record<PromptCategory, string> = {
  'ui-design': 'blurry, low quality, distorted text, pixelated, amateur, cluttered, confusing layout, bad typography, misaligned elements',
  'photo': 'blurry, low quality, overexposed, underexposed, grainy, bad composition, amateur, watermark, text overlay, distorted',
  'illustration': 'blurry, low quality, bad anatomy, deformed, ugly, amateur, unfinished, rough sketch',
  'abstract': 'blurry, low quality, muddy colors, chaotic, unbalanced, noisy',
  'logo': 'blurry, complex, cluttered, realistic, photographic, too detailed, hard to read',
  'icon': 'blurry, complex, cluttered, too detailed, inconsistent style, hard to recognize',
  'general': 'blurry, low quality, distorted, ugly, amateur, bad composition',
}

// Model recommendations based on category
const MODEL_RECOMMENDATIONS: Record<PromptCategory, 'flux-dev' | 'flux-schnell' | 'sdxl' | 'sdxl-lightning'> = {
  'ui-design': 'flux-dev',      // Best text rendering
  'photo': 'flux-dev',          // Best photorealism
  'illustration': 'sdxl',       // Good for artistic styles + LoRA support
  'abstract': 'flux-schnell',   // Fast is fine for abstract
  'logo': 'flux-dev',           // Text rendering important
  'icon': 'sdxl-lightning',     // Simple shapes, speed OK
  'general': 'flux-dev',        // Safe default
}

/**
 * Analyze a prompt and determine its category and characteristics
 */
export function analyzePrompt(prompt: string): PromptAnalysis {
  const lowerPrompt = prompt.toLowerCase()

  // Score each category
  const scores: Record<PromptCategory, number> = {
    'ui-design': 0,
    'photo': 0,
    'illustration': 0,
    'abstract': 0,
    'logo': 0,
    'icon': 0,
    'general': 0,
  }

  const matchedKeywords: string[] = []

  // Check patterns for each category
  for (const [category, patterns] of Object.entries(CATEGORY_PATTERNS)) {
    for (const pattern of patterns) {
      const matches = lowerPrompt.match(pattern)
      if (matches) {
        scores[category as PromptCategory] += 1
        matchedKeywords.push(matches[0])
      }
    }
  }

  // Find highest scoring category
  let maxScore = 0
  let detectedCategory: PromptCategory = 'general'

  for (const [category, score] of Object.entries(scores)) {
    if (score > maxScore) {
      maxScore = score
      detectedCategory = category as PromptCategory
    }
  }

  // Calculate confidence (0-1) based on match strength
  const confidence = maxScore > 0 ? Math.min(maxScore / 3, 1) : 0.3

  // Get suggested modifiers (pick 2-3 relevant ones)
  const modifiers = QUALITY_MODIFIERS[detectedCategory]
  const suggestedModifiers = modifiers.slice(0, 3)

  return {
    category: detectedCategory,
    confidence,
    keywords: [...new Set(matchedKeywords)],
    suggestedModifiers,
    suggestedNegative: DEFAULT_NEGATIVES[detectedCategory],
    recommendedModel: MODEL_RECOMMENDATIONS[detectedCategory],
  }
}

/**
 * Enhance a prompt with quality modifiers and generate negative prompt
 */
export function enhancePrompt(
  prompt: string,
  options?: {
    stylePreset?: string
    autoEnhance?: boolean
    customNegative?: string
  }
): EnhancedPrompt {
  const { stylePreset, autoEnhance = true, customNegative } = options || {}

  // Analyze the prompt
  const analysis = analyzePrompt(prompt)

  let enhancedPrompt = prompt
  let negativePrompt = customNegative || ''

  // Apply style preset if specified
  if (stylePreset) {
    const preset = STYLE_PRESETS.find(p => p.id === stylePreset)
    if (preset) {
      enhancedPrompt = prompt + preset.promptSuffix
      negativePrompt = negativePrompt
        ? `${negativePrompt}, ${preset.negativeSuffix}`
        : preset.negativeSuffix
    }
  }

  // Auto-enhance if enabled and no preset was applied
  if (autoEnhance && !stylePreset) {
    // Add quality modifiers if not already present
    const promptLower = prompt.toLowerCase()
    const modifiersToAdd = analysis.suggestedModifiers.filter(
      mod => !promptLower.includes(mod.toLowerCase())
    )

    if (modifiersToAdd.length > 0) {
      enhancedPrompt = `${prompt}, ${modifiersToAdd.join(', ')}`
    }
  }

  // Set default negative if none provided
  if (!negativePrompt) {
    negativePrompt = analysis.suggestedNegative
  } else if (!customNegative) {
    // Append category-specific negatives to existing
    negativePrompt = `${negativePrompt}, ${analysis.suggestedNegative}`
  }

  return {
    prompt: enhancedPrompt,
    negativePrompt,
    analysis,
  }
}

/**
 * Get style presets filtered by category
 */
export function getStylePresets(category?: PromptCategory): StylePreset[] {
  if (!category) return STYLE_PRESETS
  return STYLE_PRESETS.filter(p => p.category === category || p.category === 'all')
}

/**
 * Get a specific style preset by ID
 */
export function getStylePreset(id: string): StylePreset | undefined {
  return STYLE_PRESETS.find(p => p.id === id)
}

/**
 * Suggest prompts based on partial input
 */
export function suggestPromptCompletions(partialPrompt: string): string[] {
  const suggestions: string[] = []
  const lower = partialPrompt.toLowerCase()

  // Common UI/design patterns
  const uiPatterns = [
    'modern dashboard with dark theme',
    'mobile app login screen',
    'landing page hero section',
    'e-commerce product card',
    'settings page with toggles',
    'chat interface with messages',
    'profile page with avatar',
    'onboarding flow screens',
    'data visualization dashboard',
    'music player interface',
  ]

  // Photo patterns
  const photoPatterns = [
    'professional headshot portrait',
    'product photography on white background',
    'atmospheric landscape photograph',
    'street photography urban scene',
    'food photography flat lay',
  ]

  // Check what kind of suggestions to provide
  if (lower.includes('ui') || lower.includes('app') || lower.includes('dashboard') || lower.includes('interface')) {
    suggestions.push(...uiPatterns.filter(p => !lower.includes(p.split(' ')[0])))
  } else if (lower.includes('photo') || lower.includes('portrait') || lower.includes('product')) {
    suggestions.push(...photoPatterns.filter(p => !lower.includes(p.split(' ')[0])))
  } else {
    // Mix of suggestions
    suggestions.push(...uiPatterns.slice(0, 3), ...photoPatterns.slice(0, 2))
  }

  return suggestions.slice(0, 5)
}

/**
 * Generate prompt variations for batch generation
 */
export function generatePromptVariations(
  basePrompt: string,
  count: number = 4
): string[] {
  const analysis = analyzePrompt(basePrompt)
  const variations: string[] = [basePrompt]

  // Variation modifiers based on category
  const variationModifiers: Record<PromptCategory, string[][]> = {
    'ui-design': [
      ['clean', 'minimal', 'detailed', 'modern'],
      ['light theme', 'dark theme', 'colorful', 'monochrome'],
      ['rounded corners', 'sharp edges', 'soft shadows', 'flat design'],
    ],
    'photo': [
      ['warm lighting', 'cool lighting', 'dramatic lighting', 'soft lighting'],
      ['close-up', 'wide shot', 'medium shot', 'macro'],
      ['morning light', 'golden hour', 'blue hour', 'studio light'],
    ],
    'illustration': [
      ['vibrant colors', 'muted tones', 'pastel colors', 'bold contrast'],
      ['detailed', 'minimal', 'stylized', 'realistic'],
      ['playful', 'serious', 'whimsical', 'elegant'],
    ],
    'abstract': [
      ['flowing', 'geometric', 'organic', 'chaotic'],
      ['warm colors', 'cool colors', 'monochrome', 'vibrant'],
    ],
    'logo': [
      ['minimal', 'detailed', 'bold', 'elegant'],
      ['geometric', 'organic', 'typographic', 'symbolic'],
    ],
    'icon': [
      ['filled', 'outlined', 'duotone', 'gradient'],
      ['rounded', 'sharp', 'playful', 'serious'],
    ],
    'general': [
      ['detailed', 'minimal', 'vibrant', 'subtle'],
    ],
  }

  const modifierSets = variationModifiers[analysis.category] || variationModifiers.general

  // Generate variations by cycling through modifier combinations
  for (let i = 1; i < count && i <= modifierSets.flat().length; i++) {
    const setIndex = i % modifierSets.length
    const modIndex = Math.floor(i / modifierSets.length) % modifierSets[setIndex].length
    const modifier = modifierSets[setIndex][modIndex]

    // Don't add if already in prompt
    if (!basePrompt.toLowerCase().includes(modifier.toLowerCase())) {
      variations.push(`${basePrompt}, ${modifier}`)
    } else {
      // Use a different modifier
      const altMod = modifierSets[setIndex][(modIndex + 1) % modifierSets[setIndex].length]
      if (!basePrompt.toLowerCase().includes(altMod.toLowerCase())) {
        variations.push(`${basePrompt}, ${altMod}`)
      }
    }
  }

  // Ensure we have enough variations
  while (variations.length < count) {
    const randomMod = QUALITY_MODIFIERS[analysis.category][
      Math.floor(Math.random() * QUALITY_MODIFIERS[analysis.category].length)
    ]
    if (!variations.some(v => v.includes(randomMod))) {
      variations.push(`${basePrompt}, ${randomMod}`)
    }
  }

  return variations.slice(0, count)
}

// Export the prompt enhancer as a service
export const promptEnhancer = {
  analyze: analyzePrompt,
  enhance: enhancePrompt,
  getPresets: getStylePresets,
  getPreset: getStylePreset,
  suggest: suggestPromptCompletions,
  generateVariations: generatePromptVariations,
}
