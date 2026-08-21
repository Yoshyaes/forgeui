/**
 * Director Service — Higgsfield Cinema Studio "AI Director" equivalent.
 *
 * Breaks a single concept into a shot list (via AnthropicProvider), generates each shot
 * sequentially — shot 1 as T2V, every subsequent shot as I2V seeded from the previous
 * shot's last frame for continuity — then concatenates the results into one video.
 *
 * Runs on LTX (createLTXVideoWorkflow/createLTXImageToVideoWorkflow's own defaults —
 * 768x512/97 frames/24fps), not Wan: Wan generation is currently blocked by an unresolved
 * environment crash (see memory), while LTX is live-verified working. Camera moves from
 * the AI-planned shot list are Wan-only (ATI Tracks — see CameraControlWorkflow.ts) and
 * have no effect on LTX, so they're planned but not passed through to generation here.
 * Using a single fixed shape for every shot keeps the final ffmpeg concat a simple stream
 * copy (mismatched resolutions/frame rates would require a re-encode).
 */

import { BrowserWindow } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { v4 as uuidv4 } from 'uuid'
import { videoGenerationService } from './VideoGenerationService'
import { databaseService, GeneratedVideo } from '../database/DatabaseService'
import { anthropicProvider } from '../cloud/providers/AnthropicProvider'
import type { DirectorShot } from '../cloud/providers/AnthropicProvider'

export type { DirectorShot }

const SHOT_WIDTH = 768
const SHOT_HEIGHT = 512
const SHOT_NUM_FRAMES = 97
const SHOT_FPS = 24

export interface DirectorProgress {
  runId: string
  shotIndex: number
  totalShots: number
  status: 'generating' | 'stitching' | 'completed' | 'error'
  error?: string
}

/**
 * Build the ffmpeg concat-demuxer file list content. Exported standalone for testing —
 * the demuxer requires each path single-quoted with internal single-quotes escaped as
 * '\'' (close-quote, escaped-quote, reopen-quote).
 */
export function buildConcatFileList(filePaths: string[]): string {
  return filePaths
    .map(p => `file '${p.replace(/'/g, "'\\''")}'`)
    .join('\n')
}

class DirectorService {
  private mainWindow: BrowserWindow | null = null

  setMainWindow(window: BrowserWindow) {
    this.mainWindow = window
  }

  async planShots(concept: string, shotCount: number): Promise<DirectorShot[]> {
    const shots = await anthropicProvider.generateVideoShotList(concept, shotCount)
    // Camera moves are Wan-only (ATI Tracks); Director currently generates on LTX, which
    // doesn't support them, so strip them here rather than show a badge generation can't honor.
    return shots.map(shot => ({ ...shot, cameraMoves: [] }))
  }

  /**
   * Generate every shot in sequence and stitch them into one video.
   * Returns null (after notifying an 'error' progress event) if any shot fails —
   * shots that already succeeded remain in the gallery as individual videos.
   */
  async generateFromShotList(concept: string, shots: DirectorShot[]): Promise<GeneratedVideo | null> {
    const runId = uuidv4()
    const totalShots = shots.length
    const shotVideos: GeneratedVideo[] = []

    for (let i = 0; i < shots.length; i++) {
      this.notifyProgress({ runId, shotIndex: i, totalShots, status: 'generating' })
      const shot = shots[i]

      let result: GeneratedVideo | null
      if (i === 0) {
        result = await videoGenerationService.generateTextToVideo(shot.prompt, '', {
          model: 'ltx-t2v',
          width: SHOT_WIDTH,
          height: SHOT_HEIGHT,
          numFrames: SHOT_NUM_FRAMES,
          fps: SHOT_FPS,
        })
      } else {
        const previous = shotVideos[shotVideos.length - 1]
        const lastFrameBase64 = await this.extractLastFrameAsBase64(previous.filePath, `${runId}_shot${i}`)
        if (!lastFrameBase64) {
          this.notifyProgress({ runId, shotIndex: i, totalShots, status: 'error', error: `Could not extract the last frame of shot ${i}` })
          return null
        }
        result = await videoGenerationService.generateImageToVideo(shot.prompt, '', lastFrameBase64, {
          model: 'ltx-i2v',
          width: SHOT_WIDTH,
          height: SHOT_HEIGHT,
          numFrames: SHOT_NUM_FRAMES,
          fps: SHOT_FPS,
        })
      }

      if (!result) {
        this.notifyProgress({ runId, shotIndex: i, totalShots, status: 'error', error: `Shot ${i + 1} of ${totalShots} failed to generate` })
        return null
      }
      shotVideos.push(result)
    }

    this.notifyProgress({ runId, shotIndex: totalShots, totalShots, status: 'stitching' })

    const combined = await this.stitchShots(runId, concept, shots, shotVideos)
    if (!combined) {
      this.notifyProgress({ runId, shotIndex: totalShots, totalShots, status: 'error', error: 'Failed to combine shots into one video' })
      return null
    }

    this.notifyProgress({ runId, shotIndex: totalShots, totalShots, status: 'completed' })
    return combined
  }

  private async stitchShots(
    runId: string,
    concept: string,
    shots: DirectorShot[],
    shotVideos: GeneratedVideo[]
  ): Promise<GeneratedVideo | null> {
    const cacheDir = videoGenerationService.getVideoCacheDir()
    const id = uuidv4()
    const listPath = path.join(cacheDir, `${runId}_concat.txt`)
    const outputPath = path.join(cacheDir, `${id}.mp4`)
    const thumbnailPath = path.join(cacheDir, `${id}_thumb.png`)

    fs.writeFileSync(listPath, buildConcatFileList(shotVideos.map(v => v.filePath)))

    const stitched = await new Promise<boolean>(resolve => {
      try {
        const proc = spawn('ffmpeg', ['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outputPath, '-y'], { stdio: 'pipe' })
        proc.on('close', code => resolve(code === 0 && fs.existsSync(outputPath)))
        proc.on('error', () => resolve(false))
        setTimeout(() => { try { proc.kill() } catch {} ; resolve(false) }, 60000)
      } catch {
        resolve(false)
      }
    })

    try { fs.unlinkSync(listPath) } catch { /* ignore */ }
    if (!stitched) return null

    await this.extractFirstFrame(outputPath, thumbnailPath)

    const video: GeneratedVideo = {
      id,
      prompt: concept,
      negativePrompt: '',
      model: 'ltx-t2v',
      duration: shotVideos.reduce((sum, v) => sum + v.duration, 0),
      width: SHOT_WIDTH,
      height: SHOT_HEIGHT,
      fps: SHOT_FPS,
      filePath: outputPath,
      thumbnailPath: fs.existsSync(thumbnailPath) ? thumbnailPath : undefined,
      videoUrl: `file://${outputPath}`,
      timestamp: new Date().toISOString(),
      favorite: false,
      tags: ['director'],
      projectId: null,
      metadata: { shotPrompts: shots.map(s => s.prompt) },
    }

    databaseService.addVideo(video)
    return video
  }

  private extractFirstFrame(videoPath: string, outputPath: string): Promise<boolean> {
    return new Promise(resolve => {
      try {
        const proc = spawn('ffmpeg', ['-i', videoPath, '-frames:v', '1', '-q:v', '2', outputPath, '-y'], { stdio: 'pipe' })
        proc.on('close', code => resolve(code === 0 && fs.existsSync(outputPath)))
        proc.on('error', () => resolve(false))
        setTimeout(() => { try { proc.kill() } catch {} ; resolve(false) }, 15000)
      } catch {
        resolve(false)
      }
    })
  }

  /** Extract the last decodable frame of a video and return it as a base64 data URL. */
  private async extractLastFrameAsBase64(videoPath: string, tempName: string): Promise<string | null> {
    const cacheDir = videoGenerationService.getVideoCacheDir()
    const framePath = path.join(cacheDir, `${tempName}_lastframe.png`)

    const extracted = await new Promise<boolean>(resolve => {
      try {
        // Seeks ~1s before EOF then repeatedly overwrites framePath as it decodes
        // forward, so the file left on disk when decoding finishes is the last frame.
        const proc = spawn('ffmpeg', ['-sseof', '-1', '-i', videoPath, '-update', '1', '-q:v', '2', framePath, '-y'], { stdio: 'pipe' })
        proc.on('close', code => resolve(code === 0 && fs.existsSync(framePath)))
        proc.on('error', () => resolve(false))
        setTimeout(() => { try { proc.kill() } catch {} ; resolve(false) }, 15000)
      } catch {
        resolve(false)
      }
    })

    if (!extracted) return null

    try {
      const buffer = fs.readFileSync(framePath)
      fs.unlinkSync(framePath)
      return `data:image/png;base64,${buffer.toString('base64')}`
    } catch {
      return null
    }
  }

  private notifyProgress(progress: DirectorProgress): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('director:progress', progress)
    }
  }
}

export const directorService = new DirectorService()
