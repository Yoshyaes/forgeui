import { FC, useState } from 'react'
import { Plus, Trash2, Copy, ChevronDown, ChevronRight, Palette, Type, Maximize2 } from 'lucide-react'
import { useThemeStore, ColorToken, TypographyToken, SpacingToken, Theme } from '../../stores/themeStore'
import { ColorPicker, NumberInput } from './inputs'

type TabType = 'colors' | 'typography' | 'spacing'

export const ThemePanel: FC = () => {
  const {
    themes,
    activeThemeId,
    setActiveTheme,
    addTheme,
    deleteTheme,
    duplicateTheme,
    addColorToken,
    updateColorToken,
    deleteColorToken,
    addTypographyToken,
    updateTypographyToken,
    deleteTypographyToken,
    addSpacingToken,
    updateSpacingToken,
    deleteSpacingToken,
    getActiveTheme,
  } = useThemeStore()

  const [activeTab, setActiveTab] = useState<TabType>('colors')
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    primary: true,
    secondary: true,
    neutral: false,
    success: false,
    warning: false,
    error: false,
    custom: true,
  })

  const activeTheme = getActiveTheme()

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) => ({ ...prev, [category]: !prev[category] }))
  }

  const handleCreateTheme = () => {
    const newTheme: Theme = {
      id: `theme-${Date.now()}`,
      name: 'New Theme',
      colors: [],
      typography: [],
      spacing: [],
      borderRadius: [],
    }
    addTheme(newTheme)
    setActiveTheme(newTheme.id)
  }

  const handleAddColor = () => {
    if (!activeThemeId) return
    const newToken: ColorToken = {
      name: `color-${Date.now()}`,
      value: '#3b82f6',
      category: 'custom',
    }
    addColorToken(activeThemeId, newToken)
  }

  const handleAddTypography = () => {
    if (!activeThemeId) return
    const newToken: TypographyToken = {
      name: `text-${Date.now()}`,
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 400,
      lineHeight: 1.5,
      letterSpacing: 0,
    }
    addTypographyToken(activeThemeId, newToken)
  }

  const handleAddSpacing = () => {
    if (!activeThemeId) return
    const newToken: SpacingToken = {
      name: `space-${Date.now()}`,
      value: 16,
    }
    addSpacingToken(activeThemeId, newToken)
  }

  // Group colors by category
  const groupedColors = activeTheme?.colors.reduce((acc, color) => {
    if (!acc[color.category]) acc[color.category] = []
    acc[color.category].push(color)
    return acc
  }, {} as Record<string, ColorToken[]>) || {}

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="p-3 border-b border-neutral-800">
        <h2 className="text-sm font-medium text-neutral-300">Design Tokens</h2>
        <p className="text-xs text-neutral-500 mt-1">
          Manage your design system
        </p>
      </div>

      {/* Theme Selector */}
      <div className="p-3 border-b border-neutral-800">
        <label className="text-[10px] text-neutral-500 uppercase tracking-wide">
          Active Theme
        </label>
        <div className="flex gap-2 mt-1">
          <select
            value={activeThemeId || ''}
            onChange={(e) => setActiveTheme(e.target.value || null)}
            className="flex-1 bg-neutral-800 border border-neutral-700 rounded px-2 py-1.5 text-sm text-neutral-200 focus:outline-none focus:border-blue-500"
          >
            {themes.map((theme) => (
              <option key={theme.id} value={theme.id}>
                {theme.name}
              </option>
            ))}
          </select>
          <button
            onClick={handleCreateTheme}
            className="p-1.5 bg-neutral-800 border border-neutral-700 rounded hover:bg-neutral-700 text-neutral-400"
            title="Create new theme"
          >
            <Plus size={16} />
          </button>
          {activeThemeId && activeThemeId !== 'default' && (
            <>
              <button
                onClick={() => duplicateTheme(activeThemeId)}
                className="p-1.5 bg-neutral-800 border border-neutral-700 rounded hover:bg-neutral-700 text-neutral-400"
                title="Duplicate theme"
              >
                <Copy size={16} />
              </button>
              <button
                onClick={() => deleteTheme(activeThemeId)}
                className="p-1.5 bg-neutral-800 border border-neutral-700 rounded hover:bg-red-900/50 text-neutral-400 hover:text-red-400"
                title="Delete theme"
              >
                <Trash2 size={16} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-neutral-800">
        <button
          onClick={() => setActiveTab('colors')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs transition-colors ${
            activeTab === 'colors'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-neutral-500 hover:text-neutral-300'
          }`}
        >
          <Palette size={14} />
          Colors
        </button>
        <button
          onClick={() => setActiveTab('typography')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs transition-colors ${
            activeTab === 'typography'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-neutral-500 hover:text-neutral-300'
          }`}
        >
          <Type size={14} />
          Typography
        </button>
        <button
          onClick={() => setActiveTab('spacing')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs transition-colors ${
            activeTab === 'spacing'
              ? 'text-blue-400 border-b-2 border-blue-400'
              : 'text-neutral-500 hover:text-neutral-300'
          }`}
        >
          <Maximize2 size={14} />
          Spacing
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {!activeTheme ? (
          <div className="p-4 text-center text-neutral-500 text-sm">
            No theme selected
          </div>
        ) : (
          <>
            {/* Colors Tab */}
            {activeTab === 'colors' && (
              <div className="p-3">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-neutral-400">
                    {activeTheme.colors.length} colors
                  </span>
                  <button
                    onClick={handleAddColor}
                    className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                  >
                    <Plus size={14} />
                    Add Color
                  </button>
                </div>

                {Object.entries(groupedColors).map(([category, colors]) => (
                  <div key={category} className="mb-2">
                    <button
                      onClick={() => toggleCategory(category)}
                      className="flex items-center gap-1 w-full py-1 text-xs text-neutral-400 hover:text-neutral-200"
                    >
                      {expandedCategories[category] ? (
                        <ChevronDown size={14} />
                      ) : (
                        <ChevronRight size={14} />
                      )}
                      <span className="capitalize">{category}</span>
                      <span className="text-neutral-600 ml-1">({colors.length})</span>
                    </button>

                    {expandedCategories[category] && (
                      <div className="ml-4 mt-1 space-y-2">
                        {colors.map((color) => (
                          <div key={color.name} className="flex items-center gap-2">
                            <div
                              className="w-6 h-6 rounded border border-neutral-600 flex-shrink-0"
                              style={{ backgroundColor: color.value }}
                            />
                            <input
                              type="text"
                              value={color.name}
                              onChange={(e) =>
                                updateColorToken(activeThemeId!, color.name, {
                                  name: e.target.value,
                                })
                              }
                              className="flex-1 bg-transparent text-xs text-neutral-300 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={color.value}
                              onChange={(e) =>
                                updateColorToken(activeThemeId!, color.name, {
                                  value: e.target.value,
                                })
                              }
                              className="w-20 bg-neutral-800 border border-neutral-700 rounded px-1.5 py-0.5 text-xs text-neutral-300 uppercase"
                            />
                            <button
                              onClick={() => deleteColorToken(activeThemeId!, color.name)}
                              className="p-1 text-neutral-500 hover:text-red-400"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Typography Tab */}
            {activeTab === 'typography' && (
              <div className="p-3">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-neutral-400">
                    {activeTheme.typography.length} styles
                  </span>
                  <button
                    onClick={handleAddTypography}
                    className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                  >
                    <Plus size={14} />
                    Add Style
                  </button>
                </div>

                <div className="space-y-3">
                  {activeTheme.typography.map((token) => (
                    <div
                      key={token.name}
                      className="p-2 bg-neutral-800/50 rounded border border-neutral-700"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <input
                          type="text"
                          value={token.name}
                          onChange={(e) =>
                            updateTypographyToken(activeThemeId!, token.name, {
                              name: e.target.value,
                            })
                          }
                          className="bg-transparent text-sm text-neutral-200 font-medium focus:outline-none"
                        />
                        <button
                          onClick={() =>
                            deleteTypographyToken(activeThemeId!, token.name)
                          }
                          className="p-1 text-neutral-500 hover:text-red-400"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      <div
                        className="mb-2 text-neutral-300 truncate"
                        style={{
                          fontFamily: token.fontFamily,
                          fontSize: `${Math.min(token.fontSize, 24)}px`,
                          fontWeight: token.fontWeight,
                          lineHeight: token.lineHeight,
                        }}
                      >
                        The quick brown fox
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-neutral-500">Font</label>
                          <select
                            value={token.fontFamily}
                            onChange={(e) =>
                              updateTypographyToken(activeThemeId!, token.name, {
                                fontFamily: e.target.value,
                              })
                            }
                            className="w-full bg-neutral-700 border border-neutral-600 rounded px-1.5 py-1 text-neutral-200"
                          >
                            <option value="Inter">Inter</option>
                            <option value="Arial">Arial</option>
                            <option value="Helvetica">Helvetica</option>
                            <option value="Georgia">Georgia</option>
                            <option value="Roboto">Roboto</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-neutral-500">Size</label>
                          <input
                            type="number"
                            value={token.fontSize}
                            onChange={(e) =>
                              updateTypographyToken(activeThemeId!, token.name, {
                                fontSize: parseInt(e.target.value) || 16,
                              })
                            }
                            className="w-full bg-neutral-700 border border-neutral-600 rounded px-1.5 py-1 text-neutral-200"
                          />
                        </div>
                        <div>
                          <label className="text-neutral-500">Weight</label>
                          <select
                            value={token.fontWeight}
                            onChange={(e) =>
                              updateTypographyToken(activeThemeId!, token.name, {
                                fontWeight: parseInt(e.target.value),
                              })
                            }
                            className="w-full bg-neutral-700 border border-neutral-600 rounded px-1.5 py-1 text-neutral-200"
                          >
                            <option value={300}>Light</option>
                            <option value={400}>Regular</option>
                            <option value={500}>Medium</option>
                            <option value={600}>Semibold</option>
                            <option value={700}>Bold</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-neutral-500">Line Height</label>
                          <input
                            type="number"
                            step={0.1}
                            value={token.lineHeight}
                            onChange={(e) =>
                              updateTypographyToken(activeThemeId!, token.name, {
                                lineHeight: parseFloat(e.target.value) || 1.5,
                              })
                            }
                            className="w-full bg-neutral-700 border border-neutral-600 rounded px-1.5 py-1 text-neutral-200"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Spacing Tab */}
            {activeTab === 'spacing' && (
              <div className="p-3">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-neutral-400">
                    {activeTheme.spacing.length} spacing values
                  </span>
                  <button
                    onClick={handleAddSpacing}
                    className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                  >
                    <Plus size={14} />
                    Add Spacing
                  </button>
                </div>

                <div className="space-y-2">
                  {activeTheme.spacing.map((token) => (
                    <div
                      key={token.name}
                      className="flex items-center gap-2 p-2 bg-neutral-800/50 rounded"
                    >
                      <div
                        className="h-4 bg-blue-500/30 border border-blue-500 rounded"
                        style={{ width: `${Math.min(token.value, 96)}px` }}
                      />
                      <input
                        type="text"
                        value={token.name}
                        onChange={(e) =>
                          updateSpacingToken(activeThemeId!, token.name, {
                            name: e.target.value,
                          })
                        }
                        className="flex-1 bg-transparent text-xs text-neutral-300 focus:outline-none"
                      />
                      <input
                        type="number"
                        value={token.value}
                        onChange={(e) =>
                          updateSpacingToken(activeThemeId!, token.name, {
                            value: parseInt(e.target.value) || 0,
                          })
                        }
                        className="w-16 bg-neutral-700 border border-neutral-600 rounded px-1.5 py-0.5 text-xs text-neutral-200 text-right"
                      />
                      <span className="text-xs text-neutral-500">px</span>
                      <button
                        onClick={() => deleteSpacingToken(activeThemeId!, token.name)}
                        className="p-1 text-neutral-500 hover:text-red-400"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Border Radius */}
                <div className="mt-4 pt-4 border-t border-neutral-700">
                  <h4 className="text-xs text-neutral-400 mb-2">Border Radius</h4>
                  <div className="space-y-2">
                    {activeTheme.borderRadius.map((token) => (
                      <div
                        key={token.name}
                        className="flex items-center gap-2 p-2 bg-neutral-800/50 rounded"
                      >
                        <div
                          className="w-8 h-8 bg-blue-500/30 border border-blue-500"
                          style={{
                            borderRadius:
                              token.value === 9999 ? '50%' : `${token.value}px`,
                          }}
                        />
                        <span className="flex-1 text-xs text-neutral-300">
                          {token.name}
                        </span>
                        <span className="text-xs text-neutral-500">
                          {token.value === 9999 ? 'full' : `${token.value}px`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
