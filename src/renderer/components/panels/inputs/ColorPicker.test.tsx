import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ColorPicker } from './ColorPicker'

describe('ColorPicker', () => {
  it('renders the label and the current value in the text field', () => {
    render(<ColorPicker value="#ff0000" onChange={vi.fn()} label="Fill" />)
    expect(screen.getByText('Fill')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('#ff0000')
  })

  it('calls onChange for a valid 6- or 3-digit hex value', () => {
    const onChange = vi.fn()
    render(<ColorPicker value="#000000" onChange={onChange} />)
    const input = screen.getByRole('textbox')

    fireEvent.change(input, { target: { value: '#3b82f6' } })
    expect(onChange).toHaveBeenLastCalledWith('#3b82f6')

    fireEvent.change(input, { target: { value: '#abc' } })
    expect(onChange).toHaveBeenLastCalledWith('#abc')
  })

  it('does not call onChange while the hex value is incomplete/invalid', () => {
    const onChange = vi.fn()
    render(<ColorPicker value="#000000" onChange={onChange} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '#zz' } })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('reverts to the prop value on blur when the typed value is invalid', () => {
    const onChange = vi.fn()
    render(<ColorPicker value="#112233" onChange={onChange} />)
    const input = screen.getByRole('textbox')

    fireEvent.change(input, { target: { value: '#xy' } })
    expect(input).toHaveValue('#xy')
    fireEvent.blur(input)
    expect(input).toHaveValue('#112233') // reverted
  })

  it('opens the preset grid and applies a preset, then closes', () => {
    const onChange = vi.fn()
    render(<ColorPicker value="#000000" onChange={onChange} />)

    // Closed initially: only the swatch toggle button is present.
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button'))

    const buttons = screen.getAllByRole('button')
    expect(buttons.length).toBeGreaterThan(1) // swatch + presets
    fireEvent.click(buttons[1]) // first preset = '#ffffff'

    expect(onChange).toHaveBeenCalledWith('#ffffff')
    expect(screen.getAllByRole('button')).toHaveLength(1) // grid closed again
  })

  it('closes the open grid on an outside click', () => {
    render(<ColorPicker value="#000000" onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button'))
    expect(screen.getAllByRole('button').length).toBeGreaterThan(1)

    fireEvent.mouseDown(document.body) // outside the container
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('does not open when disabled', () => {
    render(<ColorPicker value="#000000" onChange={vi.fn()} disabled />)
    const button = screen.getByRole('button')
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(screen.getAllByRole('button')).toHaveLength(1) // stayed closed
  })
})
