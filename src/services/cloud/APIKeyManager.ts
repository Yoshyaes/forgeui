import { app } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import * as crypto from 'crypto'

export interface APIKeys {
  openai?: string
  replicate?: string
  anthropic?: string
}

const ENCRYPTION_KEY = 'forgeui-secure-key-v1' // In production, use machine-specific key
const ALGORITHM = 'aes-256-gcm'

class APIKeyManager {
  private configPath: string
  private keys: APIKeys = {}

  constructor() {
    // Store in user data directory
    const userDataPath = app.getPath('userData')
    this.configPath = path.join(userDataPath, 'api-keys.enc')
    this.loadKeys()
  }

  private getEncryptionKey(): Buffer {
    // Create a deterministic key from the encryption key string
    return crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32)
  }

  private encrypt(text: string): string {
    const iv = crypto.randomBytes(16)
    const key = this.getEncryptionKey()
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv)

    let encrypted = cipher.update(text, 'utf8', 'hex')
    encrypted += cipher.final('hex')

    const authTag = cipher.getAuthTag()

    return JSON.stringify({
      iv: iv.toString('hex'),
      encrypted,
      authTag: authTag.toString('hex')
    })
  }

  private decrypt(encryptedData: string): string {
    try {
      const { iv, encrypted, authTag } = JSON.parse(encryptedData)
      const key = this.getEncryptionKey()
      const decipher = crypto.createDecipheriv(
        ALGORITHM,
        key,
        Buffer.from(iv, 'hex')
      )

      decipher.setAuthTag(Buffer.from(authTag, 'hex'))

      let decrypted = decipher.update(encrypted, 'hex', 'utf8')
      decrypted += decipher.final('utf8')

      return decrypted
    } catch {
      return '{}'
    }
  }

  private loadKeys(): void {
    try {
      if (fs.existsSync(this.configPath)) {
        const encryptedData = fs.readFileSync(this.configPath, 'utf8')
        const decrypted = this.decrypt(encryptedData)
        this.keys = JSON.parse(decrypted)
      }
    } catch (error) {
      console.error('Failed to load API keys:', error)
      this.keys = {}
    }
  }

  private saveKeys(): void {
    try {
      const encrypted = this.encrypt(JSON.stringify(this.keys))
      fs.writeFileSync(this.configPath, encrypted, 'utf8')
    } catch (error) {
      console.error('Failed to save API keys:', error)
    }
  }

  setKey(provider: keyof APIKeys, key: string): void {
    if (key.trim()) {
      this.keys[provider] = key.trim()
    } else {
      delete this.keys[provider]
    }
    this.saveKeys()
  }

  getKey(provider: keyof APIKeys): string | undefined {
    return this.keys[provider]
  }

  hasKey(provider: keyof APIKeys): boolean {
    return !!this.keys[provider]
  }

  getAllProviders(): { provider: keyof APIKeys; hasKey: boolean }[] {
    return [
      { provider: 'openai', hasKey: this.hasKey('openai') },
      { provider: 'replicate', hasKey: this.hasKey('replicate') },
      { provider: 'anthropic', hasKey: this.hasKey('anthropic') },
    ]
  }

  clearKey(provider: keyof APIKeys): void {
    delete this.keys[provider]
    this.saveKeys()
  }

  clearAllKeys(): void {
    this.keys = {}
    this.saveKeys()
  }
}

export const apiKeyManager = new APIKeyManager()
