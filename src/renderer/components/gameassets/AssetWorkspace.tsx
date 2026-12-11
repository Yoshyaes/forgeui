/**
 * Game Asset Studio — everything about one result (preview, clean-up, sheet tools, export), in two
 * layouts: stacked for the 22rem sidebar, and a large two-column Radix Dialog for pixel inspection
 * and sheet slicing. Plus the strip of this session's assets.
 */
import { FC } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Maximize2, Trash2, X } from 'lucide-react'
import { getAssetType, getStyle } from '@/lib/gameassets'
import { useGameAssetStore, type StudioAsset } from '../../stores/gameAssetStore'
import { CleanupControls, ExportPanel, SheetTools } from './AssetControls'
import { AssetPreview, PixelCanvas, fitScale } from './AssetPreview'
import { Badge, Section } from './ui'

const cleanupSummary = (asset: StudioAsset): string => {
  const c = asset.controls
  const parts: string[] = []
  if (c.removeBackground) parts.push('transparent')
  if (c.pixelGrid !== 'off') parts.push(c.pixelGrid === 'auto' ? 'auto grid' : `${c.pixelGrid}px grid`)
  if (c.maxColors > 0) parts.push(`${c.maxColors} colours`)
  else if (c.paletteId !== 'adaptive') parts.push(c.paletteId)
  return parts.join(' · ') || 'no changes'
}

const AssetTitle: FC<{ asset: StudioAsset }> = ({ asset }) => (
  <div className="min-w-0">
    <div className="truncate text-xs font-medium text-neutral-100" title={asset.subject}>
      {asset.subject}
    </div>
    <div className="flex items-center gap-1.5 truncate text-[10px] text-neutral-500">
      <span className="truncate">
        {getStyle(asset.styleId)?.name ?? asset.styleId} · {getAssetType(asset.assetTypeId)?.name ?? asset.assetTypeId}
      </span>
      {asset.source === 'imported' ? <Badge>Imported</Badge> : asset.seed !== undefined && <span className="shrink-0 tabular-nums">seed {asset.seed}</span>}
    </div>
  </div>
)

const ControlSections: FC<{ asset: StudioAsset }> = ({ asset }) => (
  <>
    <Section title="Clean-up" defaultOpen summary={cleanupSummary(asset)}>
      <CleanupControls asset={asset} />
    </Section>
    {asset.sheet && (
      <Section title="Sprite sheet" defaultOpen summary={`${asset.controls.cols}×${asset.controls.rows}`}>
        <SheetTools asset={asset} />
      </Section>
    )}
    <Section title="Export" defaultOpen>
      <ExportPanel asset={asset} />
    </Section>
  </>
)

export const HistoryStrip: FC<{ className?: string }> = ({ className = '' }) => {
  const assets = useGameAssetStore(s => s.assets)
  const selectedId = useGameAssetStore(s => s.selectedId)
  const selectAsset = useGameAssetStore(s => s.selectAsset)
  if (assets.length < 2) return null
  return (
    <div className={className}>
      <div className="mb-1 text-[10px] uppercase tracking-wide text-neutral-500">This session ({assets.length})</div>
      <div role="listbox" aria-label="Assets from this session" aria-orientation="horizontal" className="flex gap-1.5 overflow-x-auto pb-1">
        {assets.map(a => (
          <button
            key={a.id}
            type="button"
            role="option"
            aria-selected={a.id === selectedId}
            title={`${a.subject} — ${getStyle(a.styleId)?.name ?? a.styleId}`}
            aria-label={`${a.subject}, ${getStyle(a.styleId)?.name ?? a.styleId}`}
            onClick={() => selectAsset(a.id)}
            className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded border bg-neutral-800 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 ${
              a.id === selectedId ? 'border-blue-500' : 'border-neutral-700 hover:border-neutral-500'
            }`}
          >
            <PixelCanvas image={a.processed.image} scale={Math.min(8, fitScale(a.processed.width, a.processed.height, 40, 40))} />
          </button>
        ))}
      </div>
    </div>
  )
}

interface AssetWorkspaceProps {
  asset: StudioAsset
  onExpand: () => void
}

/** Stacked layout for the sidebar. */
export const AssetWorkspace: FC<AssetWorkspaceProps> = ({ asset, onExpand }) => {
  const removeAsset = useGameAssetStore(s => s.removeAsset)
  return (
    <div>
      <div className="px-3 pb-3">
        <div className="mb-2 flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <AssetTitle asset={asset} />
          </div>
          <button
            type="button"
            onClick={onExpand}
            title="Open the large workspace"
            aria-label="Open the large workspace"
            className="rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
          >
            <Maximize2 size={13} />
          </button>
          <button
            type="button"
            onClick={() => removeAsset(asset.id)}
            title="Remove from this session"
            aria-label="Remove from this session"
            className="rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-red-300 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
          >
            <Trash2 size={13} />
          </button>
        </div>
        <AssetPreview asset={asset} />
      </div>
      <ControlSections asset={asset} />
    </div>
  )
}

interface WorkspaceDialogProps {
  asset: StudioAsset | null
  open: boolean
  onClose: () => void
}

/** Large workspace: preview on the left, controls on the right. */
export const WorkspaceDialog: FC<WorkspaceDialogProps> = ({ asset, open, onClose }) => (
  <Dialog.Root open={open && !!asset} onOpenChange={isOpen => !isOpen && onClose()}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
      <Dialog.Content
        aria-describedby={undefined}
        className="fixed left-1/2 top-1/2 z-50 flex h-[90vh] w-[min(1280px,95vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-neutral-700 bg-neutral-900 shadow-xl"
      >
        <div className="flex items-center gap-3 border-b border-neutral-800 px-4 py-2.5">
          <Dialog.Title className="shrink-0 text-sm font-semibold text-neutral-100">Asset workspace</Dialog.Title>
          <div className="min-w-0 flex-1">{asset && <AssetTitle asset={asset} />}</div>
          <Dialog.Close asChild>
            <button className="rounded p-1 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100" aria-label="Close workspace">
              <X size={16} />
            </button>
          </Dialog.Close>
        </div>
        {asset && (
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col p-4">
              <AssetPreview asset={asset} wide />
              <HistoryStrip className="mt-3" />
            </div>
            <div className="w-80 shrink-0 overflow-y-auto border-l border-neutral-800 [&>section:first-child]:border-t-0">
              <ControlSections asset={asset} />
            </div>
          </div>
        )}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
)
