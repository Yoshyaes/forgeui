import { FC, useState, useRef } from 'react'
import {
  Image,
  Smile,
  Type,
  Search,
  Plus,
  Trash2,
  FolderPlus,
  Grid,
  List,
  Upload,
  ChevronRight,
  Folder,
  X,
} from 'lucide-react'
import {
  useAssetStore,
  Asset,
  AssetType,
  AssetFolder,
  iconLibraries,
} from '../../stores/assetStore'
import { useCanvasStore } from '../../stores'

type ViewMode = 'grid' | 'list'
type AssetTab = 'images' | 'icons' | 'fonts'

export const AssetManager: FC = () => {
  const {
    assets,
    folders,
    selectedAssetIds,
    activeFolder,
    searchQuery,
    filterType,
    addAsset,
    deleteAsset,
    bulkDeleteAssets,
    addFolder,
    deleteFolder,
    setSelectedAssets,
    setActiveFolder,
    setSearchQuery,
    setFilterType,
    getFilteredAssets,
    getRootFolders,
    getChildFolders,
  } = useAssetStore()

  const { addObject } = useCanvasStore()

  const [activeTab, setActiveTab] = useState<AssetTab>('images')
  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [showNewFolderInput, setShowNewFolderInput] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [iconSearchQuery, setIconSearchQuery] = useState('')

  const fileInputRef = useRef<HTMLInputElement>(null)

  const filteredAssets = getFilteredAssets()
  const rootFolders = getRootFolders()

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return

    for (const file of Array.from(files)) {
      const isImage = file.type.startsWith('image/')
      const isFont = file.name.endsWith('.ttf') || file.name.endsWith('.otf') || file.name.endsWith('.woff') || file.name.endsWith('.woff2')

      if (!isImage && !isFont) continue

      const reader = new FileReader()
      reader.onload = (event) => {
        const dataUrl = event.target?.result as string

        const asset: Asset = {
          id: crypto.randomUUID(),
          name: file.name.replace(/\.[^/.]+$/, ''), // Remove extension
          type: isImage ? 'image' : 'font',
          url: dataUrl,
          tags: [],
          folder: activeFolder || undefined,
          createdAt: Date.now(),
          size: file.size,
        }

        // Get image dimensions if it's an image
        if (isImage) {
          const img = new window.Image()
          img.onload = () => {
            asset.dimensions = { width: img.width, height: img.height }
            asset.thumbnail = dataUrl
            addAsset(asset)
          }
          img.src = dataUrl
        } else {
          addAsset(asset)
        }
      }
      reader.readAsDataURL(file)
    }

    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleCreateFolder = () => {
    if (!newFolderName.trim()) return

    const folder: AssetFolder = {
      id: crypto.randomUUID(),
      name: newFolderName.trim(),
      parentId: activeFolder || undefined,
    }
    addFolder(folder)
    setNewFolderName('')
    setShowNewFolderInput(false)
  }

  const handleAssetClick = (asset: Asset, multiSelect: boolean) => {
    if (multiSelect) {
      if (selectedAssetIds.includes(asset.id)) {
        setSelectedAssets(selectedAssetIds.filter((id) => id !== asset.id))
      } else {
        setSelectedAssets([...selectedAssetIds, asset.id])
      }
    } else {
      setSelectedAssets([asset.id])
    }
  }

  const handleAssetDoubleClick = (asset: Asset) => {
    if (asset.type === 'image') {
      // Add image to canvas
      addObject({
        id: crypto.randomUUID(),
        type: 'image',
        name: asset.name,
        x: 100,
        y: 100,
        width: asset.dimensions?.width || 200,
        height: asset.dimensions?.height || 200,
        rotation: 0,
        fill: 'transparent',
        stroke: 'transparent',
        strokeWidth: 0,
        opacity: 1,
        visible: true,
        locked: false,
        zIndex: 0,
        src: asset.url,
      })
    }
  }

  const handleIconClick = (iconSvg: string, iconName: string) => {
    // Create icon as SVG on canvas (simplified - would need SVG support in canvas)
    const svgDataUrl = `data:image/svg+xml,${encodeURIComponent(iconSvg)}`

    addObject({
      id: crypto.randomUUID(),
      type: 'image',
      name: iconName,
      x: 100,
      y: 100,
      width: 24,
      height: 24,
      rotation: 0,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      zIndex: 0,
      src: svgDataUrl,
    })
  }

  const handleDeleteSelected = () => {
    if (selectedAssetIds.length > 0) {
      bulkDeleteAssets(selectedAssetIds)
    }
  }

  const filteredIcons = iconLibraries[0].icons.filter(
    (icon) =>
      icon.name.toLowerCase().includes(iconSearchQuery.toLowerCase()) ||
      icon.tags.some((t) => t.toLowerCase().includes(iconSearchQuery.toLowerCase()))
  )

  const tabs = [
    { id: 'images' as AssetTab, icon: Image, label: 'Images' },
    { id: 'icons' as AssetTab, icon: Smile, label: 'Icons' },
    { id: 'fonts' as AssetTab, icon: Type, label: 'Fonts' },
  ]

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="p-3 border-b border-neutral-800">
        <h2 className="text-sm font-medium text-neutral-300">Asset Manager</h2>
        <p className="text-xs text-neutral-500 mt-1">Images, icons, and fonts</p>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-neutral-800">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs transition-colors ${
              activeTab === tab.id
                ? 'text-blue-400 border-b-2 border-blue-400'
                : 'text-neutral-500 hover:text-neutral-300'
            }`}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === 'images' && (
          <>
            {/* Toolbar */}
            <div className="p-2 border-b border-neutral-800 flex items-center gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 px-2 py-1 text-xs bg-blue-600 hover:bg-blue-500 rounded text-white"
              >
                <Upload size={12} />
                Upload
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />

              <button
                onClick={() => setShowNewFolderInput(true)}
                className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400"
                title="New folder"
              >
                <FolderPlus size={14} />
              </button>

              {selectedAssetIds.length > 0 && (
                <button
                  onClick={handleDeleteSelected}
                  className="p-1.5 hover:bg-red-900/50 rounded text-neutral-400 hover:text-red-400"
                  title="Delete selected"
                >
                  <Trash2 size={14} />
                </button>
              )}

              <div className="flex-1" />

              <div className="flex border border-neutral-700 rounded overflow-hidden">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 ${viewMode === 'grid' ? 'bg-neutral-700' : 'hover:bg-neutral-800'}`}
                >
                  <Grid size={14} />
                </button>
                <button
                  onClick={() => setViewMode('list')}
                  className={`p-1.5 ${viewMode === 'list' ? 'bg-neutral-700' : 'hover:bg-neutral-800'}`}
                >
                  <List size={14} />
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="p-2 border-b border-neutral-800">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search images..."
                  className="w-full bg-neutral-800 border border-neutral-700 rounded pl-8 pr-2 py-1.5 text-xs text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* New Folder Input */}
            {showNewFolderInput && (
              <div className="p-2 border-b border-neutral-800 flex gap-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name..."
                  className="flex-1 bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-xs text-neutral-200 placeholder-neutral-500"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateFolder()
                    if (e.key === 'Escape') setShowNewFolderInput(false)
                  }}
                />
                <button
                  onClick={handleCreateFolder}
                  className="px-2 py-1 text-xs bg-blue-600 hover:bg-blue-500 rounded text-white"
                >
                  Create
                </button>
                <button
                  onClick={() => setShowNewFolderInput(false)}
                  className="p-1 text-neutral-400 hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Breadcrumb */}
            {activeFolder && (
              <div className="px-2 py-1.5 border-b border-neutral-800 flex items-center gap-1 text-xs">
                <button
                  onClick={() => setActiveFolder(null)}
                  className="text-neutral-400 hover:text-white"
                >
                  Root
                </button>
                <ChevronRight size={12} className="text-neutral-600" />
                <span className="text-neutral-200">
                  {folders.get(activeFolder)?.name || 'Unknown'}
                </span>
              </div>
            )}

            {/* Folder List */}
            {!activeFolder && rootFolders.length > 0 && (
              <div className="p-2 border-b border-neutral-800">
                <div className="grid grid-cols-3 gap-2">
                  {rootFolders.map((folder) => (
                    <button
                      key={folder.id}
                      onClick={() => setActiveFolder(folder.id)}
                      className="flex flex-col items-center gap-1 p-2 rounded hover:bg-neutral-800 text-neutral-300"
                    >
                      <Folder size={24} className="text-yellow-500" />
                      <span className="text-xs truncate w-full text-center">
                        {folder.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Asset Grid/List */}
            <div className="flex-1 overflow-y-auto p-2">
              {filteredAssets.length === 0 ? (
                <div className="text-center py-8">
                  <Image size={32} className="mx-auto text-neutral-600 mb-2" />
                  <p className="text-sm text-neutral-500">No images yet</p>
                  <p className="text-xs text-neutral-600 mt-1">
                    Click Upload to add images
                  </p>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-3 gap-2">
                  {filteredAssets
                    .filter((a) => a.type === 'image')
                    .map((asset) => (
                      <div
                        key={asset.id}
                        onClick={(e) => handleAssetClick(asset, e.ctrlKey || e.metaKey)}
                        onDoubleClick={() => handleAssetDoubleClick(asset)}
                        className={`aspect-square rounded border overflow-hidden cursor-pointer ${
                          selectedAssetIds.includes(asset.id)
                            ? 'border-blue-500 ring-1 ring-blue-500'
                            : 'border-neutral-700 hover:border-neutral-500'
                        }`}
                      >
                        <img
                          src={asset.thumbnail || asset.url}
                          alt={asset.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredAssets
                    .filter((a) => a.type === 'image')
                    .map((asset) => (
                      <div
                        key={asset.id}
                        onClick={(e) => handleAssetClick(asset, e.ctrlKey || e.metaKey)}
                        onDoubleClick={() => handleAssetDoubleClick(asset)}
                        className={`flex items-center gap-2 p-2 rounded cursor-pointer ${
                          selectedAssetIds.includes(asset.id)
                            ? 'bg-blue-600 text-white'
                            : 'hover:bg-neutral-800 text-neutral-300'
                        }`}
                      >
                        <div className="w-10 h-10 rounded overflow-hidden flex-shrink-0">
                          <img
                            src={asset.thumbnail || asset.url}
                            alt={asset.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm truncate">{asset.name}</p>
                          {asset.dimensions && (
                            <p className="text-xs opacity-60">
                              {asset.dimensions.width} x {asset.dimensions.height}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'icons' && (
          <>
            {/* Icon Search */}
            <div className="p-2 border-b border-neutral-800">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500"
                />
                <input
                  type="text"
                  value={iconSearchQuery}
                  onChange={(e) => setIconSearchQuery(e.target.value)}
                  placeholder="Search icons..."
                  className="w-full bg-neutral-800 border border-neutral-700 rounded pl-8 pr-2 py-1.5 text-xs text-neutral-200 placeholder-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Icon Grid */}
            <div className="flex-1 overflow-y-auto p-2">
              <div className="grid grid-cols-5 gap-1">
                {filteredIcons.map((icon) => (
                  <button
                    key={icon.name}
                    onClick={() => handleIconClick(icon.svg, icon.name)}
                    className="aspect-square flex items-center justify-center p-2 rounded hover:bg-neutral-700 text-neutral-300"
                    title={icon.name}
                  >
                    <div
                      dangerouslySetInnerHTML={{ __html: icon.svg }}
                      className="w-5 h-5"
                    />
                  </button>
                ))}
              </div>
              {filteredIcons.length === 0 && (
                <div className="text-center py-8">
                  <p className="text-sm text-neutral-500">No icons found</p>
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'fonts' && (
          <>
            {/* Font Upload */}
            <div className="p-2 border-b border-neutral-800">
              <button
                onClick={() => {
                  const input = document.createElement('input')
                  input.type = 'file'
                  input.accept = '.ttf,.otf,.woff,.woff2'
                  input.multiple = true
                  input.onchange = (e) =>
                    handleFileUpload(e as unknown as React.ChangeEvent<HTMLInputElement>)
                  input.click()
                }}
                className="w-full flex items-center justify-center gap-1 px-2 py-2 text-xs bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-neutral-300"
              >
                <Upload size={12} />
                Upload Fonts
              </button>
            </div>

            {/* Font List */}
            <div className="flex-1 overflow-y-auto p-2">
              {filteredAssets.filter((a) => a.type === 'font').length === 0 ? (
                <div className="text-center py-8">
                  <Type size={32} className="mx-auto text-neutral-600 mb-2" />
                  <p className="text-sm text-neutral-500">No fonts yet</p>
                  <p className="text-xs text-neutral-600 mt-1">
                    Upload .ttf, .otf, or .woff files
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredAssets
                    .filter((a) => a.type === 'font')
                    .map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center gap-2 p-2 bg-neutral-800/50 rounded"
                      >
                        <Type size={16} className="text-neutral-400" />
                        <span className="flex-1 text-sm text-neutral-300">{asset.name}</span>
                        <button
                          onClick={() => deleteAsset(asset.id)}
                          className="p-1 text-neutral-500 hover:text-red-400"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
