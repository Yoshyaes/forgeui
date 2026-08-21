import { FC, useEffect, useState } from 'react'
import { BarChart3, DollarSign, Image, Sparkles, TrendingUp, Loader2, RefreshCw } from 'lucide-react'
import { useGalleryStore } from '../../stores'
import type { GeneratedImageSummary } from '../../types/global'

interface UsageByDate {
  date: string
  count: number
  cost: number
}

interface ProviderStats {
  provider: string
  count: number
  cost: number
  label: string
}

const providerInfo: Record<string, { label: string; costPerImage: number }> = {
  comfyui: { label: 'ComfyUI (Local)', costPerImage: 0 },
  openai: { label: 'OpenAI DALL-E', costPerImage: 0.04 },
  replicate: { label: 'Replicate SDXL', costPerImage: 0.004 },
}

export const UsagePanel: FC = () => {
  const { stats, images, loadStats, loadImages } = useGalleryStore()
  const [isLoading, setIsLoading] = useState(false)
  const [usageByDate, setUsageByDate] = useState<UsageByDate[]>([])
  const [providerStats, setProviderStats] = useState<ProviderStats[]>([])

  const loadData = async () => {
    setIsLoading(true)
    try {
      await loadStats()
      await loadImages()
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Calculate usage by date from images
  useEffect(() => {
    if (images.length === 0) return

    // Group by date (last 7 days)
    const dateMap = new Map<string, { count: number; cost: number }>()
    const now = new Date()

    // Initialize last 7 days
    for (let i = 6; i >= 0; i--) {
      const date = new Date(now)
      date.setDate(date.getDate() - i)
      const dateStr = date.toISOString().split('T')[0]
      dateMap.set(dateStr, { count: 0, cost: 0 })
    }

    // Count images per date
    images.forEach((img: GeneratedImageSummary) => {
      const dateStr = img.timestamp.split('T')[0]
      if (dateMap.has(dateStr)) {
        const entry = dateMap.get(dateStr)!
        entry.count++
        entry.cost += providerInfo[img.provider]?.costPerImage || 0
      }
    })

    const usage = Array.from(dateMap.entries()).map(([date, data]) => ({
      date,
      count: data.count,
      cost: data.cost,
    }))

    setUsageByDate(usage)
  }, [images])

  // Calculate provider stats
  useEffect(() => {
    if (!stats) return

    const providerList: ProviderStats[] = Object.entries(stats.byProvider || {}).map(([provider, count]) => ({
      provider,
      count: count as number,
      cost: (count as number) * (providerInfo[provider]?.costPerImage || 0),
      label: providerInfo[provider]?.label || provider,
    }))

    // Sort by count descending
    providerList.sort((a, b) => b.count - a.count)
    setProviderStats(providerList)
  }, [stats])

  const formatCost = (cost: number) => {
    if (cost === 0) return 'Free'
    return `$${cost.toFixed(4)}`
  }

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  }

  const maxCount = Math.max(...usageByDate.map(d => d.count), 1)

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-3 border-b border-neutral-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 size={14} className="text-blue-400" />
          <span className="text-xs text-neutral-300">Usage & Costs</span>
        </div>
        <button
          onClick={loadData}
          disabled={isLoading}
          className="p-1 text-neutral-400 hover:text-white rounded transition-colors disabled:opacity-50"
          title="Refresh"
        >
          <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {isLoading && !stats ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="w-6 h-6 animate-spin text-neutral-500" />
          </div>
        ) : (
          <div className="p-3 space-y-4">
            {/* Summary Cards */}
            <div className="grid grid-cols-2 gap-2">
              <div className="p-3 bg-neutral-800 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <Image size={12} className="text-purple-400" />
                  <span className="text-xs text-neutral-500">Total Generations</span>
                </div>
                <div className="text-xl font-semibold text-white">
                  {stats?.total || 0}
                </div>
              </div>

              <div className="p-3 bg-neutral-800 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <DollarSign size={12} className="text-green-400" />
                  <span className="text-xs text-neutral-500">Total Cost</span>
                </div>
                <div className="text-xl font-semibold text-white">
                  {formatCost(stats?.totalCost || 0)}
                </div>
              </div>

              <div className="p-3 bg-neutral-800 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles size={12} className="text-amber-400" />
                  <span className="text-xs text-neutral-500">Favorites</span>
                </div>
                <div className="text-xl font-semibold text-white">
                  {stats?.favorites || 0}
                </div>
              </div>

              <div className="p-3 bg-neutral-800 rounded-lg">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp size={12} className="text-blue-400" />
                  <span className="text-xs text-neutral-500">Avg Cost</span>
                </div>
                <div className="text-xl font-semibold text-white">
                  {stats && stats.total > 0
                    ? formatCost((stats.totalCost || 0) / stats.total)
                    : '$0.00'}
                </div>
              </div>
            </div>

            {/* Usage by Provider */}
            <div>
              <h3 className="text-xs font-medium text-neutral-400 mb-2">Usage by Provider</h3>
              <div className="space-y-2">
                {providerStats.length > 0 ? (
                  providerStats.map(({ provider, count, cost, label }) => {
                    const percentage = stats?.total ? (count / stats.total) * 100 : 0
                    return (
                      <div key={provider} className="p-2 bg-neutral-800 rounded">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs text-neutral-300">{label}</span>
                          <span className="text-xs text-neutral-500">
                            {count} ({percentage.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-neutral-700 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                provider === 'comfyui'
                                  ? 'bg-green-500'
                                  : provider === 'openai'
                                  ? 'bg-purple-500'
                                  : 'bg-blue-500'
                              }`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                          <span className="text-xs text-neutral-500 w-16 text-right">
                            {formatCost(cost)}
                          </span>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="text-xs text-neutral-500 text-center py-4">
                    No generation data yet
                  </div>
                )}
              </div>
            </div>

            {/* Usage by Mode */}
            {stats?.byMode && Object.keys(stats.byMode).length > 0 && (
              <div>
                <h3 className="text-xs font-medium text-neutral-400 mb-2">Usage by Mode</h3>
                <div className="space-y-2">
                  {Object.entries(stats.byMode).map(([mode, count]) => {
                    const percentage = stats.total ? ((count as number) / stats.total) * 100 : 0
                    return (
                      <div key={mode} className="p-2 bg-neutral-800 rounded">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs text-neutral-300 capitalize">
                            {mode.replace('-', ' ')}
                          </span>
                          <span className="text-xs text-neutral-500">
                            {count as number} ({percentage.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="h-1.5 bg-neutral-700 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              mode === 'ui-design' ? 'bg-blue-500' : 'bg-pink-500'
                            }`}
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Recent Activity Chart (Last 7 Days) */}
            <div>
              <h3 className="text-xs font-medium text-neutral-400 mb-2">Last 7 Days</h3>
              <div className="p-3 bg-neutral-800 rounded">
                <div className="flex items-end justify-between h-24 gap-1">
                  {usageByDate.map(({ date, count, cost }) => (
                    <div
                      key={date}
                      className="flex-1 flex flex-col items-center gap-1"
                      title={`${formatDate(date)}: ${count} generations, ${formatCost(cost)}`}
                    >
                      <div className="w-full flex flex-col items-center">
                        <span className="text-[10px] text-neutral-500 mb-1">
                          {count > 0 ? count : ''}
                        </span>
                        <div
                          className="w-full bg-blue-500 rounded-t transition-all hover:bg-blue-400"
                          style={{
                            height: `${Math.max((count / maxCount) * 60, count > 0 ? 4 : 0)}px`,
                            minHeight: count > 0 ? '4px' : '0px',
                          }}
                        />
                      </div>
                      <span className="text-[10px] text-neutral-500">
                        {new Date(date).toLocaleDateString('en-US', { weekday: 'narrow' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Cost Breakdown */}
            <div>
              <h3 className="text-xs font-medium text-neutral-400 mb-2">Cost Breakdown</h3>
              <div className="p-3 bg-neutral-800 rounded space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">Local (ComfyUI)</span>
                  <span className="text-green-400">Free</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">OpenAI DALL-E 3</span>
                  <span className="text-neutral-300">$0.04 / image</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">Replicate SDXL</span>
                  <span className="text-neutral-300">$0.004 / image</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">Vision Analysis</span>
                  <span className="text-neutral-300">~$0.02 / call</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">Component Extraction</span>
                  <span className="text-neutral-300">~$0.03 / call</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">Code Generation</span>
                  <span className="text-neutral-300">~$0.025-0.03 / call</span>
                </div>
              </div>
            </div>

            {/* Tips */}
            <div className="p-3 bg-neutral-800/50 rounded border border-neutral-700">
              <h4 className="text-xs font-medium text-neutral-300 mb-2">Cost-Saving Tips</h4>
              <ul className="text-xs text-neutral-500 space-y-1">
                <li>- Use ComfyUI for unlimited free local generation</li>
                <li>- Replicate is 10x cheaper than OpenAI for images</li>
                <li>- Only enable analysis/extraction when needed</li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default UsagePanel
