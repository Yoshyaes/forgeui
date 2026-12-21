import { app, BrowserWindow, shell, ipcMain, protocol, net, dialog } from 'electron';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { pathToFileURL } from 'node:url';
import { ollamaService } from './services/ollama';
import { comfyuiService, GenerateImageOptions, AdvancedGenerateOptions, FluxGenerateOptions, QualityMode } from './services/comfyui';
import { videoGenerationService, TextToVideoOptions, ImageToVideoOptions } from './services/comfyui/VideoGenerationService';
import { directorService, DirectorShot } from './services/comfyui/DirectorService';
import { ExportService, CanvasObjectData } from './services/export';
import {
  databaseService,
  GeneratedImage,
  ImageCollection,
  ListGenerationsOptions,
  ListVideosOptions,
  GeneratedVideo
} from './services/database';
import { cloudAIService, apiKeyManager, APIKeys, PipelineConfig, replicateProvider } from './services/cloud';
import { promptEnhancer, STYLE_PRESETS, PromptCategory } from './services/ai';
import fs from 'node:fs';
import type { StudioGenerateRequest } from './shared/studio';
import { localFileRoots, resolveAllowedPath, resolveLocalFileRequest } from './services/files/localFileProtocol';
import { ensureJobFolders, jobPaths, JobQueue } from './services/jobs/JobQueue';
import { JobBridge } from './services/jobs/jobBridge';
import { runVideoJob } from './services/jobs/videoJob';
import { ComfyHealthMonitor } from './services/comfyui/ComfyHealthMonitor';

/** Folders whose files may be handed to the renderer (local-file: and gallery:get-image-data). */
function allowedFileRoots(): string[] {
  return localFileRoots({ userData: app.getPath('userData'), documents: app.getPath('documents') });
}

export interface SaveAssetFile {
  /** Relative path inside the chosen folder. Forward-slash subfolders allowed. */
  name: string;
  dataUrl?: string;
  text?: string;
}

export interface SaveAssetFilesResult {
  success: boolean;
  directory?: string;
  written?: string[];
  error?: string;
  canceled?: boolean;
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
const UNSAFE_SEGMENT = /[<>:"|?*\x00-\x1f\\]/;

/**
 * Resolve a caller-supplied relative file name inside `directory`.
 * Returns null for anything that could escape it: absolute paths, drive letters,
 * backslashes, `..`/`.` segments, empty segments, or reserved characters.
 */
export function resolveAssetPath(directory: string, name: unknown): string | null {
  if (typeof name !== 'string' || name.length === 0 || name.length > 512) return null;
  if (name.startsWith('/') || path.isAbsolute(name)) return null;
  const segments = name.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return null;
    if (UNSAFE_SEGMENT.test(segment)) return null;
    if (segment.endsWith('.') || segment.endsWith(' ')) return null;
    if (WINDOWS_RESERVED.test(segment)) return null;
  }
  const base = path.resolve(directory);
  const target = path.resolve(base, ...segments);
  if (target !== base && !target.startsWith(base + path.sep)) return null;
  return target === base ? null : target;
}

function decodeAssetFile(file: SaveAssetFile): Buffer | null {
  if (typeof file.dataUrl === 'string') {
    const match = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(file.dataUrl);
    if (!match) return null;
    return /;base64/i.test(match[2]) ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  }
  if (typeof file.text === 'string') return Buffer.from(file.text, 'utf8');
  return null;
}

/** Write a set of files under `directory` (optionally inside a new subfolder). Validates every name before writing anything. */
export function writeAssetFiles(directory: string, files: SaveAssetFile[], suggestedFolderName?: string): SaveAssetFilesResult {
  let targetDir = directory;
  if (suggestedFolderName) {
    const sub = resolveAssetPath(directory, suggestedFolderName.trim());
    if (!sub || suggestedFolderName.includes('/')) return { success: false, error: `Invalid folder name: ${suggestedFolderName}` };
    targetDir = sub;
  }

  const planned: Array<{ target: string; data: Buffer }> = [];
  for (const file of files) {
    const target = resolveAssetPath(targetDir, file?.name);
    if (!target) return { success: false, error: `Unsafe or invalid file name: ${String(file?.name)}` };
    const data = decodeAssetFile(file);
    if (!data) return { success: false, error: `File "${file.name}" has no usable dataUrl or text content` };
    planned.push({ target, data });
  }

  const written: string[] = [];
  try {
    for (const { target, data } of planned) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
      written.push(target);
    }
  } catch (err) {
    return { success: false, directory: targetDir, written, error: err instanceof Error ? err.message : String(err) };
  }
  return { success: true, directory: targetDir, written };
}

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

let mainWindow: BrowserWindow | null = null;

// Job folder (Documents\ForgeUI\jobs). The queue watches the inbox; each job runs in the app
// window through the Generate panel's own path, via the bridge.
const jobBridge = new JobBridge(() =>
  mainWindow && !mainWindow.isDestroyed() ? { send: (channel, payload) => mainWindow?.webContents.send(channel, payload) } : null
);
let jobQueue: JobQueue | null = null;

// ComfyUI health, polled from here so the status light, the Generate panel and the job folder
// all see the same answer. 5s while something is generating, 15s otherwise.
let studioCallsInFlight = 0;
let comfyHealth: ComfyHealthMonitor | null = null;

/**
 * Status the window shows (the ComfyUI light, the job chip): send it and ask for a full
 * repaint. A GPU driver reset (Windows logs nvlddmkm event 153; quitting Comfy Desktop
 * mid-generation can cause one) can leave the window showing an old frame while the page
 * keeps running, so a change on screen must not depend on something else redrawing.
 */
function sendAndRepaint(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send(channel, payload);
    mainWindow.webContents.invalidate?.();
  } catch {
    // The page is gone (reloading or closing); it reads the current state when it loads.
  }
}

export function getComfyHealth(): ComfyHealthMonitor {
  if (!comfyHealth) {
    comfyHealth = new ComfyHealthMonitor({
      probe: () => comfyuiService.probeHealth(),
      isBusy: () => studioCallsInFlight > 0 || comfyuiService.hasActiveStudioWork() || Boolean(jobQueue?.getStatus().running),
      onChange: (health) => sendAndRepaint('comfyui:health', health),
      onReconnect: () => comfyuiService.onServerBack(),
    });
  }
  return comfyHealth;
}

export function getJobQueue(): JobQueue {
  if (!jobQueue) {
    const paths = jobPaths(app.getPath('documents'));
    const images = path.join(app.getPath('userData'), 'images');
    const videos = path.join(app.getPath('userData'), 'videos');
    jobQueue = new JobQueue({
      paths,
      initImageRoots: [paths.root, images],
      galleryRoots: [images],
      run: (payload) => jobBridge.run(payload),
      // Video jobs run here in the main process, through the Video tab's own path.
      runVideo: (job, initImageDataUrl) => runVideoJob(videoGenerationService, job, initImageDataUrl),
      videoRoots: [videos],
      isComfyConnected: async () => (await getComfyHealth().checkNow()).connected,
      // An image that finished just before ComfyUI restarted never reached the gallery; the job
      // folder reads it back from ComfyUI (JobQueue passes only loopback /view URLs).
      fetchImage: async (url) => {
        const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      },
      onStatus: (status) => {
        sendAndRepaint('jobs:status', status);
        comfyHealth?.poke();
      },
    });
  }
  return jobQueue;
}

// IPC Handlers
// Exported so the handlers can be registered against a mocked ipcMain in tests.
export function setupIpcHandlers() {
  // Ollama handlers
  ipcMain.handle('ollama:check-connection', async () => {
    return ollamaService.checkConnection();
  });

  ipcMain.handle('ollama:generate', async (_event, prompt: string, options?: object) => {
    return ollamaService.generate(prompt, options);
  });

  ipcMain.handle('ollama:generate-ui', async (_event, prompt: string, options?: object) => {
    return ollamaService.generateUIFromPrompt(prompt, options);
  });

  ipcMain.handle('ollama:list-models', async () => {
    return ollamaService.listModels();
  });

  // ComfyUI handlers
  ipcMain.handle('comfyui:check-connection', async () => {
    return comfyuiService.checkConnection();
  });

  ipcMain.handle('comfyui:get-health', () => getComfyHealth().get());
  ipcMain.handle('comfyui:check-health', () => getComfyHealth().checkNow());

  ipcMain.handle('comfyui:list-models', async () => {
    return comfyuiService.getModels();
  });

  ipcMain.handle('comfyui:generate-image', async (_event, prompt: string, negativePrompt?: string, options?: GenerateImageOptions) => {
    return comfyuiService.generateImage(prompt, negativePrompt || '', options || {});
  });

  ipcMain.handle('comfyui:get-checkpoints', async () => {
    return comfyuiService.getCheckpoints();
  });

  ipcMain.handle('comfyui:get-loras', async () => {
    return comfyuiService.getLoRAs();
  });

  ipcMain.handle('comfyui:get-samplers', async () => {
    return comfyuiService.getSamplers();
  });

  ipcMain.handle('comfyui:get-schedulers', async () => {
    return comfyuiService.getSchedulers();
  });

  ipcMain.handle('comfyui:generate-advanced', async (_event, prompt: string, negativePrompt?: string, options?: AdvancedGenerateOptions) => {
    return comfyuiService.generateAdvanced(prompt, negativePrompt || '', options || {});
  });

  // FLUX support handlers
  ipcMain.handle('comfyui:generate-flux', async (_event, prompt: string, negativePrompt?: string, options?: FluxGenerateOptions) => {
    return comfyuiService.generateFlux(prompt, negativePrompt || '', options || {});
  });

  ipcMain.handle('comfyui:generate-with-quality-mode', async (_event, prompt: string, negativePrompt?: string, qualityMode?: QualityMode, options?: GenerateImageOptions) => {
    return comfyuiService.generateWithQualityMode(prompt, negativePrompt || '', qualityMode || 'balanced', options || {});
  });

  ipcMain.handle('comfyui:has-flux-support', async () => {
    return comfyuiService.hasFluxSupport();
  });

  ipcMain.handle('comfyui:get-flux-models', async () => {
    return comfyuiService.getFluxModels();
  });

  ipcMain.handle('comfyui:get-upscale-models', async () => {
    console.log('[IPC] comfyui:get-upscale-models called');
    const models = await comfyuiService.getUpscaleModels();
    console.log('[IPC] comfyui:get-upscale-models result:', models);
    return models;
  });

  ipcMain.handle('comfyui:upscale-image', async (_event, imageFilename: string, options?: { model?: string; scale?: number }) => {
    console.log('[IPC] comfyui:upscale-image called:', { imageFilename, options });
    const result = await comfyuiService.upscaleImage(imageFilename, options || {});
    console.log('[IPC] comfyui:upscale-image result:', result);
    return result;
  });

  // Progress tracking handler
  ipcMain.handle('comfyui:generate-with-progress', async (
    _event,
    prompt: string,
    negativePrompt?: string,
    options?: GenerateImageOptions
  ) => {
    // Progress updates are automatically sent via comfyui:progress event
    return comfyuiService.generateWithProgress(prompt, negativePrompt || '', options || {});
  });

  ipcMain.handle('comfyui:is-websocket-connected', async () => {
    return comfyuiService.isWebSocketConnected();
  });

  // ControlNet handlers
  ipcMain.handle('comfyui:get-controlnet-models', async () => {
    return comfyuiService.getControlNetModels();
  });

  ipcMain.handle('comfyui:has-controlnet-support', async () => {
    return comfyuiService.hasControlNetSupport();
  });

  ipcMain.handle('comfyui:generate-with-controlnet', async (
    _event,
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
  ) => {
    return comfyuiService.generateWithControlNet(prompt, negativePrompt, referenceImageFilename, options);
  });

  // IP-Adapter handlers
  ipcMain.handle('comfyui:get-ipadapter-models', async () => {
    return comfyuiService.getIPAdapterModels();
  });

  ipcMain.handle('comfyui:get-clip-vision-models', async () => {
    return comfyuiService.getClipVisionModels();
  });

  ipcMain.handle('comfyui:has-ipadapter-support', async () => {
    return comfyuiService.hasIPAdapterSupport();
  });

  ipcMain.handle('comfyui:generate-with-ipadapter', async (
    _event,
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
  ) => {
    return comfyuiService.generateWithIPAdapter(prompt, negativePrompt, styleReferenceFilename, options);
  });

  // Prompt Enhancer handlers
  ipcMain.handle('prompt:analyze', async (_event, prompt: string) => {
    return promptEnhancer.analyze(prompt);
  });

  ipcMain.handle('prompt:enhance', async (
    _event,
    prompt: string,
    options?: { stylePreset?: string; autoEnhance?: boolean; customNegative?: string }
  ) => {
    return promptEnhancer.enhance(prompt, options);
  });

  ipcMain.handle('prompt:get-presets', async (_event, category?: PromptCategory) => {
    return promptEnhancer.getPresets(category);
  });

  ipcMain.handle('prompt:get-preset', async (_event, id: string) => {
    return promptEnhancer.getPreset(id);
  });

  ipcMain.handle('prompt:suggest', async (_event, partialPrompt: string) => {
    return promptEnhancer.suggest(partialPrompt);
  });

  ipcMain.handle('prompt:generate-variations', async (_event, basePrompt: string, count?: number) => {
    return promptEnhancer.generateVariations(basePrompt, count);
  });

  // Batch generation handlers
  ipcMain.handle('comfyui:generate-batch', async (
    _event,
    prompt: string,
    negativePrompt?: string,
    count?: number,
    options?: GenerateImageOptions
  ) => {
    return comfyuiService.generateBatch(
      prompt,
      negativePrompt || '',
      count || 4,
      options || {},
      (completed, total, imageUrl) => {
        // Send progress to renderer
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('comfyui:batch-progress', { completed, total, imageUrl });
        }
      }
    );
  });

  ipcMain.handle('comfyui:generate-batch-parallel', async (
    _event,
    prompt: string,
    negativePrompt?: string,
    count?: number,
    options?: GenerateImageOptions
  ) => {
    return comfyuiService.generateBatchParallel(prompt, negativePrompt || '', count || 4, options || {});
  });

  ipcMain.handle('comfyui:generate-variation', async (
    _event,
    sourceImageFilename: string,
    prompt: string,
    negativePrompt?: string,
    options?: GenerateImageOptions & { denoise?: number }
  ) => {
    return comfyuiService.generateVariation(sourceImageFilename, prompt, negativePrompt || '', options || {});
  });

  ipcMain.handle('comfyui:generate-variation-batch', async (
    _event,
    sourceImageFilename: string,
    prompt: string,
    negativePrompt?: string,
    count?: number,
    options?: GenerateImageOptions & { denoise?: number }
  ) => {
    return comfyuiService.generateVariationBatch(sourceImageFilename, prompt, negativePrompt || '', count || 4, options || {});
  });

  // === V2 Enhanced Generation Handlers ===
  // State-of-the-art diffusion techniques

  ipcMain.handle('comfyui:generate-v2', async (
    _event,
    prompt: string,
    negativePrompt?: string,
    qualityMode?: 'instant' | 'fast' | 'balanced' | 'quality' | 'maximum',
    options?: GenerateImageOptions & { exactPrompt?: boolean }
  ) => {
    return comfyuiService.generateWithQualityModeV2(
      prompt,
      negativePrompt || '',
      qualityMode || 'balanced',
      options || {}
    );
  });

  ipcMain.handle('comfyui:generate-with-pag', async (
    _event,
    prompt: string,
    negativePrompt?: string,
    options?: object,
    isFlux?: boolean
  ) => {
    return comfyuiService.generateWithPAG(
      prompt,
      negativePrompt || '',
      options || {},
      isFlux ?? true
    );
  });

  ipcMain.handle('comfyui:generate-with-multipass', async (
    _event,
    prompt: string,
    negativePrompt?: string,
    qualityLevel?: 'balanced' | 'quality' | 'maximum',
    options?: GenerateImageOptions
  ) => {
    return comfyuiService.generateWithMultiPass(
      prompt,
      negativePrompt || '',
      qualityLevel || 'quality',
      options || {}
    );
  });

  ipcMain.handle('comfyui:upscale-with-refinement', async (
    _event,
    imageFilename: string,
    prompt?: string,
    negativePrompt?: string,
    options?: { scale?: 2 | 4; model?: string; refine?: boolean; refineDenoise?: number }
  ) => {
    console.log('[IPC] comfyui:upscale-with-refinement called:', { imageFilename, prompt, options });
    const result = await comfyuiService.upscaleWithRefinement(
      imageFilename,
      prompt || 'high quality, sharp details',
      negativePrompt || 'blurry, low quality',
      options || {}
    );
    console.log('[IPC] comfyui:upscale-with-refinement result:', result);
    return result;
  });

  ipcMain.handle('comfyui:has-pag-support', async () => {
    return comfyuiService.hasPAGSupport();
  });

  ipcMain.handle('comfyui:has-gligen-support', async () => {
    return comfyuiService.hasGLIGENSupport();
  });

  ipcMain.handle('comfyui:has-ultimate-upscale-support', async () => {
    return comfyuiService.hasUltimateSDUpscaleSupport();
  });

  ipcMain.handle('comfyui:get-v2-feature-support', async () => {
    return comfyuiService.getV2FeatureSupport();
  });

  ipcMain.handle('comfyui:get-debug-info', async () => {
    return comfyuiService.getDebugInfo();
  });

  // Studio engine: one request/response contract for every image generation (src/shared/studio.ts)
  ipcMain.handle('comfyui:generate-studio', async (_event, request: StudioGenerateRequest) => {
    studioCallsInFlight++;
    comfyHealth?.poke();
    try {
      return await comfyuiService.generateStudio(request);
    } finally {
      studioCallsInFlight--;
    }
  });

  ipcMain.handle('comfyui:cancel-studio', async () => {
    return comfyuiService.cancelStudio();
  });

  ipcMain.handle('comfyui:get-studio-capabilities', async () => {
    return comfyuiService.getStudioCapabilities();
  });

  // Save a set of generated files (images as data URLs, text such as JSON/atlas metadata) into a folder the user picks
  ipcMain.handle('assets:save-files', async (_event, payload?: { files?: SaveAssetFile[]; suggestedFolderName?: string }): Promise<SaveAssetFilesResult> => {
    try {
      const files = payload?.files;
      if (!Array.isArray(files) || files.length === 0) return { success: false, error: 'No files to save' };
      const options = { title: 'Choose a folder to save into', properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'> };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (!result || result.canceled || !result.filePaths?.length) return { success: false, canceled: true };
      return writeAssetFiles(result.filePaths[0], files, payload?.suggestedFolderName);
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('comfyui:get-last-flux-error', async () => {
    return comfyuiService.getLastFluxError();
  });

  ipcMain.handle('comfyui:fetch-image-as-data-url', async (_event, imageUrl: string) => {
    return comfyuiService.fetchImageAsDataUrl(imageUrl);
  });

  ipcMain.handle('comfyui:clear-queue', async () => {
    return comfyuiService.clearQueue();
  });

  ipcMain.handle('comfyui:get-quality-modes-v2', async () => {
    return comfyuiService.getQualityModesV2();
  });

  // Inpainting / Image editing handlers
  ipcMain.handle('comfyui:upload-image', async (_event, imageData: string, filename?: string) => {
    console.log('[IPC] comfyui:upload-image called, data length:', imageData?.length, 'filename:', filename);
    const result = await comfyuiService.uploadImage(imageData, filename || 'image.png');
    console.log('[IPC] comfyui:upload-image result:', result);
    return result;
  });

  ipcMain.handle('comfyui:inpaint', async (
    _event,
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
  ) => {
    return comfyuiService.inpaint(
      sourceImageData,
      maskData,
      prompt,
      negativePrompt || '',
      options || {}
    );
  });

  ipcMain.handle('comfyui:edit-image', async (
    _event,
    sourceImageData: string,
    prompt: string,
    negativePrompt?: string,
    options?: {
      denoise?: number;
      steps?: number;
      cfg?: number;
      checkpoint?: string;
    }
  ) => {
    return comfyuiService.editImage(
      sourceImageData,
      prompt,
      negativePrompt || '',
      options || {}
    );
  });

  // Project handlers
  ipcMain.handle('project:create', async (_event, name: string) => {
    const id = uuidv4();
    return databaseService.createProject(id, name);
  });

  ipcMain.handle('project:open', async (_event, id: string) => {
    return databaseService.getProject(id);
  });

  ipcMain.handle('project:save', async (_event, id: string, data: string, thumbnail?: string) => {
    return databaseService.updateProject(id, { data, thumbnail });
  });

  ipcMain.handle('project:list', async () => {
    return databaseService.listProjects();
  });

  ipcMain.handle('project:delete', async (_event, id: string) => {
    return databaseService.deleteProject(id);
  });

  ipcMain.handle('project:rename', async (_event, id: string, name: string) => {
    return databaseService.updateProject(id, { name });
  });

  // Enhanced project handlers (Full Project support)
  ipcMain.handle('project:create-full', async (_event, name: string, templateId?: string, workspaceId?: string) => {
    const template = templateId ? databaseService.getTemplate(templateId) : undefined;
    return databaseService.createFullProject(name, workspaceId, template || undefined);
  });

  ipcMain.handle('project:get-full', async (_event, id: string) => {
    return databaseService.getFullProject(id);
  });

  ipcMain.handle('project:save-full', async (_event, project: any) => {
    databaseService.saveFullProject(project);
    return { success: true };
  });

  ipcMain.handle('project:duplicate', async (_event, id: string, newName?: string) => {
    return databaseService.duplicateProject(id, newName);
  });

  ipcMain.handle('project:get-recent', async (_event, limit?: number) => {
    return databaseService.getRecentProjects(limit);
  });

  ipcMain.handle('project:save-ai-output', async (_event, projectId: string, output: any) => {
    return databaseService.appendAIOutput(projectId, output);
  });

  // Workspace handlers
  ipcMain.handle('workspace:create', async (_event, name: string, color?: string, parentId?: string) => {
    return databaseService.createWorkspace({
      name,
      color: color || '#3B82F6',
      parentId: parentId || null,
      sortOrder: 0
    });
  });

  ipcMain.handle('workspace:list', async () => {
    return databaseService.listWorkspaces();
  });

  ipcMain.handle('workspace:update', async (_event, id: string, updates: any) => {
    return databaseService.updateWorkspace(id, updates);
  });

  ipcMain.handle('workspace:delete', async (_event, id: string) => {
    return databaseService.deleteWorkspace(id);
  });

  // Template handlers
  ipcMain.handle('template:list', async () => {
    return databaseService.getTemplates();
  });

  ipcMain.handle('template:create-from-project', async (_event, projectId: string, name: string, description: string) => {
    return databaseService.createTemplateFromProject(projectId, name, description);
  });

  ipcMain.handle('template:delete', async (_event, id: string) => {
    return databaseService.deleteTemplate(id);
  });

  // Export handlers
  ipcMain.handle('export:react', async (_event, data: CanvasObjectData[]) => {
    return ExportService.exportReact(data);
  });

  ipcMain.handle('export:html', async (_event, data: CanvasObjectData[]) => {
    return ExportService.exportHTML(data);
  });

  ipcMain.handle('export:svg', async (_event, data: CanvasObjectData[]) => {
    return ExportService.exportSVG(data);
  });

  // Cloud AI handlers
  ipcMain.handle('cloud:set-api-key', async (_event, provider: keyof APIKeys, key: string) => {
    apiKeyManager.setKey(provider, key);
    return { success: true };
  });

  ipcMain.handle('cloud:get-providers', async () => {
    return apiKeyManager.getAllProviders();
  });

  ipcMain.handle('cloud:check-connections', async () => {
    return cloudAIService.checkAllConnections();
  });

  ipcMain.handle('cloud:get-available-providers', async () => {
    return cloudAIService.getAvailableProviders();
  });

  ipcMain.handle('cloud:generate-image', async (_event, prompt: string, provider: string, options?: object) => {
    return cloudAIService.generateImage(prompt, provider as 'openai' | 'replicate' | 'local', options);
  });

  ipcMain.handle('cloud:image-to-code', async (_event, imageBase64: string, provider: string, options?: object) => {
    return cloudAIService.imageToCode(imageBase64, provider as 'openai' | 'local', options);
  });

  ipcMain.handle('cloud:analyze-design', async (_event, imageBase64: string) => {
    return cloudAIService.analyzeDesign(imageBase64);
  });

  ipcMain.handle('cloud:run-pipeline', async (_event, prompt: string, config: PipelineConfig) => {
    return cloudAIService.runPipeline(prompt, config, (step) => {
      // Send progress updates to renderer
      mainWindow?.webContents.send('pipeline:progress', step);
    });
  });

  ipcMain.handle('cloud:estimate-cost', async (_event, config: PipelineConfig) => {
    return cloudAIService.estimatePipelineCost(config);
  });

  // Cloud inpainting handlers
  ipcMain.handle('cloud:inpaint', async (
    _event,
    provider: 'replicate',
    imageBase64: string,
    maskBase64: string,
    prompt: string,
    options?: {
      negativePrompt?: string;
      numInferenceSteps?: number;
      guidanceScale?: number;
    }
  ) => {
    if (provider === 'replicate') {
      return replicateProvider.inpaint(imageBase64, maskBase64, prompt, options);
    }
    throw new Error(`Inpainting not supported for provider: ${provider}`);
  });

  ipcMain.handle('cloud:edit-image', async (
    _event,
    provider: 'replicate',
    imageBase64: string,
    prompt: string,
    options?: {
      negativePrompt?: string;
      strength?: number;
      numInferenceSteps?: number;
      guidanceScale?: number;
    }
  ) => {
    if (provider === 'replicate') {
      return replicateProvider.editImage(imageBase64, prompt, options);
    }
    throw new Error(`Image editing not supported for provider: ${provider}`);
  });

  // Gallery handlers
  ipcMain.handle('gallery:add-image', async (_event, image: GeneratedImage) => {
    return databaseService.addGeneration(image);
  });

  ipcMain.handle('gallery:list-images', async (_event, options?: ListGenerationsOptions) => {
    return databaseService.listGenerations(options);
  });

  ipcMain.handle('gallery:get-image', async (_event, id: string) => {
    return databaseService.getGeneration(id);
  });

  ipcMain.handle('gallery:update-image', async (_event, id: string, updates: Partial<GeneratedImage>) => {
    return databaseService.updateGeneration(id, updates);
  });

  ipcMain.handle('gallery:delete-image', async (_event, id: string) => {
    return databaseService.deleteGeneration(id);
  });

  ipcMain.handle('gallery:bulk-delete', async (_event, ids: string[]) => {
    return databaseService.bulkDeleteGenerations(ids);
  });

  // Collection handlers
  ipcMain.handle('gallery:create-collection', async (_event, collection: ImageCollection) => {
    return databaseService.createCollection(collection);
  });

  ipcMain.handle('gallery:list-collections', async () => {
    return databaseService.listCollections();
  });

  ipcMain.handle('gallery:get-collection', async (_event, id: string) => {
    return databaseService.getCollection(id);
  });

  ipcMain.handle('gallery:update-collection', async (_event, id: string, updates: Partial<ImageCollection>) => {
    return databaseService.updateCollection(id, updates);
  });

  ipcMain.handle('gallery:delete-collection', async (_event, id: string) => {
    return databaseService.deleteCollection(id);
  });

  // Gallery utility handlers
  ipcMain.handle('gallery:get-all-tags', async () => {
    return databaseService.getAllTags();
  });

  ipcMain.handle('gallery:get-stats', async () => {
    return databaseService.getGenerationStats();
  });

  // Image caching handler - downloads cloud images locally
  ipcMain.handle('gallery:cache-image', async (_event, imageUrl: string, id: string) => {
    try {
      const userDataPath = app.getPath('userData');
      const imagesDir = path.join(userDataPath, 'images');
      const thumbsDir = path.join(imagesDir, 'thumbs');

      // Ensure directories exist
      if (!fs.existsSync(imagesDir)) {
        fs.mkdirSync(imagesDir, { recursive: true });
      }
      if (!fs.existsSync(thumbsDir)) {
        fs.mkdirSync(thumbsDir, { recursive: true });
      }

      // Download the image
      const response = await fetch(imageUrl);
      if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.status}`);
      }

      const buffer = Buffer.from(await response.arrayBuffer());
      const localPath = path.join(imagesDir, `${id}.png`);
      fs.writeFileSync(localPath, buffer);

      // For now, use the same image as thumbnail (can add resizing later)
      const thumbnailPath = path.join(thumbsDir, `${id}.png`);
      fs.writeFileSync(thumbnailPath, buffer);

      return { localPath, thumbnailPath };
    } catch (error) {
      console.error('Failed to cache image:', error);
      return { error: error instanceof Error ? error.message : 'Cache failed' };
    }
  });

  // Get image as base64 data URL for display. Only files in the allowed folders (cached
  // gallery images and thumbnails, videos, the job folder) are read.
  ipcMain.handle('gallery:get-image-data', async (_event, imagePath: string) => {
    const allowed = resolveAllowedPath(imagePath, allowedFileRoots());
    if ('error' in allowed) {
      console.warn(`[gallery:get-image-data] refused (${allowed.error}): ${String(imagePath)}`);
      return { error: 'Access denied' };
    }
    try {
      if (!fs.existsSync(allowed.path)) return { error: 'File not found' };
      const buffer = fs.readFileSync(allowed.path);
      const mimeType = allowed.path.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      return { dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}` };
    } catch (error) {
      console.error(`[gallery:get-image-data] could not read ${allowed.path}:`, error);
      return { error: error instanceof Error ? error.message : 'Failed to read image' };
    }
  });

  // Job folder. The window turns watching on once it can run jobs (and off with the setting).
  ipcMain.handle('jobs:set-watching', async (_event, on: unknown) => {
    return getJobQueue().setWatching(on === true);
  });

  ipcMain.handle('jobs:get-status', async () => {
    return getJobQueue().getStatus();
  });

  ipcMain.handle('jobs:open-folder', async () => {
    const paths = jobPaths(app.getPath('documents'));
    try {
      ensureJobFolders(paths);
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Could not create the job folder' };
    }
    const error = await shell.openPath(paths.root);
    return error ? { error } : { ok: true };
  });

  ipcMain.on('jobs:result', (event, requestId: unknown, outcome: unknown) => {
    // Only the app window may answer for a job.
    if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) return;
    jobBridge.settle(requestId, outcome);
  });

  // Repair gallery images - re-cache images that don't have local paths
  ipcMain.handle('gallery:repair-images', async () => {
    const userDataPath = app.getPath('userData');
    const imagesDir = path.join(userDataPath, 'images');
    const thumbsDir = path.join(imagesDir, 'thumbs');

    // Ensure directories exist
    if (!fs.existsSync(imagesDir)) {
      fs.mkdirSync(imagesDir, { recursive: true });
    }
    if (!fs.existsSync(thumbsDir)) {
      fs.mkdirSync(thumbsDir, { recursive: true });
    }

    // Get all images from database (need full records, not summaries)
    const { items } = databaseService.listGenerations({ limit: 10000 });
    const results = { repaired: 0, failed: 0, skipped: 0, total: items.length, errors: [] as string[] };

    console.log(`[Gallery Repair] Starting repair for ${items.length} images`);

    for (const image of items) {
      // Check if local file actually exists and is readable
      const hasValidLocalFile = image.localPath && fs.existsSync(image.localPath);

      if (hasValidLocalFile) {
        console.log(`[Gallery Repair] Skipping ${image.id} - local file exists at ${image.localPath}`);
        results.skipped++;
        continue;
      }

      console.log(`[Gallery Repair] Attempting to repair ${image.id} from ${image.imageUrl}`);

      // Try to download and cache the image
      try {
        const response = await fetch(image.imageUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const buffer = Buffer.from(await response.arrayBuffer());
        const localPath = path.join(imagesDir, `${image.id}.png`);
        const thumbnailPath = path.join(thumbsDir, `${image.id}.png`);

        fs.writeFileSync(localPath, buffer);
        fs.writeFileSync(thumbnailPath, buffer);

        // Update the database record
        databaseService.updateGeneration(image.id, { localPath, thumbnailPath });
        console.log(`[Gallery Repair] Successfully repaired ${image.id}`);
        results.repaired++;
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : 'Unknown error';
        console.log(`[Gallery Repair] Failed to repair ${image.id}: ${errMsg}`);
        results.failed++;
        results.errors.push(`${image.id}: ${errMsg}`);
      }
    }

    console.log(`[Gallery Repair] Complete: ${results.repaired} repaired, ${results.failed} failed, ${results.skipped} skipped`);
    return results;
  });

  // === VIDEO GENERATION HANDLERS ===

  ipcMain.handle('video:check-models', async () => {
    return videoGenerationService.checkVideoModels();
  });

  ipcMain.handle('video:generate-text-to-video', async (
    _event,
    prompt: string,
    negativePrompt: string,
    options: TextToVideoOptions
  ) => {
    return videoGenerationService.generateTextToVideo(prompt, negativePrompt, options);
  });

  ipcMain.handle('video:generate-image-to-video', async (
    _event,
    prompt: string,
    negativePrompt: string,
    initImageBase64: string,
    options: ImageToVideoOptions
  ) => {
    return videoGenerationService.generateImageToVideo(prompt, negativePrompt, initImageBase64, options);
  });

  ipcMain.handle('video:get-videos', async (_event, options?: ListVideosOptions) => {
    return databaseService.listVideos(options);
  });

  ipcMain.handle('video:get-video', async (_event, id: string) => {
    return databaseService.getVideo(id);
  });

  ipcMain.handle('video:delete-video', async (_event, id: string) => {
    const video = databaseService.getVideo(id);
    if (video?.filePath && fs.existsSync(video.filePath)) {
      try { fs.unlinkSync(video.filePath); } catch { /* ignore */ }
    }
    if (video?.thumbnailPath && fs.existsSync(video.thumbnailPath)) {
      try { fs.unlinkSync(video.thumbnailPath); } catch { /* ignore */ }
    }
    return databaseService.deleteVideo(id);
  });

  ipcMain.handle('video:update-video', async (_event, id: string, updates: Partial<GeneratedVideo>) => {
    return databaseService.updateVideo(id, updates);
  });

  // Returns a base64 data URL for video playback in the renderer
  ipcMain.handle('video:get-video-data', async (_event, filePath: string) => {
    if (!filePath || !fs.existsSync(filePath)) return null;
    try {
      const buffer = fs.readFileSync(filePath);
      const base64 = buffer.toString('base64');
      const ext = filePath.toLowerCase().endsWith('.webm') ? 'webm' : 'mp4';
      return `data:video/${ext};base64,${base64}`;
    } catch {
      return null;
    }
  });

  // File picker dialog
  ipcMain.handle('dialog:open-file', async (_event, options?: {
    title?: string;
    filters?: { name: string; extensions: string[] }[];
    multiple?: boolean;
  }) => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options?.title || 'Select File',
      filters: options?.filters || [
        { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] },
        { name: 'Videos', extensions: ['mp4', 'webm', 'avi', 'mov', 'mkv'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: options?.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return options?.multiple ? result.filePaths : result.filePaths[0];
  });

  // Read file from disk as data URL
  ipcMain.handle('file:read-as-base64', async (_event, filePath: string) => {
    if (!filePath || !fs.existsSync(filePath)) return null;
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 200 * 1024 * 1024) {
        throw new Error('File too large (max 200MB)');
      }
      const buffer = fs.readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase().slice(1);
      const mimeMap: Record<string, string> = {
        jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
        webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif',
        mp4: 'video/mp4', webm: 'video/webm', avi: 'video/x-msvideo',
        mov: 'video/quicktime', mkv: 'video/x-matroska',
      };
      const mime = mimeMap[ext] || 'application/octet-stream';
      return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch (err) {
      console.error('Failed to read file as base64:', err);
      return null;
    }
  });

  // Upload video file to ComfyUI
  ipcMain.handle('video:upload', async (_event, filePath: string, filename?: string) => {
    try {
      return await comfyuiService.uploadVideo(filePath, filename);
    } catch (err) {
      console.error('Failed to upload video:', err);
      return null;
    }
  });

  // Video upscaling
  ipcMain.handle('video:upscale', async (_event, videoPath: string, options?: object) => {
    try {
      return await videoGenerationService.upscaleVideo(videoPath, options as any);
    } catch (err) {
      console.error('Failed to upscale video:', err);
      return null;
    }
  });

  ipcMain.handle('video:upscale-by-id', async (_event, videoId: string, options?: object) => {
    try {
      return await videoGenerationService.upscaleVideoById(videoId, options as any);
    } catch (err) {
      console.error('Failed to upscale video by ID:', err);
      return null;
    }
  });

  // === DIRECTOR MODE HANDLERS ===

  ipcMain.handle('director:plan-shots', async (_event, concept: string, shotCount: number) => {
    try {
      return await directorService.planShots(concept, shotCount);
    } catch (err) {
      console.error('Director: failed to plan shots:', err);
      throw err;
    }
  });

  ipcMain.handle('director:generate', async (_event, concept: string, shots: DirectorShot[]) => {
    return directorService.generateFromShotList(concept, shots);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1024,
    minHeight: 768,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#171717',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#171717',
      symbolColor: '#a3a3a3',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  // Fallback: show window after timeout if ready-to-show doesn't fire
  setTimeout(() => {
    if (mainWindow && !mainWindow.isVisible()) {
      console.log('Force showing window after timeout');
      mainWindow.show();
    }
  }, 3000);

  // Log any load errors
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error('Failed to load:', errorCode, errorDescription);
  });

  // A reload or crash takes the window's half of any running job with it. The window turns
  // watching back on once it has loaded again.
  const windowLost = (reason: string) => {
    jobBridge.failAll(reason);
    jobQueue?.setWatching(false);
  };
  mainWindow.webContents.on('did-start-loading', () => windowLost('The ForgeUI window reloaded during the job.'));
  mainWindow.webContents.on('render-process-gone', () => windowLost('The ForgeUI window crashed during the job.'));
  mainWindow.on('closed', () => windowLost('The ForgeUI window was closed during the job.'));

  // Set main window for streaming
  ollamaService.setMainWindow(mainWindow);
  videoGenerationService.setMainWindow(mainWindow);
  directorService.setMainWindow(mainWindow);

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
}

// Skip the Electron app bootstrap when running under the test runner (Vitest),
// so setupIpcHandlers can be imported and exercised without booting Electron.
if (!process.env.VITEST) {
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
      mainWindow = null;
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  // Chromium restarts its GPU process after a crash or a driver reset, but the window can
  // keep showing its last frame. Log it, and repaint once the new GPU process is up.
  app.on('child-process-gone', (_event, details) => {
    if (details.type !== 'GPU') return;
    console.warn(`[window] The GPU process stopped (${details.reason}, exit code ${details.exitCode}); repainting the window.`);
    for (const delay of [500, 2000, 5000]) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.invalidate();
      }, delay);
    }
  });

  // Register custom protocol for serving local images
  // This must be done before app is ready
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'local-file',
      privileges: {
        secure: true,
        standard: true,
        supportFetchAPI: true,
        bypassCSP: true,
      },
    },
  ]);

  app.whenReady().then(() => {
    // Serves files to the renderer, only from the folders ForgeUI writes (cached images,
    // cached videos, the job folder). URLs come from shared/localFileUrl.
    const allowedLocalFileRoots = allowedFileRoots();
    protocol.handle('local-file', (request) => {
      const resolved = resolveLocalFileRequest(request.url, allowedLocalFileRoots);
      if ('error' in resolved) {
        console.warn(`[local-file] refused (${resolved.error}): ${request.url}`);
        return new Response(null, { status: 403 });
      }
      if (!fs.existsSync(resolved.path)) {
        console.warn(`[local-file] not found: ${resolved.path}`);
        return new Response(null, { status: 404 });
      }
      return net.fetch(pathToFileURL(resolved.path).toString());
    });

    // Initialize database
    databaseService.initialize();
    try {
      ensureJobFolders(jobPaths(app.getPath('documents')));
    } catch (error) {
      console.error('[jobs] could not create the job folder:', error);
    }
    videoGenerationService.initialize();

    setupIpcHandlers();
    createWindow();
    getComfyHealth().start();
  });

  app.on('before-quit', () => {
    comfyHealth?.stop();
    jobQueue?.dispose();
    databaseService.close();
  });
}
