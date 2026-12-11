/**
 * Game Asset Studio core library — public API.
 *
 *   catalogs   styles.ts, assetTypes.ts, palettes.ts
 *   request    buildRequest.ts   (emits a StudioGenerateRequest + PostProcessRecipe)
 *   pixels     pixelOps.ts       (pure ImageData-like ops + applyRecipe)
 *   sheets     spriteSheet.ts    (slice / normalise / pack / export)
 *   DOM glue   canvasIO.ts
 */
export * from './types'
export * from './palettes'
export * from './styles'
export * from './assetTypes'
export * from './buildRequest'
export * from './pixelOps'
export * from './spriteSheet'
export * from './canvasIO'
