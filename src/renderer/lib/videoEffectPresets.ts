/**
 * Motion & VFX Preset Library — Higgsfield "Viral Presets" equivalent.
 *
 * Not 1500 presets — a curated catalog of prompt-template + optional camera-move
 * combos, reusing Phase 2's camera control (CameraMove, applied via the existing
 * cameraMoves option on video generation). Pure UI-side string logic — no ComfyUI
 * graph building here, so it lives in the renderer rather than services/comfyui/.
 *
 * `motionLora` exists on the type for forward-compatibility with Phase 1's LoRA
 * support, but no preset below sets it: this ComfyUI install currently has zero LoRA
 * files under models/loras, so shipping a preset that references one would silently
 * fail at generation time. Every preset here works using only the prompt and
 * (optionally) camera moves — both guaranteed to function with no extra files to
 * install.
 */

import type { CameraMove } from '../types/global'

export interface VideoEffectPreset {
  id: string
  name: string
  category: 'cinematic' | 'vfx' | 'stylized'
  description: string
  /** `{subject}` is replaced with the user's prompt; templates without it get the
   *  user's prompt prepended as a comma-separated clause instead. */
  promptTemplate: string
  negativePromptSuffix?: string
  cameraMoves?: CameraMove[]
  motionLora?: { name: string; strength: number } // reserved — see file header
}

export const VIDEO_EFFECT_PRESETS: VideoEffectPreset[] = [
  {
    id: 'bullet-time',
    name: 'Bullet Time',
    category: 'cinematic',
    description: 'Frozen action, camera orbiting around the subject',
    promptTemplate: '{subject}, bullet time effect, frozen action moment, camera orbiting around the subject, dramatic slow rotation, cinematic action movie style',
    cameraMoves: ['orbit-left'],
  },
  {
    id: 'earth-zoom-out',
    name: 'Epic Pull-Back',
    category: 'cinematic',
    description: 'Rapid zoom out from close-up to a wide establishing shot',
    promptTemplate: '{subject}, dramatic zoom out reveal, camera pulling back rapidly, epic wide establishing shot, cinematic scale',
    cameraMoves: ['zoom-out'],
  },
  {
    id: 'epic-push-in',
    name: 'Epic Push-In',
    category: 'cinematic',
    description: 'Slow dramatic push toward the subject',
    promptTemplate: '{subject}, slow dramatic push in, cinematic close-up reveal, tension building camera movement, film score intensity',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'particle-dissolve',
    name: 'Particle Dissolve',
    category: 'vfx',
    description: 'Subject dissolving into glowing particles',
    promptTemplate: '{subject}, dissolving into glowing particles, ethereal disintegration effect, embers scattering in the wind, magical vfx',
    negativePromptSuffix: 'static, motionless, solid',
  },
  {
    id: 'film-noir',
    name: 'Film Noir',
    category: 'cinematic',
    description: 'High-contrast black and white, slow push in',
    promptTemplate: '{subject}, film noir style, high contrast black and white, dramatic venetian blind shadows, slow cinematic push in',
    negativePromptSuffix: 'color, oversaturated',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'orbit-reveal',
    name: 'Orbit Reveal',
    category: 'cinematic',
    description: 'Smooth 360-style orbit around the subject',
    promptTemplate: '{subject}, camera orbiting smoothly around the subject, 360 degree reveal, cinematic showcase shot',
    cameraMoves: ['orbit-right'],
  },
  {
    id: 'vertigo-dolly',
    name: 'Vertigo Effect',
    category: 'cinematic',
    description: 'Unsettling combined zoom and drift, classic Hitchcock effect',
    promptTemplate: '{subject}, vertigo dolly zoom effect, unsettling perspective shift, background stretching away, Hitchcock style cinematography',
    cameraMoves: ['zoom-out', 'orbit-left'],
  },
  {
    id: 'crash-zoom',
    name: 'Crash Zoom',
    category: 'cinematic',
    description: 'Sudden fast zoom in for comedic or dramatic emphasis',
    promptTemplate: '{subject}, sudden crash zoom in, comedic emphasis, fast dramatic camera punch in',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'aerial-flyover',
    name: 'Aerial Flyover',
    category: 'cinematic',
    description: 'Sweeping drone-style pan across a landscape',
    promptTemplate: '{subject}, aerial drone flyover, sweeping camera pan across the landscape, cinematic nature documentary style',
    cameraMoves: ['truck-right'],
  },
  {
    id: 'handheld-chase',
    name: 'Handheld Chase',
    category: 'cinematic',
    description: 'Urgent, energetic handheld-style motion',
    promptTemplate: '{subject}, dynamic handheld chase camera, urgent motion, action thriller cinematography',
    cameraMoves: ['truck-left', 'tilt-down'],
  },
  {
    id: 'golden-hour-drift',
    name: 'Golden Hour Drift',
    category: 'cinematic',
    description: 'Warm, gentle forward drift with soft lens flare',
    promptTemplate: '{subject}, golden hour lighting, slow gentle camera drift forward, warm cinematic glow, soft lens flare',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'tilt-reveal-up',
    name: 'Grandeur Tilt-Up',
    category: 'cinematic',
    description: 'Low angle tilting up to reveal full scale',
    promptTemplate: '{subject}, low angle shot, camera tilting up to reveal full scale, awe-inspiring grandeur, epic scale cinematography',
    cameraMoves: ['tilt-up'],
  },
  {
    id: 'glitch-transition',
    name: 'Digital Glitch',
    category: 'vfx',
    description: 'Chromatic aberration and datamosh distortion',
    promptTemplate: '{subject}, digital glitch effect, chromatic aberration, datamosh transition, cyberpunk static distortion',
  },
  {
    id: 'ink-wash-reveal',
    name: 'Ink Wash',
    category: 'stylized',
    description: 'Transforms into a flowing traditional ink painting',
    promptTemplate: '{subject}, transforming into flowing ink wash painting, traditional watercolor art style animating',
  },
  {
    id: 'comic-panel-punch',
    name: 'Comic Panel',
    category: 'stylized',
    description: 'Bold halftone comic book art style',
    promptTemplate: '{subject}, comic book art style, bold halftone shading, dynamic panel composition, punchy graphic novel aesthetic',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'fairytale-glow',
    name: 'Fairytale Glow',
    category: 'stylized',
    description: 'Whimsical, dreamy storybook atmosphere',
    promptTemplate: '{subject}, whimsical fairytale atmosphere, magical glowing particles, soft dreamy lighting, storybook illustration style animating to life',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'explosion-burst',
    name: 'Explosion Burst',
    category: 'vfx',
    description: 'Shockwave and debris flying outward from an explosive burst',
    promptTemplate: '{subject}, explosive burst effect, shockwave rippling outward, debris flying, dramatic action VFX',
    cameraMoves: ['zoom-out'],
  },
  {
    id: 'liquid-morph',
    name: 'Liquid Morph',
    category: 'vfx',
    description: 'Chrome liquid-metal morphing transformation',
    promptTemplate: '{subject}, liquid metal morphing effect, chrome fluid transformation, reflective rippling surface, sci-fi VFX',
  },
  {
    id: 'light-speed-streak',
    name: 'Light Speed',
    category: 'vfx',
    description: 'Hyperspace-style motion streaks and warp blur',
    promptTemplate: '{subject}, light speed streak effect, motion blur trails, hyperspace warp jump, star field streaking past',
    cameraMoves: ['zoom-in'],
  },
  {
    id: 'freeze-shatter',
    name: 'Freeze & Shatter',
    category: 'vfx',
    description: 'Time freezes then crumbles into glass-like fragments',
    promptTemplate: '{subject}, time freeze effect then shattering into fragments, glass breaking apart, frozen moment crumbling away',
    negativePromptSuffix: 'smooth, unbroken',
  },
  {
    id: 'anime-cel-shade',
    name: 'Anime Cel Shade',
    category: 'stylized',
    description: 'Vibrant flat-color Japanese animation look',
    promptTemplate: '{subject}, anime cel-shaded art style, vibrant flat colors, bold linework, Japanese animation aesthetic',
  },
  {
    id: 'claymation',
    name: 'Claymation',
    category: 'stylized',
    description: 'Tactile stop-motion clay-figure animation',
    promptTemplate: '{subject}, stop-motion claymation style, textured clay figures, handmade tactile animation, subtle frame stutter',
  },
  {
    id: 'pixel-art-retro',
    name: 'Pixel Art Retro',
    category: 'stylized',
    description: '16-bit retro video game aesthetic',
    promptTemplate: '{subject}, 16-bit pixel art style, retro video game aesthetic, chunky pixelated animation, limited color palette',
    negativePromptSuffix: 'smooth, high resolution, realistic',
  },
  {
    id: 'silhouette-reveal',
    name: 'Silhouette Reveal',
    category: 'cinematic',
    description: 'Dramatic backlit silhouette with rim lighting',
    promptTemplate: '{subject}, dramatic silhouette against bright backlight, strong rim lighting, cinematic contre-jour composition',
    cameraMoves: ['zoom-in'],
  },
]

/** Substitute the user's prompt into a preset template. */
export function applyPresetToPrompt(preset: VideoEffectPreset, userPrompt: string): string {
  const trimmed = userPrompt.trim()
  if (preset.promptTemplate.includes('{subject}')) {
    return preset.promptTemplate.replace('{subject}', trimmed || 'the subject')
  }
  return trimmed ? `${trimmed}, ${preset.promptTemplate}` : preset.promptTemplate
}

/** Merge a preset's negative-prompt suffix into the user's existing negative prompt. */
export function applyPresetToNegativePrompt(preset: VideoEffectPreset, userNegativePrompt: string): string {
  if (!preset.negativePromptSuffix) return userNegativePrompt
  const trimmed = userNegativePrompt.trim()
  if (!trimmed) return preset.negativePromptSuffix
  if (trimmed.toLowerCase().includes(preset.negativePromptSuffix.toLowerCase())) return trimmed
  return `${trimmed}, ${preset.negativePromptSuffix}`
}
