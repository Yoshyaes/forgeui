/**
 * Studio workflow builder — pure functions that turn a fully-resolved spec into a
 * ComfyUI API-format graph. No I/O, no randomness: the seed is injected.
 *
 * One builder covers every family the Studio engine routes to:
 *   - flux            UNETLoader + DualCLIPLoader + VAELoader, FluxGuidance, ModelSamplingFlux
 *   - sdxl            CheckpointLoaderSimple (photoreal SDXL, e.g. Juggernaut)
 *   - illustrious     CheckpointLoaderSimple (+ optional clip skip)
 *   - sdxl-lightning  CheckpointLoaderSimple (few-step distilled)
 *
 * Optional stages, in execution order:
 *   LoRA chain -> IP-Adapter reference -> PAG -> base sample (txt2img or img2img)
 *   -> hires-fix second pass -> seamless-tile seam healing -> model upscale -> final resize
 *   -> SaveImage
 *
 * Only core ComfyUI nodes are used, plus the core `PerturbedAttentionGuidance` node. The one
 * exception is the reference stage, which needs the ComfyUI_IPAdapter_plus custom nodes
 * (the engine only plans it when they are installed).
 * Every image leaves through a single SaveImage node whose id is STUDIO_SAVE_NODE_ID.
 */
import type { StudioLora, StudioModelFamily } from '../../shared/studio'

export const STUDIO_SAVE_NODE_ID = 'save'

export type StudioHiresMethod = 'model' | 'pixel' | 'latent'

export interface StudioWorkflowSpec {
  family: StudioModelFamily
  /** Checkpoint filename (SDXL families) or diffusion-model filename (flux). */
  checkpoint: string
  /** Required for flux: the separate text encoders and VAE. */
  flux?: { clipL: string; t5: string; vae: string; weightDtype?: string }

  positive: string
  negative: string

  /** Base-pass render size. Must already be snapped to a valid multiple for the family. */
  width: number
  height: number
  /** Latent batch size. All images in a latent batch share `seed` (ComfyUI varies noise by index). */
  batchSize?: number
  seed: number

  steps: number
  cfg: number
  /** FLUX distilled guidance (FluxGuidance node). Ignored for SDXL families. */
  guidance?: number
  sampler: string
  scheduler: string
  /** CLIP skip as users know it: 2 = stop at the penultimate layer. SDXL families only. */
  clipSkip?: number

  loras?: StudioLora[]
  /** Perturbed-attention guidance scale. SDXL families only (the node has no effect on FLUX). */
  pagScale?: number

  /** img2img source: a filename in ComfyUI's input dir. */
  initImage?: { filename: string; denoise: number }

  /**
   * Identity reference (IP-Adapter Plus nodes): patches the model every pass samples with, so
   * all images keep the reference's subject. SDXL families only.
   */
  reference?: StudioReferenceSpec

  /** Second pass at higher resolution. */
  hires?: {
    scale: number
    denoise: number
    steps: number
    /** model = ESRGAN-style upscale then resample; pixel = lanczos then resample; latent = latent upscale then resample. */
    method: StudioHiresMethod
    /** Required when method is 'model'. */
    upscaleModel?: string
  }

  /**
   * Seamless tiling by seam healing: the image is rolled so its edges meet in the
   * middle, the seams are re-sampled under a soft mask, and it is rolled back.
   * Two masked passes are needed so that no re-sampled pixel ever touches an edge.
   */
  tileable?: { denoise: number; steps: number }

  /** Model upscale after everything else. */
  upscale?: { model: string; factor: 2 | 4 }

  /** Final lanczos resize to an exact output size (used when the render size differs from the requested size). */
  outputSize?: { width: number; height: number }

  filenamePrefix?: string
}

export interface StudioReferenceSpec {
  /** A filename in ComfyUI's input dir. */
  filename: string
  /** File in models/ipadapter, e.g. ip-adapter-plus-face_sdxl_vit-h.safetensors. */
  ipadapter: string
  /** File in models/clip_vision matching the adapter (ViT-H for the *_vit-h adapters). */
  clipVision: string
  weight: number
  /** IPAdapterAdvanced weight_type, e.g. 'linear'. */
  weightType: string
  startAt: number
  endAt: number
}

export interface StudioWorkflowBuild {
  /** API-format graph, ready to POST as `{ prompt, client_id }`. */
  prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }>
  saveNodeId: string
  /** Pixel size of the saved images. */
  outputWidth: number
  outputHeight: number
}

type Ref = [string, number]

const isFlux = (family: StudioModelFamily) => family === 'flux'

/** FLUX latents need 16px multiples; SDXL latents need 8px. */
export function studioSizeMultiple(family: StudioModelFamily): number {
  return isFlux(family) ? 16 : 8
}

function snap(value: number, multiple: number): number {
  return Math.max(multiple, Math.round(value / multiple) * multiple)
}

/** Size of the image after the hires pass (or the base size when there is none). */
export function computeStudioSampleSize(spec: Pick<StudioWorkflowSpec, 'family' | 'width' | 'height' | 'hires'>): { width: number; height: number } {
  if (!spec.hires) return { width: spec.width, height: spec.height }
  const m = studioSizeMultiple(spec.family)
  return { width: snap(spec.width * spec.hires.scale, m), height: snap(spec.height * spec.hires.scale, m) }
}

/** Size of the saved image after every stage. */
export function computeStudioOutputSize(
  spec: Pick<StudioWorkflowSpec, 'family' | 'width' | 'height' | 'hires' | 'upscale' | 'outputSize'>
): { width: number; height: number } {
  if (spec.outputSize) return { ...spec.outputSize }
  const sampled = computeStudioSampleSize(spec)
  const factor = spec.upscale?.factor ?? 1
  return { width: sampled.width * factor, height: sampled.height * factor }
}

class Graph {
  readonly nodes: StudioWorkflowBuild['prompt'] = {}

  add(id: string, classType: string, inputs: Record<string, unknown>, output = 0): Ref {
    if (this.nodes[id]) throw new Error(`StudioWorkflow: duplicate node id "${id}"`)
    this.nodes[id] = { class_type: classType, inputs }
    return [id, output]
  }
}

interface ModelStack {
  model: Ref
  clip: Ref
  vae: Ref
}

function buildModelStack(g: Graph, spec: StudioWorkflowSpec): ModelStack {
  let model: Ref
  let clip: Ref
  let vae: Ref

  if (isFlux(spec.family)) {
    if (!spec.flux) throw new Error('StudioWorkflow: flux spec requires clipL, t5 and vae filenames')
    model = g.add('unet', 'UNETLoader', { unet_name: spec.checkpoint, weight_dtype: spec.flux.weightDtype ?? 'default' })
    clip = g.add('clip', 'DualCLIPLoader', { clip_name1: spec.flux.t5, clip_name2: spec.flux.clipL, type: 'flux' })
    vae = g.add('vae', 'VAELoader', { vae_name: spec.flux.vae })
  } else {
    g.add('ckpt', 'CheckpointLoaderSimple', { ckpt_name: spec.checkpoint })
    model = ['ckpt', 0]
    clip = ['ckpt', 1]
    vae = ['ckpt', 2]
  }

  // LoRAs patch the model and text encoder before anything else reads them.
  ;(spec.loras ?? []).forEach((lora, i) => {
    const id = `lora${i + 1}`
    g.add(id, 'LoraLoader', {
      model,
      clip,
      lora_name: lora.name,
      strength_model: lora.strength,
      strength_clip: lora.strength,
    })
    model = [id, 0]
    clip = [id, 1]
  })

  if (!isFlux(spec.family) && spec.clipSkip && spec.clipSkip > 1) {
    clip = g.add('clip_skip', 'CLIPSetLastLayer', { clip, stop_at_clip_layer: -Math.round(spec.clipSkip) })
  }

  return { model, clip, vae }
}

/**
 * IP-Adapter identity reference. The reference is cropped to a centred square for CLIP vision
 * (a head-and-shoulders portrait keeps the face), encoded, and applied to the model.
 */
function applyReference(g: Graph, model: Ref, ref: StudioReferenceSpec): Ref {
  const loaded = g.add('ref_load', 'LoadImage', { image: ref.filename })
  const prepped = g.add('ref_prep', 'PrepImageForClipVision', {
    image: loaded, interpolation: 'LANCZOS', crop_position: 'center', sharpening: 0,
  })
  const ipadapter = g.add('ref_ipadapter', 'IPAdapterModelLoader', { ipadapter_file: ref.ipadapter })
  const clipVision = g.add('ref_clip_vision', 'CLIPVisionLoader', { clip_name: ref.clipVision })
  return g.add('ref_apply', 'IPAdapterAdvanced', {
    model,
    ipadapter,
    image: prepped,
    clip_vision: clipVision,
    weight: ref.weight,
    weight_type: ref.weightType,
    combine_embeds: 'concat',
    start_at: ref.startAt,
    end_at: ref.endAt,
    embeds_scaling: 'V only',
  })
}

/** Shift FLUX's noise schedule for the resolution being sampled. */
function fluxSampling(g: Graph, id: string, model: Ref, width: number, height: number): Ref {
  return g.add(id, 'ModelSamplingFlux', { model, max_shift: 1.15, base_shift: 0.5, width, height })
}

/** Roll an image so its content moves left by dx and up by dy, wrapping around. */
function rollImage(g: Graph, id: string, image: Ref, width: number, height: number, dx: number, dy: number): Ref {
  let out = image
  if (dx > 0) {
    const left = g.add(`${id}_xl`, 'ImageCrop', { image: out, width: dx, height, x: 0, y: 0 })
    const right = g.add(`${id}_xr`, 'ImageCrop', { image: out, width: width - dx, height, x: dx, y: 0 })
    out = g.add(`${id}_x`, 'ImageStitch', {
      image1: right, image2: left, direction: 'right', match_image_size: false, spacing_width: 0, spacing_color: 'black',
    })
  }
  if (dy > 0) {
    const top = g.add(`${id}_yt`, 'ImageCrop', { image: out, width, height: dy, x: 0, y: 0 })
    const bottom = g.add(`${id}_yb`, 'ImageCrop', { image: out, width, height: height - dy, x: 0, y: dy })
    out = g.add(`${id}_y`, 'ImageStitch', {
      image1: bottom, image2: top, direction: 'down', match_image_size: false, spacing_width: 0, spacing_color: 'black',
    })
  }
  return out
}

/** Surround an image with `pad` pixels of its own wrapped content, so edge-sensitive filters see the neighbouring tile. */
function wrapPadImage(g: Graph, id: string, image: Ref, width: number, height: number, pad: number): Ref {
  const stitch = (nid: string, a: Ref, b: Ref, direction: 'right' | 'down') =>
    g.add(nid, 'ImageStitch', { image1: a, image2: b, direction, match_image_size: false, spacing_width: 0, spacing_color: 'black' })
  const fromRight = g.add(`${id}_r`, 'ImageCrop', { image, width: pad, height, x: width - pad, y: 0 })
  const fromLeft = g.add(`${id}_l`, 'ImageCrop', { image, width: pad, height, x: 0, y: 0 })
  const row = stitch(`${id}_h2`, stitch(`${id}_h1`, fromRight, image, 'right'), fromLeft, 'right')
  const paddedWidth = width + pad * 2
  const fromBottom = g.add(`${id}_b`, 'ImageCrop', { image: row, width: paddedWidth, height: pad, x: 0, y: height - pad })
  const fromTop = g.add(`${id}_t`, 'ImageCrop', { image: row, width: paddedWidth, height: pad, x: 0, y: 0 })
  return stitch(`${id}_v2`, stitch(`${id}_v1`, fromBottom, row, 'down'), fromTop, 'down')
}

/** Geometry of the seam-healing masks for a given image size. Exported for tests. */
export function computeTileSeamGeometry(width: number, height: number) {
  const short = Math.min(width, height)
  const band = Math.max(32, Math.round(short / 8 / 8) * 8)
  const margin = band / 2
  const blur = Math.max(1, Math.min(31, Math.floor(band / 4)))
  return {
    band,
    margin,
    blur,
    /** First roll: brings the tile edges to the centre. */
    roll1: { dx: Math.round(width / 2 / 8) * 8, dy: Math.round(height / 2 / 8) * 8 },
    /** Second and third rolls (together with the first they add up to a full wrap, i.e. the original framing). */
    roll2: { dx: Math.round(width / 4 / 8) * 8, dy: Math.round(height / 4 / 8) * 8 },
  }
}

interface SeamPassContext {
  g: Graph
  model: Ref
  positive: Ref
  negative: Ref
  vae: Ref
  spec: StudioWorkflowSpec
}

function softMask(g: Graph, id: string, mask: Ref, blur: number): Ref {
  const asImage = g.add(`${id}_img`, 'MaskToImage', { mask })
  const blurred = g.add(`${id}_blur`, 'ImageBlur', { image: asImage, blur_radius: blur, sigma: Math.min(10, Math.max(1, blur / 3)) })
  return g.add(`${id}_soft`, 'ImageToMask', { image: blurred, channel: 'red' })
}

/** Re-sample only the masked region and paste it back so unmasked pixels stay bit-identical. */
function seamPass(ctx: SeamPassContext, id: string, image: Ref, mask: Ref, seedOffset: number): Ref {
  const { g, spec } = ctx
  const encoded = g.add(`${id}_encode`, 'VAEEncode', { pixels: image, vae: ctx.vae })
  const masked = g.add(`${id}_latent`, 'SetLatentNoiseMask', { samples: encoded, mask })
  const sampled = g.add(`${id}_sample`, 'KSampler', {
    model: ctx.model,
    positive: ctx.positive,
    negative: ctx.negative,
    latent_image: masked,
    seed: spec.seed + seedOffset,
    steps: spec.tileable!.steps,
    cfg: spec.cfg,
    sampler_name: spec.sampler,
    scheduler: spec.scheduler,
    denoise: spec.tileable!.denoise,
  })
  const decoded = g.add(`${id}_decode`, 'VAEDecode', { samples: sampled, vae: ctx.vae })
  return g.add(`${id}_paste`, 'ImageCompositeMasked', { destination: image, source: decoded, x: 0, y: 0, resize_source: false, mask })
}

function healTileSeams(ctx: SeamPassContext, image: Ref, width: number, height: number): Ref {
  const { g } = ctx
  const geo = computeTileSeamGeometry(width, height)
  const { band, margin, blur } = geo
  const rect = (id: string, w: number, h: number) => g.add(id, 'SolidMask', { value: 1, width: w, height: h })
  const place = (id: string, destination: Ref, source: Ref, x: number, y: number) =>
    g.add(id, 'MaskComposite', { destination, source, x: Math.round(x), y: Math.round(y), operation: 'add' })

  // Pass 1 — edges are now a cross through the centre. The arms stop short of the
  // borders so nothing re-sampled touches an edge (that would create a new seam).
  const view1 = rollImage(g, 'tile_roll1', image, width, height, geo.roll1.dx, geo.roll1.dy)
  const cx = width - geo.roll1.dx
  const cy = height - geo.roll1.dy
  const empty1 = g.add('tile_m1_base', 'SolidMask', { value: 0, width, height })
  const cross = place(
    'tile_m1_h',
    place('tile_m1_v', empty1, rect('tile_m1_vbar', band, height - margin * 2), cx - band / 2, margin),
    rect('tile_m1_hbar', width - margin * 2, band),
    margin,
    cy - band / 2
  )
  const healed1 = seamPass(ctx, 'tile_p1', view1, softMask(g, 'tile_m1', cross, blur), 101)

  // Pass 2 — roll again so the four seam stubs left at the borders land in the interior.
  const view2 = rollImage(g, 'tile_roll2', healed1, width, height, geo.roll2.dx, geo.roll2.dy)
  const stub = margin * 2 + band
  const vx = (((cx - geo.roll2.dx) % width) + width) % width
  const vy = (((0 - geo.roll2.dy) % height) + height) % height
  const hx = (((0 - geo.roll2.dx) % width) + width) % width
  const hy = (((cy - geo.roll2.dy) % height) + height) % height
  const empty2 = g.add('tile_m2_base', 'SolidMask', { value: 0, width, height })
  const stubs = place(
    'tile_m2_h',
    place('tile_m2_v', empty2, rect('tile_m2_vstub', band, stub), vx - band / 2, vy - stub / 2),
    rect('tile_m2_hstub', stub, band),
    hx - stub / 2,
    hy - band / 2
  )
  const healed2 = seamPass(ctx, 'tile_p2', view2, softMask(g, 'tile_m2', stubs, blur), 202)

  // Roll the remainder of the way round so the result has the original framing.
  const back = { dx: (width * 2 - geo.roll1.dx - geo.roll2.dx) % width, dy: (height * 2 - geo.roll1.dy - geo.roll2.dy) % height }
  return rollImage(g, 'tile_roll3', healed2, width, height, back.dx, back.dy)
}

export function buildStudioWorkflow(spec: StudioWorkflowSpec): StudioWorkflowBuild {
  const g = new Graph()
  const flux = isFlux(spec.family)
  const batchSize = Math.max(1, Math.round(spec.batchSize ?? 1))
  const stack = buildModelStack(g, spec)
  const { clip, vae } = stack
  if (spec.reference && flux) throw new Error('StudioWorkflow: an IP-Adapter reference needs an SDXL-family model, not FLUX')
  // The reference patches the model before PAG, so the base, hires and seam passes all keep it.
  const baseModel = spec.reference ? applyReference(g, stack.model, spec.reference) : stack.model

  // --- Conditioning -------------------------------------------------------
  let positive = g.add('positive', 'CLIPTextEncode', { text: spec.positive, clip })
  const negative = g.add('negative', 'CLIPTextEncode', { text: spec.negative, clip })
  if (flux) {
    positive = g.add('guidance', 'FluxGuidance', { conditioning: positive, guidance: spec.guidance ?? 3.5 })
  }

  // --- Model patches ------------------------------------------------------
  // PAG only steers the base pass; the hires pass refines detail with the plain model.
  let sampleModel = baseModel
  if (!flux && spec.pagScale && spec.pagScale > 0) {
    sampleModel = g.add('pag', 'PerturbedAttentionGuidance', { model: baseModel, scale: spec.pagScale })
  }
  if (flux) {
    sampleModel = fluxSampling(g, 'sampling', baseModel, spec.width, spec.height)
  }

  // --- Base latent --------------------------------------------------------
  let latent: Ref
  let denoise = 1
  if (spec.initImage) {
    const loaded = g.add('init_load', 'LoadImage', { image: spec.initImage.filename })
    const fitted = g.add('init_fit', 'ImageScale', {
      image: loaded, upscale_method: 'lanczos', width: spec.width, height: spec.height, crop: 'center',
    })
    latent = g.add('init_encode', 'VAEEncode', { pixels: fitted, vae })
    if (batchSize > 1) {
      latent = g.add('init_batch', 'RepeatLatentBatch', { samples: latent, amount: batchSize })
    }
    denoise = spec.initImage.denoise
  } else {
    latent = g.add('latent', flux ? 'EmptySD3LatentImage' : 'EmptyLatentImage', {
      width: spec.width, height: spec.height, batch_size: batchSize,
    })
  }

  // --- Base sample --------------------------------------------------------
  let samples = g.add('sample', 'KSampler', {
    model: sampleModel,
    positive,
    negative,
    latent_image: latent,
    seed: spec.seed,
    steps: spec.steps,
    cfg: spec.cfg,
    sampler_name: spec.sampler,
    scheduler: spec.scheduler,
    denoise,
  })

  let size = { width: spec.width, height: spec.height }
  let image: Ref | null = null
  /** Model used for any pass after the base one, patched for the current resolution on FLUX. */
  let refineModel = flux ? sampleModel : baseModel

  // --- Hires fix ----------------------------------------------------------
  if (spec.hires) {
    const target = computeStudioSampleSize(spec)
    let hiresLatent: Ref
    if (spec.hires.method === 'latent') {
      hiresLatent = g.add('hires_latent', 'LatentUpscale', {
        samples, upscale_method: 'bislerp', width: target.width, height: target.height, crop: 'disabled',
      })
    } else {
      let pixels = g.add('base_decode', 'VAEDecode', { samples, vae })
      if (spec.hires.method === 'model') {
        if (!spec.hires.upscaleModel) throw new Error("StudioWorkflow: hires method 'model' requires upscaleModel")
        const upscaler = g.add('hires_upscaler', 'UpscaleModelLoader', { model_name: spec.hires.upscaleModel })
        pixels = g.add('hires_upscale', 'ImageUpscaleWithModel', { upscale_model: upscaler, image: pixels })
      }
      pixels = g.add('hires_resize', 'ImageScale', {
        image: pixels, upscale_method: 'lanczos', width: target.width, height: target.height, crop: 'disabled',
      })
      hiresLatent = g.add('hires_encode', 'VAEEncode', { pixels, vae })
    }
    if (flux) refineModel = fluxSampling(g, 'hires_sampling', baseModel, target.width, target.height)
    samples = g.add('hires_sample', 'KSampler', {
      model: refineModel,
      positive,
      negative,
      latent_image: hiresLatent,
      seed: spec.seed,
      steps: spec.hires.steps,
      cfg: spec.cfg,
      sampler_name: spec.sampler,
      scheduler: spec.scheduler,
      denoise: spec.hires.denoise,
    })
    size = target
  }

  image = g.add('decode', 'VAEDecode', { samples, vae })

  // --- Seamless tiling ----------------------------------------------------
  if (spec.tileable) {
    image = healTileSeams({ g, model: refineModel, positive, negative, vae, spec }, image, size.width, size.height)
  }

  // --- Model upscale ------------------------------------------------------
  if (spec.upscale) {
    const upscaler = g.nodes['hires_upscaler'] && spec.hires?.upscaleModel === spec.upscale.model
      ? (['hires_upscaler', 0] as Ref)
      : g.add('upscaler', 'UpscaleModelLoader', { model_name: spec.upscale.model })
    // Upscalers are convolutional: without the neighbouring tile's pixels the edges would stop matching.
    const pad = spec.tileable ? Math.min(32, Math.floor(Math.min(size.width, size.height) / 4)) : 0
    const source = pad ? wrapPadImage(g, 'upscale_pad', image, size.width, size.height, pad) : image
    image = g.add('upscale', 'ImageUpscaleWithModel', { upscale_model: upscaler, image: source })
    // The installed upscalers are 4x; resize (and crop any padding) to land exactly on the requested factor.
    const target = { width: size.width * spec.upscale.factor, height: size.height * spec.upscale.factor }
    const padded = { width: (size.width + pad * 2) * spec.upscale.factor, height: (size.height + pad * 2) * spec.upscale.factor }
    image = g.add('upscale_resize', 'ImageScale', {
      image, upscale_method: 'lanczos', width: padded.width, height: padded.height, crop: 'disabled',
    })
    if (pad) {
      image = g.add('upscale_crop', 'ImageCrop', {
        image, width: target.width, height: target.height, x: pad * spec.upscale.factor, y: pad * spec.upscale.factor,
      })
    }
    size = target
  }

  // --- Final resize -------------------------------------------------------
  if (spec.outputSize && (spec.outputSize.width !== size.width || spec.outputSize.height !== size.height)) {
    image = g.add('output_resize', 'ImageScale', {
      image, upscale_method: 'lanczos', width: spec.outputSize.width, height: spec.outputSize.height, crop: 'center',
    })
    size = { ...spec.outputSize }
  }

  g.add(STUDIO_SAVE_NODE_ID, 'SaveImage', { images: image, filename_prefix: spec.filenamePrefix ?? 'ForgeUI_studio' })

  return { prompt: g.nodes, saveNodeId: STUDIO_SAVE_NODE_ID, outputWidth: size.width, outputHeight: size.height }
}
