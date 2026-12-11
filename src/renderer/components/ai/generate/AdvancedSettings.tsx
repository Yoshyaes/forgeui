import { FC, ReactNode, useId, useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { StudioModelFamily } from '../../../../shared/studio'
import { DEFAULT_STUDIO_ADVANCED, countAdvancedOverrides, type AutoToggle, type StudioAdvanced, type StudioCaps } from './studioOptions'
import { focusRing, inputClass, quietButtonClass } from './ui'

interface AdvancedSettingsProps {
  value: StudioAdvanced
  onChange: (value: StudioAdvanced) => void
  capabilities: StudioCaps | null
  family: StudioModelFamily | null
  disabled?: boolean
}

const Field: FC<{ label: string; hint?: string; children: (id: string) => ReactNode }> = ({ label, hint, children }) => {
  const id = useId()
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-[10px] text-neutral-400 mb-0.5">
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-0.5 text-[10px] leading-snug text-neutral-600">{hint}</p>}
    </div>
  )
}

const NumberOverride: FC<{
  id: string
  value: number | undefined
  onChange: (value: number | undefined) => void
  min: number
  max: number
  step: number
  disabled?: boolean
}> = ({ id, value, onChange, min, max, step, disabled }) => (
  <input
    id={id}
    type="number"
    inputMode="decimal"
    min={min}
    max={max}
    step={step}
    value={value ?? ''}
    placeholder="Auto"
    disabled={disabled}
    onChange={e => {
      const text = e.target.value
      const parsed = Number(text)
      onChange(text === '' || !Number.isFinite(parsed) ? undefined : Math.min(max, Math.max(min, parsed)))
    }}
    className={inputClass}
  />
)

const AUTO_TOGGLE: Array<{ value: AutoToggle; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

export const AdvancedSettings: FC<AdvancedSettingsProps> = ({ value, onChange, capabilities, family, disabled }) => {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const overrides = countAdvancedOverrides(value)
  const set = (patch: Partial<StudioAdvanced>) => onChange({ ...value, ...patch })

  const flux = family === 'flux'
  const samplers = capabilities?.samplers ?? []
  const schedulers = capabilities?.schedulers ?? []
  const loras = capabilities?.loras ?? []
  const hasUpscaler = (capabilities?.upscaleModels?.length ?? 0) > 0
  const checkpoints = Array.from(
    new Set([
      ...(capabilities?.unets ?? []),
      ...(capabilities?.checkpoints ?? []),
      ...Object.values(capabilities?.families ?? {}).flatMap(f => (f?.available && f.checkpoint ? [f.checkpoint] : [])),
    ])
  )
  // A saved choice ComfyUI no longer lists stays visible so the user can see and clear it.
  const withCurrent = (list: string[], current: string) => (current && !list.includes(current) ? [current, ...list] : list)

  const toggleLora = (name: string, checked: boolean) =>
    set({ loras: checked ? [...value.loras, { name, strength: 0.8 }] : value.loras.filter(l => l.name !== name) })

  return (
    <div className="border-t border-neutral-800">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className={`flex-1 flex items-center gap-1.5 px-2 py-2 text-xs text-neutral-400 hover:text-neutral-200 transition-colors ${focusRing}`}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <SlidersHorizontal size={12} />
          <span>Advanced</span>
          {overrides > 0 && (
            <span className="ml-1 px-1.5 rounded-full bg-blue-600/20 text-blue-300 text-[10px]">
              {overrides} override{overrides > 1 ? 's' : ''}
            </span>
          )}
        </button>
        {overrides > 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_STUDIO_ADVANCED })}
            disabled={disabled}
            className={`${quietButtonClass} mr-2`}
            title="Clear every override and let the quality tier decide"
          >
            <RotateCcw size={10} />
            Reset
          </button>
        )}
      </div>

      {open && (
        <div id={panelId} className="px-2 pb-3 space-y-2">
          <p className="text-[10px] leading-snug text-neutral-500">
            Anything left on Auto is chosen by the quality tier for the model in use.
          </p>

          <Field
            label="Checkpoint"
            hint={value.checkpoint ? 'Overrides the Model choice above.' : 'Any installed model, e.g. a custom fine-tune.'}
          >
            {id => (
              <select id={id} value={value.checkpoint} onChange={e => set({ checkpoint: e.target.value })} disabled={disabled} className={inputClass}>
                <option value="">Auto (from Model)</option>
                {withCurrent(checkpoints, value.checkpoint).map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <div className="grid grid-cols-3 gap-2">
            <Field label="Steps">
              {id => <NumberOverride id={id} value={value.steps} onChange={steps => set({ steps })} min={1} max={150} step={1} disabled={disabled} />}
            </Field>
            <Field label="CFG">
              {id => <NumberOverride id={id} value={value.cfg} onChange={cfg => set({ cfg })} min={1} max={30} step={0.5} disabled={disabled} />}
            </Field>
            <Field label="Guidance">
              {id => (
                <NumberOverride
                  id={id}
                  value={value.guidance}
                  onChange={guidance => set({ guidance })}
                  min={0}
                  max={30}
                  step={0.1}
                  disabled={disabled || (!flux && !value.checkpoint)}
                />
              )}
            </Field>
          </div>
          <p className="text-[10px] leading-snug text-neutral-600">
            {flux
              ? 'FLUX is steered by Guidance (about 3.5). Raising CFG above 1 enables the negative prompt but roughly doubles the time.'
              : 'Guidance applies to FLUX only; SDXL-type models are steered by CFG.'}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Sampler">
              {id => (
                <select id={id} value={value.sampler} onChange={e => set({ sampler: e.target.value })} disabled={disabled} className={inputClass}>
                  <option value="">Auto</option>
                  {withCurrent(samplers, value.sampler).map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Scheduler">
              {id => (
                <select id={id} value={value.scheduler} onChange={e => set({ scheduler: e.target.value })} disabled={disabled} className={inputClass}>
                  <option value="">Auto</option>
                  {withCurrent(schedulers, value.scheduler).map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Field label="Hires fix">
              {id => (
                <select id={id} value={value.hiresFix} onChange={e => set({ hiresFix: e.target.value as AutoToggle })} disabled={disabled} className={inputClass}>
                  {AUTO_TOGGLE.map(o => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Upscale">
              {id => (
                <select
                  id={id}
                  value={value.upscale}
                  onChange={e => set({ upscale: e.target.value as StudioAdvanced['upscale'] })}
                  disabled={disabled}
                  className={inputClass}
                >
                  <option value="auto">Auto</option>
                  <option value="none">None</option>
                  <option value="2x" disabled={!hasUpscaler}>
                    2×
                  </option>
                  <option value="4x" disabled={!hasUpscaler}>
                    4×
                  </option>
                </select>
              )}
            </Field>
            <Field label="PAG">
              {id => (
                <select id={id} value={value.pag} onChange={e => set({ pag: e.target.value as AutoToggle })} disabled={disabled} className={inputClass}>
                  {AUTO_TOGGLE.map(o => (
                    <option key={o.value} value={o.value} disabled={o.value === 'on' && (flux || capabilities?.pag === false)}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {(!hasUpscaler || flux || capabilities?.pag === false) && capabilities?.connected && (
            <p className="text-[10px] leading-snug text-neutral-600">
              {[
                !hasUpscaler ? 'No upscale model is installed (ComfyUI/models/upscale_models).' : '',
                flux
                  ? 'Perturbed-attention guidance (PAG) has no effect on FLUX.'
                  : capabilities?.pag === false
                    ? 'The PAG node is not installed in ComfyUI.'
                    : '',
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
          )}

          <div>
            <span className="block text-[10px] text-neutral-400 mb-0.5">
              LoRAs{value.loras.length > 0 ? ` · ${value.loras.length} active` : ''}
            </span>
            {loras.length === 0 && value.loras.length === 0 ? (
              <p className="p-2 rounded border border-dashed border-neutral-700 text-[10px] leading-snug text-neutral-500">
                No LoRAs installed. Put <span className="text-neutral-400">.safetensors</span> files in{' '}
                <span className="text-neutral-400">ComfyUI/models/loras</span>, then reopen this tab — they will be listed here with a strength
                slider.
              </p>
            ) : (
              <ul className="max-h-32 overflow-y-auto rounded border border-neutral-700 bg-neutral-800 p-1 space-y-0.5">
                {loras
                  .concat(value.loras.map(l => l.name).filter(name => !loras.includes(name)))
                  .map(name => {
                    const active = value.loras.find(l => l.name === name)
                    return (
                      <li key={name} className={`flex items-center gap-2 px-1 py-0.5 rounded text-xs ${active ? 'bg-blue-600/15' : ''}`}>
                        <label className="flex items-center gap-1.5 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!active}
                            onChange={e => toggleLora(name, e.target.checked)}
                            disabled={disabled}
                            className="rounded accent-blue-500"
                          />
                          <span className="truncate text-neutral-300" title={name}>
                            {name}
                          </span>
                        </label>
                        {active && (
                          <>
                            <input
                              type="range"
                              min={0}
                              max={1.5}
                              step={0.05}
                              value={active.strength}
                              aria-label={`${name} strength`}
                              onChange={e =>
                                set({ loras: value.loras.map(l => (l.name === name ? { ...l, strength: parseFloat(e.target.value) } : l)) })
                              }
                              disabled={disabled}
                              className="w-16 accent-blue-500"
                            />
                            <span className="w-7 text-right text-[10px] text-neutral-400 tabular-nums">{active.strength.toFixed(2)}</span>
                          </>
                        )}
                      </li>
                    )
                  })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
