import { FC, useState, useEffect } from 'react'
import { Key, Check, X, Loader2, Eye, EyeOff, AlertCircle, ExternalLink } from 'lucide-react'

interface ProviderStatus {
  provider: string
  hasKey: boolean
  connected: boolean
  checking: boolean
  error?: string
}

const providerInfo: Record<string, { name: string; description: string; docsUrl: string; placeholder: string }> = {
  openai: {
    name: 'OpenAI',
    description: 'DALL-E 3 for high-quality images, GPT-4 Vision for code generation',
    docsUrl: 'https://platform.openai.com/api-keys',
    placeholder: 'sk-...',
  },
  replicate: {
    name: 'Replicate',
    description: 'Cost-effective image generation with SDXL, Flux, and more',
    docsUrl: 'https://replicate.com/account/api-tokens',
    placeholder: 'r8_...',
  },
  anthropic: {
    name: 'Anthropic',
    description: 'Claude for advanced code generation from designs',
    docsUrl: 'https://console.anthropic.com/',
    placeholder: 'sk-ant-...',
  },
}

// Default providers to show even if API call fails
const defaultProviders: ProviderStatus[] = [
  { provider: 'openai', hasKey: false, connected: false, checking: false },
  { provider: 'replicate', hasKey: false, connected: false, checking: false },
  { provider: 'anthropic', hasKey: false, connected: false, checking: false },
]

export const AIProvidersPanel: FC = () => {
  const [providers, setProviders] = useState<ProviderStatus[]>(defaultProviders)
  const [loading, setLoading] = useState(true)
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({})
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState<Record<string, boolean>>({})

  useEffect(() => {
    loadProviders()
  }, [])

  const loadProviders = async () => {
    try {
      const providerList = await window.forgeAPI?.cloud?.getProviders()
      if (providerList && providerList.length > 0) {
        setProviders(providerList.map(p => ({
          provider: p.provider,
          hasKey: p.hasKey,
          connected: false,
          checking: false,
        })))
      }
      // If providerList is empty or undefined, keep default providers
    } catch (error) {
      console.error('Failed to load providers:', error)
      // Keep default providers on error
    } finally {
      setLoading(false)
    }
  }

  const checkConnection = async (provider: string) => {
    setProviders(prev => prev.map(p =>
      p.provider === provider ? { ...p, checking: true } : p
    ))

    try {
      const connections = await window.forgeAPI?.cloud.checkConnections()
      if (connections && connections[provider]) {
        setProviders(prev => prev.map(p =>
          p.provider === provider
            ? { ...p, connected: connections[provider].connected, error: connections[provider].error, checking: false }
            : p
        ))
      }
    } catch (error) {
      setProviders(prev => prev.map(p =>
        p.provider === provider
          ? { ...p, connected: false, error: 'Connection check failed', checking: false }
          : p
      ))
    }
  }

  const saveApiKey = async (provider: string) => {
    const key = apiKeys[provider]
    if (!key?.trim()) return

    setSaving(prev => ({ ...prev, [provider]: true }))

    try {
      await window.forgeAPI?.cloud.setApiKey(provider, key.trim())
      setProviders(prev => prev.map(p =>
        p.provider === provider ? { ...p, hasKey: true } : p
      ))
      setApiKeys(prev => ({ ...prev, [provider]: '' }))
      // Check connection after saving
      await checkConnection(provider)
    } catch (error) {
      console.error('Failed to save API key:', error)
    } finally {
      setSaving(prev => ({ ...prev, [provider]: false }))
    }
  }

  const toggleShowKey = (provider: string) => {
    setShowKeys(prev => ({ ...prev, [provider]: !prev[provider] }))
  }

  return (
    <div className="p-3 space-y-4">
      <div className="flex items-center gap-2 mb-4">
        <Key size={16} className="text-purple-400" />
        <h2 className="text-sm font-medium text-neutral-200">AI Providers</h2>
        {loading && <Loader2 size={12} className="animate-spin text-neutral-500" />}
      </div>

      <p className="text-xs text-neutral-500 mb-4">
        Configure API keys for cloud AI services. Keys are stored locally and encrypted.
      </p>

      {providers.map(provider => {
        const info = providerInfo[provider.provider]
        if (!info) return null

        return (
          <div
            key={provider.provider}
            className="p-3 rounded-lg border bg-neutral-800/50 border-neutral-700"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-neutral-200">{info.name}</span>
                {provider.hasKey && (
                  <span className={`flex items-center gap-1 text-xs px-1.5 py-0.5 rounded ${
                    provider.connected
                      ? 'bg-green-900/50 text-green-400'
                      : provider.error
                        ? 'bg-red-900/50 text-red-400'
                        : 'bg-yellow-900/50 text-yellow-400'
                  }`}>
                    {provider.checking ? (
                      <Loader2 size={10} className="animate-spin" />
                    ) : provider.connected ? (
                      <Check size={10} />
                    ) : provider.error ? (
                      <X size={10} />
                    ) : (
                      <AlertCircle size={10} />
                    )}
                    {provider.checking ? 'Checking...' : provider.connected ? 'Connected' : provider.error ? 'Error' : 'Key Set'}
                  </span>
                )}
              </div>
              <a
                href={info.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
              >
                Get API Key <ExternalLink size={10} />
              </a>
            </div>

            <p className="text-xs text-neutral-500 mb-3">{info.description}</p>

            <div className="flex gap-2">
              <div className="flex-1 relative">
                <input
                  type={showKeys[provider.provider] ? 'text' : 'password'}
                  value={apiKeys[provider.provider] || ''}
                  onChange={(e) => setApiKeys(prev => ({ ...prev, [provider.provider]: e.target.value }))}
                  placeholder={provider.hasKey ? '••••••••••••••••' : info.placeholder}
                  className="w-full bg-neutral-900 border border-neutral-600 rounded px-3 py-1.5 text-xs text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-purple-500 pr-8"
                />
                <button
                  onClick={() => toggleShowKey(provider.provider)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300"
                >
                  {showKeys[provider.provider] ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <button
                onClick={() => saveApiKey(provider.provider)}
                disabled={!apiKeys[provider.provider]?.trim() || saving[provider.provider]}
                className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:bg-neutral-700 disabled:text-neutral-500 rounded text-xs text-white font-medium transition-colors flex items-center gap-1"
              >
                {saving[provider.provider] ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  'Save'
                )}
              </button>
            </div>

            {provider.hasKey && (
              <button
                onClick={() => checkConnection(provider.provider)}
                disabled={provider.checking}
                className="mt-2 text-xs text-neutral-400 hover:text-neutral-200"
              >
                Test connection
              </button>
            )}

            {provider.error && (
              <p className="mt-2 text-xs text-red-400">{provider.error}</p>
            )}
          </div>
        )
      })}

      <div className="mt-4 p-3 bg-blue-900/20 border border-blue-800/50 rounded-lg">
        <h4 className="text-xs font-medium text-blue-300 mb-1">Cost-Effective Tips</h4>
        <ul className="text-xs text-blue-200/70 space-y-1">
          <li>- Use Replicate (~$0.004/image) for iterations, OpenAI (~$0.04/image) for final quality</li>
          <li>- Local ComfyUI is always free for unlimited generations</li>
          <li>- Pipeline estimates show cost before generation</li>
        </ul>
      </div>
    </div>
  )
}
