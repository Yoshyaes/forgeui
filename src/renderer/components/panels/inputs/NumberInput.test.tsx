import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { NumberInput } from './NumberInput'

describe('NumberInput', () => {
  it('renders the value, label, and suffix', () => {
    render(<NumberInput value={42} onChange={vi.fn()} label="Width" suffix="px" />)
    expect(screen.getByText('Width')).toBeInTheDocument()
    expect(screen.getByText('px')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('42')
  })

  it('commits the parsed number on blur', () => {
    const onChange = vi.fn()
    render(<NumberInput value={5} onChange={onChange} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '12.5' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledWith(12.5)
  })

  it('clamps to min/max on blur', () => {
    const onChange = vi.fn()
    render(<NumberInput value={5} onChange={onChange} min={0} max={10} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '99' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledWith(10)
  })

  it('treats invalid input as 0 on blur', () => {
    const onChange = vi.fn()
    render(<NumberInput value={5} onChange={onChange} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledWith(0)
  })

  it('steps up/down with the arrow keys, respecting bounds', () => {
    const onChange = vi.fn()
    render(<NumberInput value={5} onChange={onChange} step={2} min={0} max={6} />)
    const input = screen.getByRole('textbox')

    fireEvent.keyDown(input, { key: 'ArrowUp' }) // 5 + 2 = 7 -> clamped to 6
    expect(onChange).toHaveBeenLastCalledWith(6)

    fireEvent.keyDown(input, { key: 'ArrowDown' }) // 5 - 2 = 3
    expect(onChange).toHaveBeenLastCalledWith(3)
  })

  it('commits on Enter', () => {
    const onChange = vi.fn()
    render(<NumberInput value={5} onChange={onChange} />)
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '8' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(8)
  })

  it('reflects external value changes', () => {
    const { rerender } = render(<NumberInput value={1} onChange={vi.fn()} />)
    expect(screen.getByRole('textbox')).toHaveValue('1')
    rerender(<NumberInput value={3.14159} onChange={vi.fn()} />)
    expect(screen.getByRole('textbox')).toHaveValue('3.14') // rounded to 2 decimals
  })

  it('disables the input', () => {
    render(<NumberInput value={5} onChange={vi.fn()} disabled />)
    expect(screen.getByRole('textbox')).toBeDisabled()
  })
})
