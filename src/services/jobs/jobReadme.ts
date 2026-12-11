/**
 * Job folder: the README.md ForgeUI writes into Documents\ForgeUI\jobs\.
 *
 * The id lists come from the same catalogs the validator checks against, so the README can
 * never offer a value the queue would reject.
 */
import { GAME_ASSET_TYPES } from '../../renderer/lib/gameassets/assetTypes'
import { GAME_ART_STYLES } from '../../renderer/lib/gameassets/styles'
import { JOB_DEFAULT_DENOISE, JOB_MAX_PROMPT_CHARS } from '../../shared/jobs'
import { JOB_ASPECT_RATIOS, JOB_MODELS, JOB_QUALITIES } from './jobSchema'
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

  return `${JOB_README_MARKER}
# ForgeUI job folder

Drop a job file into \`inbox\\\` and ForgeUI generates it while the app is open and
**Settings > General > Watch job folder** is on (the default). Jobs run one at a time,
through the same path as the Generate panel, so results also appear in the panel and the Gallery.

| Folder | What goes there |
|---|---|
| \`${paths.inbox}\` | New jobs: \`<anything>.json\`. Other files are ignored. |
| \`${paths.done}\\<id>\\\` | \`<outName or id>_1.png\`, \`_2.png\`..., \`result.json\` and the job file. |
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

## Fields

Any key not listed here makes the job fail, so a typo never goes unnoticed.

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
| \`gameAsset\` | no | \`{ "assetType": ..., "style": ..., "removeBackground": true/false }\`. Builds the prompt the way the Game Asset Studio does and applies its clean-up (background removal, pixel grid, palette). \`removeBackground\` is optional; the style decides when it is left out. |
| \`outName\` | no | Base name for the output files. Same rules as \`id\`. Default: the id. |

## result.json

\`prompt\` (the prompt the model really received), \`seed\` and \`seeds\`, \`model\`, \`checkpoint\`,
\`size\`, \`durationMs\`, \`attempts\`, \`galleryIds\`, \`files\` and \`warnings\`.

## When ComfyUI restarts

If ComfyUI drops during a job, ForgeUI waits for it to come back and runs the job once more.
If that also fails, the job goes to \`failed\\\`. While ComfyUI is offline, jobs wait in the inbox.

## gameAsset.assetType ids

${GAME_ASSET_TYPES.map(t => `- \`${t.id}\`: ${t.name}${t.experimental ? ' (experimental)' : ''}`).join('\n')}

## gameAsset.style ids

${GAME_ART_STYLES.map(s => `- \`${s.id}\`: ${s.name}`).join('\n')}
`
}
