import { FC, useState } from 'react'
import { Search, LayoutGrid, List } from 'lucide-react'
import { componentTemplates, categories, CategoryId, ComponentTemplate } from '../../data/components'
import { useCanvasStore } from '../../stores'
import { v4 as uuidv4 } from 'uuid'

interface ComponentCardProps {
  template: ComponentTemplate
  onAdd: () => void
  viewMode: 'grid' | 'list'
}

const ComponentCard: FC<ComponentCardProps> = ({ template, onAdd, viewMode }) => {
  if (viewMode === 'list') {
    return (
      <div
        onClick={onAdd}
        className="flex items-center gap-3 p-2 hover:bg-neutral-800 rounded cursor-pointer transition-colors"
      >
        <div
          className="w-8 h-8 rounded flex-shrink-0"
          style={{ backgroundColor: template.preview }}
        />
        <div className="flex-1 min-w-0">
          <p className="text-sm text-neutral-200 truncate">{template.name}</p>
          <p className="text-xs text-neutral-500 truncate">{template.description}</p>
        </div>
      </div>
    )
  }

  return (
    <div
      onClick={onAdd}
      className="p-2 bg-neutral-800 hover:bg-neutral-700 rounded-lg cursor-pointer transition-colors group"
    >
      <div
        className="w-full h-16 rounded mb-2 flex items-center justify-center"
        style={{ backgroundColor: template.preview + '33' }}
      >
        <div
          className="w-8 h-8 rounded"
          style={{ backgroundColor: template.preview }}
        />
      </div>
      <p className="text-xs text-neutral-200 text-center truncate">{template.name}</p>
    </div>
  )
}

export const ComponentLibrary: FC = () => {
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | 'all'>('all')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')

  const { addObject } = useCanvasStore()

  const filteredComponents = componentTemplates.filter(template => {
    const matchesSearch = template.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      template.description.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesCategory = selectedCategory === 'all' || template.category === selectedCategory
    return matchesSearch && matchesCategory
  })

  const addComponent = (template: ComponentTemplate) => {
    // Find a good position for the new component
    const baseX = 200 + Math.random() * 100
    const baseY = 200 + Math.random() * 100

    template.elements.forEach((element, index) => {
      addObject({
        ...element,
        id: uuidv4(),
        x: baseX + element.x,
        y: baseY + element.y,
        name: template.elements.length > 1 ? `${template.name} - ${element.name}` : template.name,
        visible: true,
        locked: false,
      })
    })
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Search and view toggle */}
      <div className="p-2 border-b border-neutral-700">
        <div className="flex items-center gap-2 mb-2">
          <div className="flex-1 relative">
            <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search components..."
              className="w-full bg-neutral-800 border border-neutral-700 rounded pl-8 pr-3 py-1.5 text-xs text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex items-center bg-neutral-800 rounded">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-l ${viewMode === 'grid' ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-white'}`}
            >
              <LayoutGrid size={14} />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-r ${viewMode === 'list' ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-white'}`}
            >
              <List size={14} />
            </button>
          </div>
        </div>

        {/* Category filter */}
        <div className="flex flex-wrap gap-1">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-2 py-1 text-xs rounded transition-colors ${
              selectedCategory === 'all'
                ? 'bg-blue-600 text-white'
                : 'bg-neutral-800 text-neutral-400 hover:text-white'
            }`}
          >
            All
          </button>
          {categories.map(category => (
            <button
              key={category.id}
              onClick={() => setSelectedCategory(category.id)}
              className={`px-2 py-1 text-xs rounded transition-colors ${
                selectedCategory === category.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>
      </div>

      {/* Component list */}
      <div className="flex-1 overflow-y-auto p-2">
        {filteredComponents.length === 0 ? (
          <div className="text-neutral-500 text-sm text-center py-8">
            No components found
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-2">
            {filteredComponents.map(template => (
              <ComponentCard
                key={template.id}
                template={template}
                onAdd={() => addComponent(template)}
                viewMode={viewMode}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-1">
            {filteredComponents.map(template => (
              <ComponentCard
                key={template.id}
                template={template}
                onAdd={() => addComponent(template)}
                viewMode={viewMode}
              />
            ))}
          </div>
        )}
      </div>

      {/* Info */}
      <div className="p-2 border-t border-neutral-700 text-xs text-neutral-500 text-center">
        Click to add component to canvas
      </div>
    </div>
  )
}
