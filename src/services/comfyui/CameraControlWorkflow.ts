/**
 * Camera Control for Wan video generation, via ComfyUI-WanVideoWrapper's ATI
 * ("Any Trajectory Instruction") point-tracking model patch.
 *
 * There is no dedicated "camera move" node in the installed extension set — the
 * FunCameraEmbeds path requires a CAMERACTRL_POSES producer that isn't installed, and
 * the ReCamMaster path requires a pre-existing source video's latents (it's a
 * video-to-video re-shoot tool, not camera control for fresh generation). ATI Tracks
 * (`WanVideoATITracks`, see ATI/nodes.py in the extension) is the one mechanism that
 * works for fresh T2V/I2V: it patches the loaded WANVIDEOMODEL with a set of synthetic
 * point trajectories, and the transformer's attention follows them during sampling.
 *
 * Named camera moves are synthesized as displacement fields over a fixed seed grid of
 * points, expressed in pixel coordinates. This is an approximation (Higgsfield's actual
 * camera-move models are trained on real camera trajectories) but reuses the exact
 * mechanism WanVideoWrapper ships for point-driven motion control.
 *
 * Frame-count constraint: WanVideoATITracks pads/truncates every track to a fixed 121
 * samples (ATI/nodes.py: FIXED_LENGTH), then process_tracks (ATI/motion.py) always
 * resamples that down to a fixed 81-step output tensor regardless of input length. This
 * means the mechanism is calibrated for an 81-frame generation — camera control is only
 * wired in when numFrames === 81 (ForgeUI's "Fast" preset) until a different frame count
 * is verified against a live ComfyUI instance.
 *
 * Real ceiling of this mechanism (2026-08, re-audited against Higgsfield's stated
 * "dolly/truck/pan/tilt/orbit... virtual lens/focal-length" spec): this is a flat 2D
 * point-trajectory system with no depth/z-axis, which caps what a few of those terms can
 * honestly mean here.
 *   - Dolly (camera physically moving closer, changing parallax between near/far
 *     objects at different rates) is NOT achievable — with no per-point depth value,
 *     there's no way to distinguish it from zoom (uniform scale toward center), which is
 *     already what `zoom-in`/`zoom-out` implement. Don't build a fake "dolly" that just
 *     duplicates zoom under a different name.
 *   - Virtual lens/focal-length simulation is NOT achievable — there's no depth-of-field
 *     or lens model in a point-trajectory system at all. Dropped from scope.
 *   - Truck (uniform lateral translation) and pan (rotation — angular sweep, so screen-
 *     space displacement is larger away from the center of frame, not uniform) ARE both
 *     achievable and are genuinely different moves: `truck-left`/`truck-right` use a flat
 *     per-point shift; `pan-left`/`pan-right` reuse `orbit`'s depth-weighted approach,
 *     just weighted by horizontal distance from center instead of vertical.
 */

export type CameraMove =
  | 'truck-left'
  | 'truck-right'
  | 'pan-left'
  | 'pan-right'
  | 'tilt-up'
  | 'tilt-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'orbit-left'
  | 'orbit-right'

export const CAMERA_ATI_NODE = 'WanVideoATITracks'

/** The only frame count ATI Tracks' fixed internal resampling has been verified for. */
export const CAMERA_CONTROL_FRAME_COUNT = 81

/** Up to 3 simultaneous moves, matching Higgsfield's Cinema Studio "multi-axis" spec. */
export const MAX_SIMULTANEOUS_CAMERA_MOVES = 3

const GRID_SIZE = 5 // 5x5 seed points spanning the frame

interface Point { x: number; y: number }

function seedGrid(width: number, height: number): Point[] {
  const points: Point[] = []
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      points.push({
        x: ((col + 0.5) / GRID_SIZE) * width,
        y: ((row + 0.5) / GRID_SIZE) * height,
      })
    }
  }
  return points
}

/**
 * Displacement of one seed point at progress t∈[0,1] for a single named move.
 * Magnitudes are fractions of the frame's shorter edge, tuned conservatively so
 * multiple composed moves don't push points off-frame.
 */
function displacement(move: CameraMove, seed: Point, width: number, height: number, t: number): Point {
  const cx = width / 2
  const cy = height / 2
  const shortEdge = Math.min(width, height)
  const maxD = 0.18 * shortEdge

  switch (move) {
    case 'truck-left':
      return { x: -maxD * t, y: 0 }
    case 'truck-right':
      return { x: maxD * t, y: 0 }
    case 'pan-left':
    case 'pan-right': {
      // Rotational approximation: a panning (rotating) camera sweeps points near the
      // left/right edges of frame more than points near the center — unlike truck's
      // uniform shift. Weighted by horizontal distance from center, mirroring orbit's
      // depth-weighting but on the other axis.
      const sign = move === 'pan-left' ? -1 : 1
      const centerFactor = Math.abs((seed.x - cx) / (width / 2)) // 0..1
      return { x: sign * maxD * t * (0.4 + 0.6 * centerFactor), y: 0 }
    }
    case 'tilt-up':
      return { x: 0, y: -maxD * t }
    case 'tilt-down':
      return { x: 0, y: maxD * t }
    case 'zoom-in': {
      // Pull every point toward center — apparent motion of a forward dolly/zoom.
      const dx = seed.x - cx
      const dy = seed.y - cy
      return { x: -dx * 0.35 * t, y: -dy * 0.35 * t }
    }
    case 'zoom-out': {
      const dx = seed.x - cx
      const dy = seed.y - cy
      return { x: dx * 0.35 * t, y: dy * 0.35 * t }
    }
    case 'orbit-left':
    case 'orbit-right': {
      // Parallax approximation: horizontal shift scaled by distance from vertical
      // center, faking the differential motion of orbiting around a subject.
      const sign = move === 'orbit-left' ? -1 : 1
      const depthFactor = Math.abs((seed.y - cy) / (height / 2)) // 0..1
      return { x: sign * maxD * t * (0.4 + 0.6 * depthFactor), y: 0 }
    }
  }
}

/**
 * Build the `tracks` JSON string WanVideoATITracks expects: a list of point tracks,
 * each a list of {x, y} pixel coordinates, one per frame. Composes multiple moves by
 * summing their per-point displacement each frame.
 */
export function buildCameraTracks(
  moves: CameraMove[],
  width: number,
  height: number,
  numFrames: number
): string {
  const seeds = seedGrid(width, height)
  const tracks = seeds.map(seed => {
    const points: Point[] = []
    for (let frame = 0; frame < numFrames; frame++) {
      const t = numFrames > 1 ? frame / (numFrames - 1) : 0
      let dx = 0
      let dy = 0
      for (const move of moves) {
        const d = displacement(move, seed, width, height, t)
        dx += d.x
        dy += d.y
      }
      points.push({
        x: Math.min(width - 1, Math.max(0, seed.x + dx)),
        y: Math.min(height - 1, Math.max(0, seed.y + dy)),
      })
    }
    return points
  })
  return JSON.stringify(tracks)
}

/**
 * Append a WanVideoATITracks node patching `modelInput`, returning the new
 * [nodeId, outputIndex] to use in place of it for the sampler / i2v encode.
 * No-op when `moves` is empty.
 */
export function appendCameraControl(
  nodes: Record<string, { class_type: string; inputs: Record<string, unknown> }>,
  nodeId: string,
  modelInput: [string, number],
  moves: CameraMove[] | undefined,
  width: number,
  height: number,
  numFrames: number
): [string, number] {
  if (!moves || moves.length === 0) return modelInput

  nodes[nodeId] = {
    class_type: CAMERA_ATI_NODE,
    inputs: {
      model: modelInput,
      tracks: buildCameraTracks(moves, width, height, numFrames),
      width,
      height,
      temperature: 220.0,
      topk: 2,
      start_percent: 0.0,
      end_percent: 1.0,
    },
  }
  return [nodeId, 0]
}
