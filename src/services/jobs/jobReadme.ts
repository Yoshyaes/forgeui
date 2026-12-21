/**
 * Job folder: the README.md ForgeUI writes into Documents\ForgeUI\jobs\.
 *
 * The id lists come from the same catalogs the validator checks against, so the README can
 * never offer a value the queue would reject.
 */
import { GAME_ASSET_TYPES } from '../../renderer/lib/gameassets/assetTypes'
import { GAME_ART_STYLES } from '../../renderer/lib/gameassets/styles'
import { JOB_DEFAULT_DENOISE, JOB_MAX_PROMPT_CHARS, UNBRANDED_PROMPT_SUFFIX } from '../../shared/jobs'
import { JOB_ASPECT_RATIOS, JOB_MODELS, JOB_QUALITIES, VIDEO_JOB_LIMITS, VIDEO_JOB_MODELS } from './jobSchema'
import { VIDEO_JOB_DEFAULT_NEGATIVE } from './videoJob'
import { STUDIO_REFERENCE_DEFAULTS } from '../comfyui/StudioEngine'
import type { JobPaths } from './JobQueue'

/** First line of a README that ForgeUI may refresh. Remove it to keep your own edits. */
export const JOB_README_MARKER = '<!-- Written by ForgeUI. Delete this line to stop ForgeUI from updating this file. -->'

const code = (values: readonly string[]) => values.map(v => `\`${v}\``).join(', ')

export function buildJobReadme(paths: JobPaths): string {
  const plain = {
    id: 'castle-dawn-01',
    prompt: 'a stone castle on a cliff at dawn, mist in the valley',
    aspectRatio: '16:9',
    count: 2,
    quality: 'draft',
  }
  const sprite = {
    id: 'knight-sprite-01',
    prompt: 'a knight with a blue cape and a round shield',
    aspectRatio: '1:1',
    count: 1,
    quality: 'standard',
    model: 'auto',
    seed: 1234,
    gameAsset: { assetType: 'character-sprite', style: 'pixel-16bit', removeBackground: true },
    outName: 'knight',
  }
  const img2img = {
    id: 'castle-night-01',
    prompt: 'the same castle at night, lit windows',
    aspectRatio: '16:9',
    count: 1,
    quality: 'standard',
    initImagePath: 'inputs/castle.png',
    denoise: 0.5,
  }
  const sameFace = {
    id: 'detective-smiling-01',
    prompt: 'head-and-shoulders portrait of the detective, laughing with a big warm smile, rain on the window behind her',
    aspectRatio: '4:5',
    count: 2,
    quality: 'standard',
    model: 'sdxl',
    referenceImagePath: 'inputs/detective-face.png',
  }
  const ref = STUDIO_REFERENCE_DEFAULTS

  const video = {
    kind: 'video',
    id: 'castle-dawn-clip',
    model: 'wan-i2v',
    prompt: 'slow push-in on the castle, mist drifting through the valley, banners moving in the wind',
    initImagePath: 'done/castle-dawn-01/castle-dawn-01_1.png',
    frames: 49,
    seed: 7,
  }
  const uniform = {
    id: 'qb-portrait-01',
    prompt: 'photoreal portrait of an American football quarterback in a navy home jersey, stadium lights',
    aspectRatio: '2:3',
    count: 1,
    quality: 'standard',
    model: 'flux',
    unbranded: true,
  }
  const wan = VIDEO_JOB_LIMITS.wan
  const ltx = VIDEO_JOB_LIMITS.ltx

  return `${JOB_README_MARKER}
# ForgeUI job folder

Drop a job file into \`inbox\\\` and ForgeUI generates it while the app is open and
**Settings > General > Watch job folder** is on (the default). Jobs run one at a time,
through the same path as the Generate panel, so results also appear in the panel and the Gallery.

| Folder | What goes there |
|---|---|
| \`${paths.inbox}\` | New jobs: \`<anything>.json\`. Other files are ignored. |
| \`${paths.done}\\<id>\\\` | \`<outName or id>_1.png\`, \`_2.png\`..., \`result.json\` and the job file. A video job writes \`<outName or id>.mp4\` and \`<outName or id>_poster.png\` instead of PNGs. |
| \`${paths.failed}\\<id>.json\` | The job as you wrote it, plus an \`error\` field that says what went wrong. |

Write the file under another name first (for example \`job.json.tmp\`) and rename it to \`.json\`
when it is complete, so ForgeUI never reads half a file.

## Example: a plain image

\`\`\`json
${JSON.stringify(plain, null, 2)}
\`\`\`

## Example: a game sprite with the background removed

\`\`\`json
${JSON.stringify(sprite, null, 2)}
\`\`\`

## Example: image to image

\`\`\`json
${JSON.stringify(img2img, null, 2)}
\`\`\`

## Example: the same person in another shot

Every image keeps the face of \`referenceImagePath\` (IP-Adapter, SDXL models only) while the prompt
sets the expression, angle, framing and setting. Give it a crop of just the head: the face model
copies whatever pose and expression it sees.

\`\`\`json
${JSON.stringify(sameFace, null, 2)}
\`\`\`

## Example: plain uniforms (no logos)

\`\`\`json
${JSON.stringify(uniform, null, 2)}
\`\`\`

## Example: a video from a finished image

\`\`\`json
${JSON.stringify(video, null, 2)}
\`\`\`

## Fields

Any key not listed here makes the job fail, so a typo never goes unnoticed. These are the
fields of an image job; a video job (\`"kind": "video"\`) has its own list, further down.

| Key | Required | Value |
|---|---|---|
| \`id\` | yes | 1-64 letters, digits, \`-\` or \`_\`, starting with a letter or digit. Names the output folder, so it must be new. |
| \`prompt\` | yes | Sent exactly as written (literal prompt mode), up to ${JOB_MAX_PROMPT_CHARS} characters. |
| \`negativePrompt\` | no | Ignored by FLUX and Lightning, which do not use one. |
| \`aspectRatio\` | yes | ${code(JOB_ASPECT_RATIOS)} |
| \`count\` | yes | 1 to 4 images. |
| \`quality\` | yes | ${code(JOB_QUALITIES)} |
| \`model\` | no | ${code(JOB_MODELS)}. Default \`auto\`. |
| \`seed\` | no | A whole number. Image *n* uses seed + *n* - 1. Omit for a random seed. |
| \`initImagePath\` | no | A PNG, JPEG or WebP to start from. Absolute, or relative to this folder. It must be inside \`${paths.root}\` or ForgeUI's images folder; anything else fails the job. |
| \`denoise\` | no | With \`initImagePath\` only: 0.05 (stay close) to 1 (ignore the image). Default ${JOB_DEFAULT_DENOISE}. |
| \`referenceImagePath\` | no | An image whose subject every result keeps (IP-Adapter): same folder rules as \`initImagePath\`. Needs an SDXL-family model, so not with \`"model": "flux"\`; on \`auto\` it picks SDXL. Needs the ComfyUI_IPAdapter_plus nodes, an SDXL ViT-H IP-Adapter and the ViT-H CLIP vision model. |
| \`referenceWeight\` | no | With \`referenceImagePath\` only: 0.05 to 1.5. Default ${ref.weight}. Higher holds the likeness harder and copies more of the reference's pose and expression. |
| \`referenceStart\`, \`referenceEnd\` | no | With \`referenceImagePath\` only: the part of sampling the reference steers, 0 to 1, end at least 0.1 after start. Default ${ref.start} to ${ref.end}: the prompt alone sets the pose first and the expression last. 0 to 1 holds the face hardest but puts the reference's expression on every image. |
| \`referenceFocus\` | no | With \`referenceImagePath\` only: \`face\` (default, the face model) or \`subject\` (the general model: also clothes and colours, but a looser face). |
| \`gameAsset\` | no | \`{ "assetType": ..., "style": ..., "removeBackground": true/false }\`. Builds the prompt the way the Game Asset Studio does and applies its clean-up (background removal, pixel grid, palette). \`removeBackground\` is optional; the style decides when it is left out. |
| \`outName\` | no | Base name for the output files. Same rules as \`id\`. Default: the id. |
| \`unbranded\` | no | \`true\` adds plain-uniform wording to the end of the prompt, for photoreal people in uniforms. FLUX ignores negative prompts, so "no logos" there does nothing; this asks for the plain version instead: "${UNBRANDED_PROMPT_SUFFIX}". |
| \`kind\` | no | \`image\` (the default) or \`video\`. |

## Video jobs

A job with \`"kind": "video"\` makes a short MP4 with Wan 2.1 or LTX-Video. It waits in the same
queue as image jobs and runs one at a time. Never post video graphs to ComfyUI yourself: a raw
graph skips this queue and its checks, and a Wan run that runs out of memory takes ComfyUI down
with everyone's queued work.

Before a video starts, ForgeUI:

- checks every node and input of the graph against the nodes installed in ComfyUI, and fails the
  job with the node and input named if a custom node pack changed;
- for Wan, waits until ComfyUI has nothing else running or queued (up to 30 min), then asks it
  to unload what earlier jobs left in memory (\`POST /free\`, applied between prompts).

| Key | Required | Value |
|---|---|---|
| \`kind\` | yes | \`video\` |
| \`id\` | yes | As for images. |
| \`model\` | yes | ${code(VIDEO_JOB_MODELS)}. \`wan-i2v\` animates \`initImagePath\`; \`wan-t2v\` works from the prompt alone; \`ltx\` does either. |
| \`prompt\` | yes | What happens in the clip (motion, camera), up to ${JOB_MAX_PROMPT_CHARS} characters. |
| \`negativePrompt\` | no | Default: "${VIDEO_JOB_DEFAULT_NEGATIVE}". |
| \`initImagePath\` | for \`wan-i2v\` | Same rules as for images. Not allowed with \`wan-t2v\`. |
| \`width\`, \`height\` | no | Multiples of 16, 256 to ${wan.maxSide}. Default ${wan.width}x${wan.height} (Wan), ${ltx.width}x${ltx.height} (LTX). Wan 480P is trained at 832x480. |
| \`frames\` | no | Wan: ${wan.minFrames} to ${wan.maxFrames}, 4n+1 (17, 33, 49, 65, 81); default ${wan.frames}. LTX: ${ltx.minFrames} to ${ltx.maxFrames}, 8n+1; default ${ltx.frames}. |
| \`fps\` | no | 8 to 30. Default ${wan.fps} (Wan), ${ltx.fps} (LTX). |
| \`steps\` | no | Wan 4 to ${wan.maxSteps}, default ${wan.steps}. LTX 4 to ${ltx.maxSteps}, default ${ltx.steps}. |
| \`seed\` | no | A whole number. Omit for a random seed. |
| \`outName\` | no | Base name for the output files. Default: the id. |
| \`unbranded\` | no | As for images. |

Output in \`done\\<id>\\\`: \`<outName>.mp4\`, \`<outName>_poster.png\` (the first frame; needs ffmpeg
on PATH) and \`result.json\` with \`kind\`, \`model\`, \`prompt\`, \`seed\`, \`size\`, \`frames\`, \`fps\`,
\`steps\`, \`seconds\`, \`durationMs\`, \`galleryId\`, \`files\` and \`warnings\`.

How long it takes on an RTX 4080 SUPER 16 GB: Wan 14B at 832x480 is about a minute per step at
81 frames and noticeably less at 49, so a 25-step, 49-frame clip is roughly 15-20 minutes plus
model loading. Wan always uses block swap 20 and tiled VAE on this machine, and does not move
the model back to system RAM after sampling (that move crashed ComfyUI on 2026-12-13).

If ComfyUI restarts or crashes during a video job, the job fails with that reason and is **not**
run again automatically: a run that crashed ComfyUI would most likely crash it again.

## result.json

\`prompt\` (the prompt the model really received), \`seed\` and \`seeds\`, \`model\`, \`checkpoint\`,
\`size\`, \`durationMs\`, \`attempts\`, \`galleryIds\`, \`files\` and \`warnings\`.

## When ComfyUI restarts

If ComfyUI drops during an image job, ForgeUI waits for it to come back and runs the job once more.
If that also fails, the job goes to \`failed\\\`. While ComfyUI is offline, jobs wait in the inbox.

## gameAsset.assetType ids

${GAME_ASSET_TYPES.map(t => `- \`${t.id}\`: ${t.name}${t.experimental ? ' (experimental)' : ''}`).join('\n')}

## gameAsset.style ids

${GAME_ART_STYLES.map(s => `- \`${s.id}\`: ${s.name}`).join('\n')}
`
}
