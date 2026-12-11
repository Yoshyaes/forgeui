import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('forgeAPI', {
  versions: {
    node: () => process.versions.node,
    chrome: () => process.versions.chrome,
    electron: () => process.versions.electron,
  },
  
  // Ollama AI
  ollama: {
    checkConnection: () => ipcRenderer.invoke('ollama:check-connection'),
    generate: (prompt: string, options?: object) => ipcRenderer.invoke('ollama:generate', prompt, options),
    generateUI: (prompt: string, options?: object) => ipcRenderer.invoke('ollama:generate-ui', prompt, options),
    listModels: () => ipcRenderer.invoke('ollama:list-models'),
  },
  
  // ComfyUI Image Generation
  comfyui: {
    checkConnection: () => ipcRenderer.invoke('comfyui:check-connection'),
    // Health monitor (main process): pushed on change, read or forced on demand.
    getHealth: () => ipcRenderer.invoke('comfyui:get-health'),
    checkHealth: () => ipcRenderer.invoke('comfyui:check-health'),
    onHealth: (callback: (health: object) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, health: object) => callback(health);
      ipcRenderer.on('comfyui:health', handler);
      return () => ipcRenderer.removeListener('comfyui:health', handler);
    },
    listModels: () => ipcRenderer.invoke('comfyui:list-models'),
    generateImage: (prompt: string, negativePrompt?: string, options?: object) => ipcRenderer.invoke('comfyui:generate-image', prompt, negativePrompt, options),
    getCheckpoints: () => ipcRenderer.invoke('comfyui:get-checkpoints'),
    getLoRAs: () => ipcRenderer.invoke('comfyui:get-loras'),
    getSamplers: () => ipcRenderer.invoke('comfyui:get-samplers'),
    getSchedulers: () => ipcRenderer.invoke('comfyui:get-schedulers'),
    generateAdvanced: (prompt: string, negativePrompt?: string, options?: object) => ipcRenderer.invoke('comfyui:generate-advanced', prompt, negativePrompt, options),
    // FLUX support
    generateFlux: (prompt: string, negativePrompt?: string, options?: object) => ipcRenderer.invoke('comfyui:generate-flux', prompt, negativePrompt, options),
    generateWithQualityMode: (prompt: string, negativePrompt?: string, qualityMode?: string, options?: object) => ipcRenderer.invoke('comfyui:generate-with-quality-mode', prompt, negativePrompt, qualityMode, options),
    hasFluxSupport: () => ipcRenderer.invoke('comfyui:has-flux-support'),
    getFluxModels: () => ipcRenderer.invoke('comfyui:get-flux-models'),
    getUpscaleModels: () => ipcRenderer.invoke('comfyui:get-upscale-models'),
    // Upscaling
    upscaleImage: (imageFilename: string, options?: { model?: string; scale?: number }) => ipcRenderer.invoke('comfyui:upscale-image', imageFilename, options),
    // Progress tracking
    generateWithProgress: (prompt: string, negativePrompt?: string, options?: object) => ipcRenderer.invoke('comfyui:generate-with-progress', prompt, negativePrompt, options),
    isWebSocketConnected: () => ipcRenderer.invoke('comfyui:is-websocket-connected'),
    onProgress: (callback: (progress: object) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: object) => callback(progress);
      ipcRenderer.on('comfyui:progress', handler);
      return () => ipcRenderer.removeListener('comfyui:progress', handler);
    },
    // ControlNet
    getControlNetModels: () => ipcRenderer.invoke('comfyui:get-controlnet-models'),
    hasControlNetSupport: () => ipcRenderer.invoke('comfyui:has-controlnet-support'),
    generateWithControlNet: (
      prompt: string,
      negativePrompt: string,
      referenceImageFilename: string,
      options: {
        controlnetModel: string;
        controlnetType: string;
        strength?: number;
        width?: number;
        height?: number;
        steps?: number;
        cfg?: number;
        checkpoint?: string;
      }
    ) => ipcRenderer.invoke('comfyui:generate-with-controlnet', prompt, negativePrompt, referenceImageFilename, options),
    // IP-Adapter
    getIPAdapterModels: () => ipcRenderer.invoke('comfyui:get-ipadapter-models'),
    getClipVisionModels: () => ipcRenderer.invoke('comfyui:get-clip-vision-models'),
    hasIPAdapterSupport: () => ipcRenderer.invoke('comfyui:has-ipadapter-support'),
    generateWithIPAdapter: (
      prompt: string,
      negativePrompt: string,
      styleReferenceFilename: string,
      options: {
        ipadapterModel: string;
        clipVisionModel?: string;
        weight?: number;
        weightType?: string;
        startAt?: number;
        endAt?: number;
        width?: number;
        height?: number;
        steps?: number;
        cfg?: number;
        checkpoint?: string;
      }
    ) => ipcRenderer.invoke('comfyui:generate-with-ipadapter', prompt, negativePrompt, styleReferenceFilename, options),
    // Batch generation
    generateBatch: (prompt: string, negativePrompt?: string, count?: number, options?: object) =>
      ipcRenderer.invoke('comfyui:generate-batch', prompt, negativePrompt, count, options),
    generateBatchParallel: (prompt: string, negativePrompt?: string, count?: number, options?: object) =>
      ipcRenderer.invoke('comfyui:generate-batch-parallel', prompt, negativePrompt, count, options),
    generateVariation: (sourceImageFilename: string, prompt: string, negativePrompt?: string, options?: object) =>
      ipcRenderer.invoke('comfyui:generate-variation', sourceImageFilename, prompt, negativePrompt, options),
    generateVariationBatch: (sourceImageFilename: string, prompt: string, negativePrompt?: string, count?: number, options?: object) =>
      ipcRenderer.invoke('comfyui:generate-variation-batch', sourceImageFilename, prompt, negativePrompt, count, options),
    onBatchProgress: (callback: (progress: { completed: number; total: number; imageUrl?: string }) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: { completed: number; total: number; imageUrl?: string }) => callback(progress);
      ipcRenderer.on('comfyui:batch-progress', handler);
      return () => ipcRenderer.removeListener('comfyui:batch-progress', handler);
    },

    // === V2 Enhanced Generation (State-of-the-Art Diffusion) ===
    // Main V2 generation method with advanced quality modes
    generateV2: (
      prompt: string,
      negativePrompt?: string,
      qualityMode?: 'instant' | 'fast' | 'balanced' | 'quality' | 'maximum',
      options?: object
    ) => ipcRenderer.invoke('comfyui:generate-v2', prompt, negativePrompt, qualityMode, options),

    // PAG (Perturbed-Attention Guidance) generation
    generateWithPAG: (
      prompt: string,
      negativePrompt?: string,
      options?: { pagScale?: number; width?: number; height?: number; steps?: number; cfg?: number; sampler?: object },
      isFlux?: boolean
    ) => ipcRenderer.invoke('comfyui:generate-with-pag', prompt, negativePrompt, options, isFlux),

    // Multi-pass refinement generation
    generateWithMultiPass: (
      prompt: string,
      negativePrompt?: string,
      qualityLevel?: 'balanced' | 'quality' | 'maximum',
      options?: object
    ) => ipcRenderer.invoke('comfyui:generate-with-multipass', prompt, negativePrompt, qualityLevel, options),

    // Enhanced upscaling with optional refinement
    upscaleWithRefinement: (
      imageFilename: string,
      prompt?: string,
      negativePrompt?: string,
      options?: { scale?: 2 | 4; model?: string; refine?: boolean; refineDenoise?: number }
    ) => ipcRenderer.invoke('comfyui:upscale-with-refinement', imageFilename, prompt, negativePrompt, options),

    // V2 feature detection
    hasPAGSupport: () => ipcRenderer.invoke('comfyui:has-pag-support'),
    hasGLIGENSupport: () => ipcRenderer.invoke('comfyui:has-gligen-support'),
    hasUltimateUpscaleSupport: () => ipcRenderer.invoke('comfyui:has-ultimate-upscale-support'),
    getV2FeatureSupport: () => ipcRenderer.invoke('comfyui:get-v2-feature-support'),
    getQualityModesV2: () => ipcRenderer.invoke('comfyui:get-quality-modes-v2'),
    getDebugInfo: () => ipcRenderer.invoke('comfyui:get-debug-info'),
    getLastFluxError: () => ipcRenderer.invoke('comfyui:get-last-flux-error'),
    // Studio engine (src/shared/studio.ts)
    generateStudio: (request: object) => ipcRenderer.invoke('comfyui:generate-studio', request),
    getStudioCapabilities: () => ipcRenderer.invoke('comfyui:get-studio-capabilities'),
    cancelStudio: () => ipcRenderer.invoke('comfyui:cancel-studio'),
    clearQueue: () => ipcRenderer.invoke('comfyui:clear-queue'),
    fetchImageAsDataUrl: (imageUrl: string) => ipcRenderer.invoke('comfyui:fetch-image-as-data-url', imageUrl),

    // Inpainting / Image editing
    uploadImage: (imageData: string, filename?: string) =>
      ipcRenderer.invoke('comfyui:upload-image', imageData, filename),
    inpaint: (
      sourceImageData: string,
      maskData: string,
      prompt: string,
      negativePrompt?: string,
      options?: {
        denoise?: number;
        steps?: number;
        cfg?: number;
        checkpoint?: string;
        useFlux?: boolean;
      }
    ) => ipcRenderer.invoke('comfyui:inpaint', sourceImageData, maskData, prompt, negativePrompt, options),
    editImage: (
      sourceImageData: string,
      prompt: string,
      negativePrompt?: string,
      options?: {
        denoise?: number;
        steps?: number;
        cfg?: number;
        checkpoint?: string;
      }
    ) => ipcRenderer.invoke('comfyui:edit-image', sourceImageData, prompt, negativePrompt, options),
  },

  // Prompt Enhancer
  prompt: {
    analyze: (prompt: string) => ipcRenderer.invoke('prompt:analyze', prompt),
    enhance: (
      prompt: string,
      options?: { stylePreset?: string; autoEnhance?: boolean; customNegative?: string }
    ) => ipcRenderer.invoke('prompt:enhance', prompt, options),
    getPresets: (category?: string) => ipcRenderer.invoke('prompt:get-presets', category),
    getPreset: (id: string) => ipcRenderer.invoke('prompt:get-preset', id),
    suggest: (partialPrompt: string) => ipcRenderer.invoke('prompt:suggest', partialPrompt),
    generateVariations: (basePrompt: string, count?: number) => ipcRenderer.invoke('prompt:generate-variations', basePrompt, count),
  },

  // Project Management
  project: {
    // Legacy methods (for backward compatibility)
    create: (name: string) => ipcRenderer.invoke('project:create', name),
    open: (id: string) => ipcRenderer.invoke('project:open', id),
    save: (id: string, data: string, thumbnail?: string) => ipcRenderer.invoke('project:save', id, data, thumbnail),
    list: () => ipcRenderer.invoke('project:list'),
    delete: (id: string) => ipcRenderer.invoke('project:delete', id),
    rename: (id: string, name: string) => ipcRenderer.invoke('project:rename', id, name),
    // Enhanced project methods (FullProject support)
    createFull: (name: string, templateId?: string, workspaceId?: string) =>
      ipcRenderer.invoke('project:create-full', name, templateId, workspaceId),
    getFull: (id: string) => ipcRenderer.invoke('project:get-full', id),
    saveFull: (project: object) => ipcRenderer.invoke('project:save-full', project),
    duplicate: (id: string, newName?: string) => ipcRenderer.invoke('project:duplicate', id, newName),
    getRecent: (limit?: number) => ipcRenderer.invoke('project:get-recent', limit),
    saveAIOutput: (projectId: string, output: object) =>
      ipcRenderer.invoke('project:save-ai-output', projectId, output),
  },

  // Workspace Management
  workspace: {
    create: (name: string, color?: string, parentId?: string) =>
      ipcRenderer.invoke('workspace:create', name, color, parentId),
    list: () => ipcRenderer.invoke('workspace:list'),
    update: (id: string, updates: object) => ipcRenderer.invoke('workspace:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('workspace:delete', id),
  },

  // Template Management
  template: {
    list: () => ipcRenderer.invoke('template:list'),
    createFromProject: (projectId: string, name: string, description: string) =>
      ipcRenderer.invoke('template:create-from-project', projectId, name, description),
    delete: (id: string) => ipcRenderer.invoke('template:delete', id),
  },
  
  // Code Export
  export: {
    react: (data: object) => ipcRenderer.invoke('export:react', data),
    html: (data: object) => ipcRenderer.invoke('export:html', data),
    svg: (data: object) => ipcRenderer.invoke('export:svg', data),
  },
  
  // Cloud AI (OpenAI, Replicate)
  cloud: {
    setApiKey: (provider: string, key: string) => ipcRenderer.invoke('cloud:set-api-key', provider, key),
    getProviders: () => ipcRenderer.invoke('cloud:get-providers'),
    checkConnections: () => ipcRenderer.invoke('cloud:check-connections'),
    getAvailableProviders: () => ipcRenderer.invoke('cloud:get-available-providers'),
    generateImage: (prompt: string, provider: string, options?: object) => ipcRenderer.invoke('cloud:generate-image', prompt, provider, options),
    imageToCode: (imageBase64: string, provider: string, options?: object) => ipcRenderer.invoke('cloud:image-to-code', imageBase64, provider, options),
    analyzeDesign: (imageBase64: string) => ipcRenderer.invoke('cloud:analyze-design', imageBase64),
    runPipeline: (prompt: string, config: object) => ipcRenderer.invoke('cloud:run-pipeline', prompt, config),
    estimateCost: (config: object) => ipcRenderer.invoke('cloud:estimate-cost', config),

    // Inpainting / Image editing
    inpaint: (
      provider: 'replicate',
      imageBase64: string,
      maskBase64: string,
      prompt: string,
      options?: {
        negativePrompt?: string;
        numInferenceSteps?: number;
        guidanceScale?: number;
      }
    ) => ipcRenderer.invoke('cloud:inpaint', provider, imageBase64, maskBase64, prompt, options),
    editImage: (
      provider: 'replicate',
      imageBase64: string,
      prompt: string,
      options?: {
        negativePrompt?: string;
        strength?: number;
        numInferenceSteps?: number;
        guidanceScale?: number;
      }
    ) => ipcRenderer.invoke('cloud:edit-image', provider, imageBase64, prompt, options),
  },

  // Gallery - Image generation history
  gallery: {
    addImage: (image: object) => ipcRenderer.invoke('gallery:add-image', image),
    listImages: (options?: object) => ipcRenderer.invoke('gallery:list-images', options),
    getImage: (id: string) => ipcRenderer.invoke('gallery:get-image', id),
    updateImage: (id: string, updates: object) => ipcRenderer.invoke('gallery:update-image', id, updates),
    deleteImage: (id: string) => ipcRenderer.invoke('gallery:delete-image', id),
    bulkDelete: (ids: string[]) => ipcRenderer.invoke('gallery:bulk-delete', ids),
    createCollection: (collection: object) => ipcRenderer.invoke('gallery:create-collection', collection),
    listCollections: () => ipcRenderer.invoke('gallery:list-collections'),
    getCollection: (id: string) => ipcRenderer.invoke('gallery:get-collection', id),
    updateCollection: (id: string, updates: object) => ipcRenderer.invoke('gallery:update-collection', id, updates),
    deleteCollection: (id: string) => ipcRenderer.invoke('gallery:delete-collection', id),
    getAllTags: () => ipcRenderer.invoke('gallery:get-all-tags'),
    getStats: () => ipcRenderer.invoke('gallery:get-stats'),
    cacheImage: (imageUrl: string, id: string) => ipcRenderer.invoke('gallery:cache-image', imageUrl, id),
    repairImages: () => ipcRenderer.invoke('gallery:repair-images'),
    getImageData: (imagePath: string) => ipcRenderer.invoke('gallery:get-image-data', imagePath),
  },

  // Job folder (Documents\ForgeUI\jobs). See src/shared/jobs.ts.
  jobs: {
    setWatching: (on: boolean) => ipcRenderer.invoke('jobs:set-watching', on),
    getStatus: () => ipcRenderer.invoke('jobs:get-status'),
    openFolder: () => ipcRenderer.invoke('jobs:open-folder'),
    onStatus: (callback: (status: object) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: object) => callback(status);
      ipcRenderer.on('jobs:status', handler);
      return () => ipcRenderer.removeListener('jobs:status', handler);
    },
    onRun: (callback: (payload: object) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: object) => callback(payload);
      ipcRenderer.on('jobs:run', handler);
      return () => ipcRenderer.removeListener('jobs:run', handler);
    },
    reportResult: (requestId: string, outcome: object) => ipcRenderer.send('jobs:result', requestId, outcome),
  },

  // Video Generation
  video: {
    checkModels: () => ipcRenderer.invoke('video:check-models'),
    generateTextToVideo: (prompt: string, negativePrompt: string, options: object) =>
      ipcRenderer.invoke('video:generate-text-to-video', prompt, negativePrompt, options),
    generateImageToVideo: (prompt: string, negativePrompt: string, initImageBase64: string, options: object) =>
      ipcRenderer.invoke('video:generate-image-to-video', prompt, negativePrompt, initImageBase64, options),
    getVideos: (options?: object) => ipcRenderer.invoke('video:get-videos', options),
    getVideo: (id: string) => ipcRenderer.invoke('video:get-video', id),
    deleteVideo: (id: string) => ipcRenderer.invoke('video:delete-video', id),
    updateVideo: (id: string, updates: object) => ipcRenderer.invoke('video:update-video', id, updates),
    getVideoData: (filePath: string) => ipcRenderer.invoke('video:get-video-data', filePath),
    uploadVideo: (filePath: string, filename?: string) => ipcRenderer.invoke('video:upload', filePath, filename),
    upscaleVideo: (videoPath: string, options?: object) => ipcRenderer.invoke('video:upscale', videoPath, options),
    upscaleVideoById: (videoId: string, options?: object) => ipcRenderer.invoke('video:upscale-by-id', videoId, options),
    onProgress: (callback: (progress: object) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: object) => callback(progress);
      ipcRenderer.on('video:progress', handler);
      return () => ipcRenderer.removeListener('video:progress', handler);
    },
  },

  // Director mode (multi-shot storyboarding)
  director: {
    planShots: (concept: string, shotCount: number) => ipcRenderer.invoke('director:plan-shots', concept, shotCount),
    generate: (concept: string, shots: object[]) => ipcRenderer.invoke('director:generate', concept, shots),
    onProgress: (callback: (progress: object) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: object) => callback(progress);
      ipcRenderer.on('director:progress', handler);
      return () => ipcRenderer.removeListener('director:progress', handler);
    },
  },

  // Save generated files into a user-chosen folder
  assets: {
    saveFiles: (payload: { files: Array<{ name: string; dataUrl?: string; text?: string }>; suggestedFolderName?: string }) =>
      ipcRenderer.invoke('assets:save-files', payload),
  },

  // File system utilities
  dialog: {
    openFile: (options?: { title?: string; filters?: { name: string; extensions: string[] }[]; multiple?: boolean }) =>
      ipcRenderer.invoke('dialog:open-file', options),
  },
  file: {
    readAsBase64: (filePath: string) => ipcRenderer.invoke('file:read-as-base64', filePath),
  },

  // Streaming events
  onAIStream: (callback: (chunk: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, chunk: string) => callback(chunk);
    ipcRenderer.on('ai:stream', handler);
    return () => ipcRenderer.removeListener('ai:stream', handler);
  },

  onAIComplete: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('ai:complete', handler);
    return () => ipcRenderer.removeListener('ai:complete', handler);
  },

  onPipelineProgress: (callback: (step: object) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, step: object) => callback(step);
    ipcRenderer.on('pipeline:progress', handler);
    return () => ipcRenderer.removeListener('pipeline:progress', handler);
  },
});
