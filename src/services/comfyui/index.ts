export { comfyuiService, QUALITY_MODES, detectModelType, getModelDefaults } from './ComfyUIService'
export type {
  ComfyUIWorkflow,
  GenerateImageOptions,
  AdvancedGenerateOptions,
  LoraConfig,
  QualityMode,
  QualityModeConfig,
  FluxGenerateOptions,
  ModelType,
  GenerationProgress,
  ProgressCallback
} from './ComfyUIService'

// Upscale workflow exports
export {
  createUpscaleWorkflow,
  createUpscaleEnhanceWorkflow,
  createTiledUpscaleWorkflow,
  recommendUpscaleModel,
  UPSCALE_MODELS
} from './UpscaleWorkflow'
export type { UpscaleOptions, UpscaleWorkflow, UpscaleModelKey } from './UpscaleWorkflow'

// ControlNet workflow exports
export {
  createControlNetWorkflow,
  createMultiControlNetWorkflow,
  recommendControlNet,
  CONTROLNET_MODELS,
  PREPROCESSORS
} from './ControlNetWorkflow'
export type {
  ControlNetType,
  ControlNetConfig,
  ControlNetGenerateOptions,
  ControlNetModelKey
} from './ControlNetWorkflow'

// IP-Adapter workflow exports
export {
  createIPAdapterWorkflow,
  createIPAdapterControlNetWorkflow,
  recommendIPAdapter,
  IPADAPTER_MODELS
} from './IPAdapterWorkflow'
export type {
  IPAdapterWeightType,
  IPAdapterConfig,
  IPAdapterGenerateOptions,
  IPAdapterModelKey
} from './IPAdapterWorkflow'

// === NEW V2 DIFFUSION ENHANCEMENTS ===

// Quality Presets V2 - Advanced samplers and quality modes
export {
  QUALITY_MODES_V2,
  ADVANCED_SAMPLERS,
  UI_PROMPT_ENHANCEMENTS,
  getRecommendedSampler,
  getOptimalSteps,
  isPAGSupported,
  getRecommendedPAGScale,
} from './QualityPresetsV2'
export type {
  QualityModeV2,
  QualityModeConfigV2,
  SamplerConfig,
  PAGConfig,
  MultiPassConfig as QualityMultiPassConfig,
  UpscaleConfig as QualityUpscaleConfig,
} from './QualityPresetsV2'

// PAG (Perturbed-Attention Guidance) workflow
export {
  createFluxPAGWorkflow,
  createSDXLPAGWorkflow,
  createCheckpointPAGWorkflow,
} from './PAGWorkflow'
export type {
  PAGOptions,
  PAGGenerateOptions,
  PAGFluxOptions,
} from './PAGWorkflow'

// Multi-Pass Refinement workflow
export {
  createFluxMultiPassWorkflow,
  createSDXLMultiPassWorkflow,
  createTwoStageWorkflow,
  getMultiPassConfig,
} from './MultiPassWorkflow'
export type {
  MultiPassConfig,
  MultiPassOptions,
} from './MultiPassWorkflow'

// Advanced Upscaling workflow
export {
  createSimpleUpscaleWorkflow,
  createTiledUpscaleWorkflow as createAdvancedTiledUpscaleWorkflow,
  createUpscaleRefineWorkflow,
  createUpscaleRefineSimpleWorkflow,
  getUpscaleRecommendation,
  UPSCALE_MODELS as ADVANCED_UPSCALE_MODELS,
} from './AdvancedUpscaleWorkflow'
export type {
  UpscaleOptions as AdvancedUpscaleOptions,
  TiledUpscaleOptions,
  UpscaleRefineOptions,
} from './AdvancedUpscaleWorkflow'

// Video Generation
export { videoGenerationService } from './VideoGenerationService'
export type { TextToVideoOptions, ImageToVideoOptions, VideoGenerationProgress as VideoProgress, VideoModelStatus } from './VideoGenerationService'
export { createWanT2VWorkflow, createWanI2VWorkflow, WAN_NODES } from './WanVideoWorkflow'
export type { WanVideoOptions } from './WanVideoWorkflow'
export { createLTXVideoWorkflow, LTX_NODES } from './LTXVideoWorkflow'
export type { LTXVideoOptions } from './LTXVideoWorkflow'

// Video Upscaling workflow
export { createVideoUpscaleWorkflow, getVideoUpscaleSaveNodeId } from './VideoUpscaleWorkflow'
export type { VideoUpscaleOptions, VideoUpscaleWorkflow } from './VideoUpscaleWorkflow'

// Layout-Aware Generation workflow (GLIGEN + Scribble)
export {
  createGLIGENLayoutWorkflow,
  createScribbleToUIWorkflow,
  createStandardLayoutTemplate,
  createCustomLayout,
  UI_COMPONENTS,
} from './LayoutWorkflow'
export type {
  GLIGENBox,
  UILayout,
  LayoutGenerateOptions,
  ScribbleGenerateOptions,
} from './LayoutWorkflow'

// === STUDIO ENGINE (src/shared/studio.ts contract) ===
export {
  buildStudioWorkflow,
  computeStudioOutputSize,
  computeStudioSampleSize,
  STUDIO_SAVE_NODE_ID,
} from './StudioWorkflow'
export type { StudioWorkflowSpec, StudioWorkflowBuild, StudioHiresMethod } from './StudioWorkflow'
export {
  resolveStudioPlan,
  resolveStudioPrompts,
  buildStudioCapabilities,
  parseObjectInfo,
  classifyCheckpoint,
  planToWorkflowSpec,
  planToSettings,
  STUDIO_TIERS,
  STUDIO_PIXEL_BUDGET,
} from './StudioEngine'
export type {
  StudioPlan,
  StudioPlanFailure,
  StudioPlanHints,
  StudioTierSettings,
  StudioCapabilitiesDetail,
  StudioInstallSnapshot,
} from './StudioEngine'
