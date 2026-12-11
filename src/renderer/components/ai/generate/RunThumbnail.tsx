import { FC } from 'react'
import { ChevronDown } from 'lucide-react'
import { PreviewImage } from './PreviewImage'
import { runHeading, runMeta } from './ResultGrid'
import type { StudioRun } from './studioSession'
import { focusRing } from './ui'

/** An older run folded down to a row of thumbnails. Clicking it expands the full result card. */
export const RunThumbnail: FC<{ run: StudioRun; onExpand: () => void }> = ({ run, onExpand }) => {
  const heading = runHeading(run)
  const meta = runMeta(run)
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-expanded={false}
      aria-label={`Show result: ${heading}`}
      title="Show this result's actions"
      className={`w-full flex items-center gap-2 p-1 rounded border border-neutral-800 bg-neutral-900 text-left hover:border-neutral-600 transition-colors ${focusRing}`}
    >
      <span className="flex gap-0.5 flex-shrink-0">
        {run.images.slice(0, 4).map((image, i) => (
          <PreviewImage key={`${image.url}-${i}`} url={image.url} localPath={image.localPath} alt="" className="w-9 h-9 rounded object-cover" unavailableText="" />
        ))}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[10px] text-neutral-300 truncate">{heading}</span>
        {meta && <span className="block text-[10px] text-neutral-500 tabular-nums">{meta}</span>}
      </span>
      <ChevronDown size={12} className="flex-shrink-0 text-neutral-500" />
    </button>
  )
}
