# Changelog

## Unreleased

### Next

- When a `gameAsset` job leaves out `aspectRatio`, use the asset type's own shape.
- Write the atlas JSON next to sprite sheet PNGs.

### Video path: Wan I2V fix, node-schema check, video jobs

**Fixed**

- Wan 2.1 image-to-video works again with the current ComfyUI-WanVideoWrapper.
  `WanVideoImageToVideoEncode` no longer takes `model`, `clip_vision` or `image`, so ComfyUI
  failed with "process() got an unexpected keyword argument 'model'". The image now goes
  through ComfyUI's `CLIPVisionLoader` (`CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors`) and
  `WanVideoClipVisionEncode` into `clip_embeds`, and into `start_image`.
- A Wan run no longer crashes ComfyUI at the end of sampling. On 2026-12-13 an 81-frame run
  finished all 25 steps. ComfyUI then died with "Windows fatal exception: access violation"
  (torch `c10.dll`, 0xc0000005) in `offload_transformer`. At that point the sampler was
  moving the GPU half of the 14B model (about 8 GB) back into RAM, and Windows logged
  "Virtual Memory Minimum Too Low" in the same second. Wan runs now:
  - keep the model on the GPU after sampling (`force_offload` off on the sampler);
  - wait until ComfyUI has nothing else queued, then call `POST /free` so models that
    earlier jobs left loaded (FLUX and its pinned RAM) are released;
  - call `POST /free` again afterwards;
  - always use tiled VAE (encode and decode) and block swap 20.
- A ComfyUI crash or restart during a video now ends with "ComfyUI restarted during this
  job..." instead of polling for 4 to 15 minutes and then reporting "timed out or failed".
  The video is not run again automatically.

**Added**

- Node-schema check (`nodeSchema.ts`). Before every video run, each node's inputs are
  compared with ComfyUI's `/object_info`. A node, input or link type that no longer matches
  stops the run before anything is queued, with a message naming the node and the input.
  - `npm run test:comfy-schema` checks every video graph against a running ComfyUI
    (`-- --write-snapshot` also refreshes the offline snapshot).
  - The regular tests check the same graphs against the saved snapshot
    (`__fixtures__/objectInfo.video.json`).
- Video jobs in the job folder: `"kind": "video"`, with `model` set to `wan-i2v`, `wan-t2v`
  or `ltx`. They run in the same one-at-a-time queue, go through the same schema check, and
  unknown keys still fail the job. A video job writes `<name>.mp4`, `<name>_poster.png` and
  `result.json` to `done\<id>\`. Wan defaults to 832x480, 49 frames, 16 fps and 25 steps,
  with at most 81 frames.
- `"unbranded": true` on a job adds plain-uniform wording to the prompt: "plain unbranded
  jersey with no manufacturer logo, no league shield, no patches, solid helmet with no
  stripe and no decal". This is needed because FLUX ignores negative prompts.

### Phase 4: ComfyUI restarts, slow model loads and out-of-memory

**Added**

- The main process watches ComfyUI's health: every 5 seconds while a generation or job runs,
  every 15 seconds otherwise.
  - Each check tries the last address that answered first, then the others (8188, 8001,
    8000).
  - The status light turns green on its own when ComfyUI comes back, even on another port.
    Its tooltip shows the address.
  - The window no longer polls ComfyUI itself. Ollama is still checked every 15 seconds.
- **"ComfyUI restarted during this job"**: shown when ComfyUI stops answering mid-run, or
  when its socket drops and the prompt has gone from the queue.
  - In the Generate panel, a **Retry** button (named "Retry generation") runs the same
    request again. It waits, disabled, until ComfyUI is back.
  - A job-folder run is retried once on its own when ComfyUI is back. The panel says so
    instead of offering Retry.
  - `failed\<id>.json` now carries an `errorCode` (`comfy-restarted`, `comfy-offline` or
    `out-of-memory`).
- **"Loading model, first run is slow"**: shown under the progress bar when a run has spent
  more than 60 seconds loading before its first sampling step.
- Out-of-memory errors suggest **Draft quality or a smaller size**, in the Generate panel,
  the Game Asset Studio and job-folder failures. They are never retried automatically.

**Changed**

- ComfyUI connection checks log one line when the state changes. They no longer log a
  refused connection on 8188 and 8001 every 10 seconds.
- If ComfyUI moves to another port mid-run, the run follows it and finishes instead of
  failing.
- Progress messages name the step ("Loading FLUX UNET...", "Sampling...") for Generate
  panel runs. They used to show the workflow's node id.

**Fixed**

- Out-of-memory detection no longer matches every error that mentions CUDA. In the Game
  Asset Studio it also matched any "alloc", or "oom" inside a word.
- A socket that had been replaced could reset the state of the live one when it closed.

### Phase 4 follow-up: a real Comfy Desktop quit and relaunch

**Added**

- ForgeUI reads the port Comfy Desktop chose from Desktop's own files under
  `%APPDATA%\Comfy Desktop`. Desktop moves to another port when its usual one is still
  taken (`portConflict: "auto"`). Files read, newest first:
  - `comfy-procs\*.json`
  - `port-locks\port-N.json`
  - `--port` in `installations.json`
  - the last "To see the GUI go to" line in `logs\app.log`
  - the older Desktop's `ComfyUI\logs` and `comfy.settings.json`

  The fixed list (8188, 8001, 8000) is still tried after those.
- A retry collects what ComfyUI already did. A run cut off by a restart remembers its
  prompts for an hour. The retry first looks each one up by its original id: images in
  `/history` are collected, a prompt still in `/queue` is waited for, and only what is
  really gone is queued again, with its original seed. This covers the job folder's
  automatic retry and the panel's Retry. The log says "Picked up N of M image(s) from
  before ComfyUI went away".
- The main process logs when Chromium's GPU process stops. Windows logs NVIDIA event 153
  when a driver reset takes it down, for example when Comfy Desktop is quit mid-generation.

**Changed**

- When the last address that answered fails, every health check runs full detection again:
  Desktop's files, then the fixed list. Desktop's files are read only then, not on every
  check.
- The status light and the job chip ask the window to repaint whenever they change. After a
  GPU process stop, the window is repainted again 0.5, 2 and 5 seconds later.

### A restart that cuts a batch short

**Changed**

- A batch that lost some of its images to a restart is no longer a plain success with fewer
  images. The engine returns the images it has plus `incomplete: { missing, total }`, and
  remembers which images already came back.
- Job folder: once ComfyUI is back, the job runs once more and only the missing images are
  generated. All images go to the one `done\<id>` folder, and `result.json` has
  `attempts: 2`. If ComfyUI does not come back in time, or the second try fails, the job still
  finishes with the images it has: `result.json` gets `missing: N` and a warning saying why.
  A partial batch is never tried a third time.
- Generate panel: the alert says "1 of 2 images are missing. Retry generates only those."
  Retry reuses the run's resume key, so the images already shown are not generated again.
  For a job run the alert says the job will generate them once ComfyUI is back.

**Fixed**

- An image that finished just before ComfyUI went down was lost from the job folder: the
  window could not download it for the gallery while ComfyUI was down, so the done folder
  had no copy to write ("the gallery did not keep a local copy of it"). Before writing
  `done\<id>`, the job queue now reads such an image again from ComfyUI's `/view`. It
  only reads from loopback addresses and only accepts PNGs. Once the retry is back, the
  window also caches that image for its gallery record.

### Known issues

- Canvas objects that are already in the store when the canvas first mounts are never
  drawn. Only objects added after the canvas mounts reach Fabric. Found while testing
  Delete in Phase 2; not fixed yet.

### Phase 3: Job folder

**Added**

- ForgeUI watches `Documents\ForgeUI\jobs\inbox\` for JSON jobs and runs them one at a
  time. It creates `inbox`, `done` and `failed` on start, and writes `jobs\README.md`
  with example jobs and every allowed value.
- A job runs through the same path as the Generate panel: the panel's request builder,
  the Studio engine and the gallery save. It waits for any generation you started, then
  shows up in the panel's results (marked "job <id>") and in the Gallery.
- Job fields: `id`, `prompt`, `negativePrompt`, `aspectRatio`, `count` (1 to 4),
  `quality`, `model` (default `auto`), `seed`, `initImagePath` with `denoise`,
  `gameAsset` and `outName`.
  - `gameAsset` takes an asset type and a style id from the Game Asset Studio, plus
    `removeBackground`.
  - These jobs build their prompt with the Studio's builder and get its clean-up
    (background removal, pixel grid, palette) before they are shown and saved.
- On success: `jobs\done\<id>\` holds `<outName or id>_<n>.png`, a `result.json` and
  the job file.
  - `result.json` records the final prompt, seeds, model, checkpoint, size, duration,
    attempts, gallery ids and warnings.
- On failure: the job moves to `jobs\failed\<id>.json` with an `error` field.
- If ComfyUI drops during a job, the job waits for it to come back and runs once more.
  If that run also fails, the job fails. While ComfyUI is offline, jobs wait in the
  inbox without using up that retry.
- **Settings > General > Watch job folder**, on by default. While it is on, the status
  bar shows a chip such as "Jobs idle", "Jobs 2 queued" or "Jobs 1 running · 2 queued".
  Click the chip to open the folder.
- The root `jobs/` folder is in `.gitignore` (`/jobs/`, anchored, so the `src/.../jobs` source
  folders are still committed).

**Security**

- Only regular `.json` files directly inside `inbox` are read, up to 256 KB each.
  - Folders, links and every other file type are ignored.
  - A file is parsed with `JSON.parse` and validated, never executed or required.
- Every field is validated, and unknown keys fail the job, including `__proto__` and
  keys inside `gameAsset`.
- `id` and `outName` are limited to letters, digits, `-` and `_`. Windows device names
  are refused, so a job cannot write outside its own `done\<id>\` folder.
- A job id that already has a `done` folder fails instead of overwriting it.
- `initImagePath` goes through the same allowed-folder check as `local-file:` and
  `gallery:get-image-data`, narrowed to the jobs folder and the ForgeUI images folder.
  - Anything else fails the job without the file being read, including `..` and
    junctions that lead outside.
  - The file must really be a PNG, JPEG or WebP, checked by its bytes.
- Output files are copied only from the gallery's images folder.
- Only the app window can report a job's result, and the main process keeps only the
  known fields of that report.

### Phase 2: Generate panel that agents can drive

**Changed**

- The prompt, the prompt mode (Literal, Enhanced, Magic) and the Generate button no
  longer scroll. Only settings and results scroll, so the prompt stays on screen after
  any number of generations. Checked at a 1280×720 viewport.
- A new result no longer scrolls the panel. A "New result" pill appears instead, and
  clicking it scrolls to the result.
- The results list has a header with a "Clear results" button. It clears the panel's
  list only, never the Gallery or files on disk.
- Only the newest run shows its full card. Older runs fold into a row of thumbnails,
  newest first. Click a thumbnail to expand it, and "Collapse result" to fold it again.
- "Use as init" shows a banner above the prompt: "Generating from image." with a
  full-size Remove button. Esc anywhere in the panel removes it, and focus returns to
  the prompt.
- The negative prompt and the UI-mockup starters moved from under the prompt into the
  scrolling settings.

**Accessibility**

- Stable accessible names that stay in the accessibility tree even when off screen:
  - "Prompt", "Seed" and "Generate". Generate keeps its name while it shows
    "Generating…" and is marked busy.
  - "Aspect ratio 16 by 9" and so on. A style suggestion is now part of the description,
    not the name.
  - "Image count 1" to "Image count 4", and "Quality Draft", "Quality Standard",
    "Quality High", "Quality Ultra".
  - "Remove source image", "Clear results" and "New result".
  - On the result card: "Add to canvas", "Use as init", "Variations", "Upscale" and
    "Download".
- The right sidebar buttons are now tabs (`role="tab"` in a "Sidebar" tablist), so the
  "Generate" tab and the "Generate" button differ by control type.

**Fixed**

- Delete and Backspace on the canvas are handled in one place. A Fabric multi-selection
  used to record two undo steps per delete.
- `gallery:get-image-data` reads only from the same folders as `local-file:`. It refuses
  every other path without reading it.
- Test hygiene: the `gallery:cache-image` tests no longer leak `fs` spies into later
  tests.

### Phase 1: Generate previews and canvas shortcut scope

**Fixed**

- Generate panel result previews no longer show a broken image. ComfyUI refuses
  requests the renderer makes itself (HTTP 403 for `Sec-Fetch-Site: cross-site`), so
  previews now load the gallery's cached copy through `local-file:`. Until the cache
  exists they use a copy fetched by the main process. Each source is tried once, then
  the card shows "Preview unavailable, image saved to gallery".
- The same fix covers the "Use as init" thumbnail and the Upscale dialog preview.
- Download on a result card saves the cached gallery file. It used to link to the
  ComfyUI URL, which returned 403.
- Video thumbnails in the Video gallery load again. `local-file://C:/...` URLs lost
  their drive letter, because Chromium reads `C:` as a host name.
- Canvas keyboard shortcuts (Delete, Backspace, Ctrl+A, Ctrl+Z, Ctrl+C/V/X/D, tool keys,
  grid, zoom, arrange, lock) now act only when focus is in the canvas or the layers list.
  Keys pressed in a side panel, dialog, button or text field never touch canvas objects.
  Save, New, Open, Preferences and the shortcuts list still work from anywhere except
  a text field.
- Ctrl+Shift+A (deselect all) works. The Ctrl+A branch used to catch it first.

**Security**

- The `local-file:` protocol serves only files inside the ForgeUI images folder, the
  videos folder and `Documents\ForgeUI\jobs`. It refuses other paths, `..` traversal,
  and junctions that lead out of those folders. It logs one line per refused or missing
  file and nothing for successful loads.
- The CSP `img-src` lists `local-file:` explicitly.
