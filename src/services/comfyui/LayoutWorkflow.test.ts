import { describe, it, expect } from 'vitest'
import {
  UI_COMPONENTS,
  createGLIGENLayoutWorkflow,
  createScribbleToUIWorkflow,
  createStandardLayoutTemplate,
  createCustomLayout,
  type UILayout,
} from './LayoutWorkflow'

describe('createGLIGENLayoutWorkflow', () => {
  it('emits one GLIGENTextBoxApply node per layout box', () => {
    const layout = createStandardLayoutTemplate('dashboard')
    const wf = createGLIGENLayoutWorkflow('a dashboard', '', { seed: 1, layout }, 'c')
    expect(wf.prompt['2'].class_type).toBe('GLIGENLoader')
    const applyNodes = (Object.values(wf.prompt) as Array<{ class_type?: string }>).filter(
      (n) => n.class_type === 'GLIGENTextBoxApply'
    )
    expect(applyNodes).toHaveLength(layout.boxes.length)
    expect((Object.values(wf.prompt) as any[]).some((n) => n.class_type === 'SaveImage')).toBe(true)
    expect(typeof wf.prompt._saveNodeId).toBe('string')
  })

  it('converts normalized box coordinates to pixels', () => {
    const layout: UILayout = {
      width: 1000,
      height: 1000,
      boxes: [{ label: 'nav', x: 0.1, y: 0.2, width: 0.5, height: 0.3, normalized: true }],
    }
    const wf = createGLIGENLayoutWorkflow('p', '', { seed: 1, layout }, 'c')
    const box = (Object.values(wf.prompt) as Array<{ class_type?: string; inputs?: any }>).find(
      (n) => n.class_type === 'GLIGENTextBoxApply'
    )!
    expect(box.inputs.x).toBe(100)
    expect(box.inputs.y).toBe(200)
    expect(box.inputs.width).toBe(500)
    expect(box.inputs.height).toBe(300)
  })

  it('inserts a PerturbedAttention node when PAG is enabled', () => {
    const layout = createStandardLayoutTemplate('landing')
    const wf = createGLIGENLayoutWorkflow('p', '', { seed: 1, layout, pag: { enabled: true, scale: 3 } }, 'c')
    expect((Object.values(wf.prompt) as any[]).some((n) => n.class_type === 'PerturbedAttention')).toBe(true)
  })
})

describe('createScribbleToUIWorkflow', () => {
  it('preprocesses the wireframe and conditions the sampler via ControlNet', () => {
    const wf = createScribbleToUIWorkflow('p', '', { seed: 1, scribbleImageFilename: 'wire.png', controlnetStrength: 0.7 }, 'c')
    expect(wf.prompt['2'].inputs.image).toBe('wire.png')
    expect(wf.prompt['3'].class_type).toBe('ScribblePreprocessor')
    expect(wf.prompt['7'].class_type).toBe('ControlNetApplyAdvanced')
    expect(wf.prompt['7'].inputs.strength).toBe(0.7)
    expect(typeof wf.prompt._saveNodeId).toBe('string')
  })
})

describe('createStandardLayoutTemplate', () => {
  it('returns mobile dimensions for the mobile-app template', () => {
    const layout = createStandardLayoutTemplate('mobile-app')
    expect(layout.width).toBe(390)
    expect(layout.height).toBe(844)
    expect(layout.boxes.length).toBeGreaterThan(0)
  })

  it('falls back to the dashboard template for an unknown type', () => {
    const fallback = createStandardLayoutTemplate('nonsense' as never)
    expect(fallback.boxes).toEqual(createStandardLayoutTemplate('dashboard').boxes)
  })
})

describe('createCustomLayout', () => {
  it('resolves known component keys to their descriptive labels and passes through unknown strings', () => {
    const layout = createCustomLayout(
      [
        { component: 'navbar', x: 0, y: 0, w: 100, h: 50 },
        { component: 'my custom widget', x: 0, y: 60, w: 100, h: 50 },
      ],
      800,
      600
    )
    expect(layout.width).toBe(800)
    expect(layout.boxes[0].label).toBe(UI_COMPONENTS.navbar)
    expect(layout.boxes[1].label).toBe('my custom widget')
    expect(layout.boxes.every((b) => b.normalized === false)).toBe(true)
  })
})
