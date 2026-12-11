/**
 * Studio prompt compiler — turns (prompt, style, mode, model family) into the exact
 * positive/negative strings sent to the model.
 *
 * Guarantees:
 *  - 'literal' with no style returns the user's prompt and negative EXACTLY as typed.
 *  - 'literal' with a style adds only that style's own affixes around the untouched prompt.
 *  - Nothing is hidden: whatever this returns is what the engine sends and shows in the UI.
 *  - flux ignores negative prompts, so its negative is always ''.
 *
 * 'enhanced' is a deterministic, model-aware rewrite. All per-family behaviour lives in
 * STUDIO_FAMILY_RULES and SUBJECT_RULES below — tune those tables, not the code.
 *
 * 'magic' is two steps owned by the engine: `await expandPromptWithLLM(...)`, then pass the
 * result through `compileStudioPrompt` as 'enhanced' (fall back to the raw prompt on null).
 *
 * The compile path is pure and renderer-safe. Only `expandPromptWithLLM` touches the
 * network, and it loads the Ollama service lazily.
 */
import type {
  CompileStudioPrompt,
  ExpandPromptWithLLM,
  GetStylePreferredFamily,
  StudioModelFamily,
  StudioPromptOutput,
} from '../../shared/studio'
import { analyzePrompt } from './PromptEnhancer'
import { getStudioStyle, STUDIO_ASPECT_RATIOS } from './StudioStyles'
import type { StudioStyle, StudioStyleFamilyPrompt, StudioStyleMedium } from './StudioStyles'

export { STUDIO_ASPECT_RATIOS }
export type { StudioAspectRatio } from './StudioStyles'

// ---------------------------------------------------------------------------
// Tunable tables
// ---------------------------------------------------------------------------

/** How a family wants its prompt written. */
export type StudioPromptFormat = 'natural' | 'phrases' | 'booru'
export type StudioSubjectMedium = StudioStyleMedium | 'general'

export interface StudioFamilyRules {
  /** natural = sentences (flux); phrases = comma-separated descriptions (sdxl); booru = danbooru tags. */
  format: StudioPromptFormat
  usesNegative: boolean
  /** Terms placed before everything else (illustrious quality tags). */
  qualityPrefix: string[]
  /** Terms placed last, by medium. Missing medium = none. */
  qualitySuffix: Partial<Record<StudioSubjectMedium, string[]>>
  /** Default negative terms for every enhanced prompt. */
  baseNegative: string[]
  /** Extra default negatives by medium (only what the medium itself implies). */
  mediumNegative: Partial<Record<StudioSubjectMedium, string[]>>
  /** Remove booru/SD-era quality spam the family does not benefit from. */
  stripQualitySpam: boolean
  /** Cap on automatically added negative terms (user's own negatives are never dropped). */
  maxAutoNegativeTerms: number
}

export const STUDIO_FAMILY_RULES: Record<StudioModelFamily, StudioFamilyRules> = {
  // FLUX.1 dev: T5-encoded natural language. No negative. Quality tags do nothing or harm.
  flux: {
    format: 'natural',
    usesNegative: false,
    qualityPrefix: [],
    qualitySuffix: {},
    baseNegative: [],
    mediumNegative: {},
    stripQualitySpam: true,
    maxAutoNegativeTerms: 0,
  },
  // SDXL photoreal checkpoint: descriptive phrases, camera/lighting terms, real negative.
  sdxl: {
    format: 'phrases',
    usesNegative: true,
    qualityPrefix: [],
    qualitySuffix: {
      photo: ['sharp focus', 'highly detailed'],
      art: ['highly detailed'],
      anime: ['highly detailed'],
      '3d': ['highly detailed'],
      general: ['highly detailed'],
    },
    baseNegative: ['low quality', 'worst quality', 'blurry', 'jpeg artifacts', 'watermark', 'signature', 'text', 'deformed'],
    mediumNegative: { photo: ['cartoon', 'illustration', 'painting', '3d render'] },
    stripQualitySpam: false,
    maxAutoNegativeTerms: 40,
  },
  // Illustrious XL: danbooru tags, quality tags up front, leans hard on the negative.
  illustrious: {
    format: 'booru',
    usesNegative: true,
    qualityPrefix: ['masterpiece', 'best quality', 'absurdres'],
    qualitySuffix: {},
    baseNegative: ['worst quality', 'low quality', 'lowres', 'jpeg artifacts', 'signature', 'watermark', 'username', 'text', 'blurry'],
    mediumNegative: {},
    stripQualitySpam: false,
    maxAutoNegativeTerms: 40,
  },
  // 8-step distilled SDXL at low CFG: same positive style as sdxl, short negative.
  'sdxl-lightning': {
    format: 'phrases',
    usesNegative: true,
    qualityPrefix: [],
    qualitySuffix: {
      photo: ['sharp focus', 'highly detailed'],
      art: ['highly detailed'],
      anime: ['highly detailed'],
      '3d': ['highly detailed'],
      general: ['highly detailed'],
    },
    baseNegative: ['low quality', 'blurry', 'watermark', 'text'],
    mediumNegative: {},
    stripQualitySpam: false,
    maxAutoNegativeTerms: 8,
  },
}

/** What the prompt is about, detected from the user's own words. */
export type StudioSubjectKind = 'person' | 'portrait' | 'animal' | 'landscape' | 'architecture' | 'food' | 'product' | 'text'

const SUBJECT_PATTERNS: Record<StudioSubjectKind, RegExp> = {
  person:
    /\b(man|men|woman|women|girl|girls|boy|boys|person|people|child|children|kid|baby|toddler|lady|guy|teen|teenager|portrait|headshot|selfie|bride|groom|warrior|knight|wizard|witch|queen|king|princess|prince|soldier|samurai|ninja|astronaut|chef|doctor|nurse|dancer|musician|elf|mermaid|grandmother|grandfather|mother|father|[1-6]girls?|[1-6]boys?)\b/i,
  portrait: /\b(portrait|headshot|selfie|close[- ]?up of (a|an|the|her|his)|face)\b/i,
  animal:
    /\b(cat|kitten|dog|puppy|horse|bird|owl|eagle|fox|wolf|bear|lion|tiger|deer|rabbit|bunny|fish|whale|dolphin|elephant|butterfly|bee|insect|frog|turtle|snake|monkey|panda|penguin|animal|wildlife|pet)s?\b/i,
  landscape:
    /\b(landscape|mountains?|valley|forest|woods|desert|beach|coast|coastline|ocean|sea|lake|river|waterfall|meadow|field|canyon|glacier|island|sunset|sunrise|horizon|vista|scenery|countryside|hills?)\b/i,
  architecture:
    /\b(building|house|cabin|cottage|skyscraper|tower|castle|cathedral|church|temple|bridge|interior|kitchen|bedroom|living room|architecture|facade|skyline)\b/i,
  food:
    /\b(food|dish|meal|pizza|burger|pasta|noodles|ramen|sushi|salad|cake|dessert|bread|pastry|coffee|latte|cocktail|drink|fruit|breakfast|dinner|soup|steak|chocolate|ice cream)\b/i,
  product:
    /\b(product|bottle|perfume|watch|sneakers?|shoes?|handbag|headphones|smartphone|phone|laptop|packaging|jar|can|cosmetics?|lipstick|jewelry|ring|necklace|gadget|device)\b/i,
  text: /"[^"]{1,80}"|“[^”]{1,80}”|\b(text|caption|lettering|typography|words?|title|headline|slogan|signage|that (says|reads)|saying|written)\b/i,
}

const MEDIUM_PATTERNS: Array<[StudioSubjectMedium, RegExp]> = [
  ['anime', /\b(anime|manga|chibi|[1-6]girls?|[1-6]boys?|cel[- ]shad(ed|ing))\b/i],
  ['photo', /\b(photo|photograph|photography|photorealistic|photoreal|realistic|dslr|35mm|50mm|85mm|bokeh|film still|headshot|raw photo|macro shot)\b/i],
  ['3d', /\b(3d|render|rendered|cgi|low[- ]poly|voxel|claymation)\b/i],
  ['art', /\b(illustration|painting|painted|drawing|sketch|cartoon|watercolor|watercolour|comic|digital art|concept art|artwork|oil on canvas|gouache|ink)\b/i],
]

export interface StudioSubjectAnalysis {
  medium: StudioSubjectMedium
  kinds: StudioSubjectKind[]
}

/**
 * Subject-aware analysis used by 'enhanced' mode. Extends PromptEnhancer.analyzePrompt
 * (which only knows UI-centric categories) with medium + subject detection.
 */
export function analyzeStudioSubject(prompt: string): StudioSubjectAnalysis {
  const kinds = (Object.keys(SUBJECT_PATTERNS) as StudioSubjectKind[]).filter(k => SUBJECT_PATTERNS[k].test(prompt))
  let medium: StudioSubjectMedium = 'general'
  const hit = MEDIUM_PATTERNS.find(([, re]) => re.test(prompt))
  if (hit) {
    medium = hit[0]
  } else {
    // Reuse the existing analyser for design-type prompts; require a strong match because
    // its UI patterns include everyday words ("card", "screen", "menu").
    const a = analyzePrompt(prompt)
    if ((a.category === 'logo' || a.category === 'icon' || a.category === 'ui-design') && a.confidence >= 0.6) {
      medium = 'design'
    }
  }
  return { medium, kinds }
}

interface SubjectRule {
  kind: StudioSubjectKind
  mediums: StudioSubjectMedium[] | 'any'
  /** Positive additions, per prompt format. Meaning-neutral: focus, texture, clarity — never new content. */
  add?: Partial<Record<StudioPromptFormat, string[]>>
  /** Negative additions, per prompt format (ignored for flux). */
  negative?: Partial<Record<StudioPromptFormat, string[]>>
}

const PERSON_NEG_PHRASES = ['bad anatomy', 'deformed hands', 'extra fingers', 'extra limbs']
const PERSON_NEG_TAGS = ['bad anatomy', 'bad hands', 'extra digits', 'fewer digits', 'missing fingers']

/** First matching rule per kind wins, so list specific mediums before 'any'. */
export const SUBJECT_RULES: SubjectRule[] = [
  {
    kind: 'person',
    mediums: ['photo'],
    add: {
      natural: ['natural skin texture'],
      phrases: ['detailed skin texture'],
    },
    negative: { phrases: PERSON_NEG_PHRASES, booru: PERSON_NEG_TAGS },
  },
  {
    kind: 'person',
    mediums: ['anime'],
    add: { booru: ['detailed eyes'] },
    negative: { phrases: PERSON_NEG_PHRASES, booru: PERSON_NEG_TAGS },
  },
  { kind: 'person', mediums: 'any', negative: { phrases: PERSON_NEG_PHRASES, booru: PERSON_NEG_TAGS } },
  // Eye focus only when the framing is actually a portrait - it would pull a wide shot closer.
  {
    kind: 'portrait',
    mediums: ['photo'],
    add: { natural: ['sharp focus on the eyes'], phrases: ['sharp focus on the eyes'], booru: ['detailed eyes'] },
  },
  {
    kind: 'animal',
    mediums: ['photo'],
    add: { natural: ['sharp focus on the eyes', 'fine natural texture'], phrases: ['sharp focus on the eyes', 'fine natural texture'] },
  },
  {
    kind: 'landscape',
    mediums: ['photo'],
    add: { natural: ['crisp detail from foreground to horizon'], phrases: ['atmospheric depth', 'crisp foreground detail'], booru: ['scenery'] },
  },
  { kind: 'landscape', mediums: 'any', add: { phrases: ['atmospheric perspective'], booru: ['scenery'] } },
  {
    kind: 'architecture',
    mediums: ['photo'],
    add: { natural: ['straight verticals', 'crisp architectural lines'], phrases: ['straight verticals', 'crisp architectural lines'] },
  },
  {
    kind: 'food',
    mediums: ['photo'],
    add: { natural: ['fresh appetizing textures'], phrases: ['appetizing', 'fresh textures'] },
  },
  {
    kind: 'product',
    mediums: ['photo', '3d'],
    add: { natural: ['clean reflections', 'crisp edges'], phrases: ['clean reflections', 'crisp edges'] },
  },
  // Prompts that ask for lettering: help the weaker text models; see TEXT_NEGATIVE_TERMS too.
  { kind: 'text', mediums: 'any', add: { phrases: ['clear legible lettering'] }, negative: { phrases: ['misspelled lettering'] } },
]

/** Prompts with more meaningful words than this get no subject-aware positive additions. */
const RICH_PROMPT_WORDS = 30

/** Auto-negatives that must be dropped when the user actually asked for lettering. */
const TEXT_NEGATIVE_TERMS = new Set(['text', 'letters', 'username', 'error'])

/** Booru / SD1.5-era quality spam, removed from flux prompts in enhanced mode. */
const QUALITY_SPAM =
  /^(masterpiece|best quality|high quality|highest quality|amazing quality|very aesthetic|ultra quality|absurdres|highres|high resolution|ultra[- ]?hd|uhd|hdr|[48]k( uhd| resolution| wallpaper)?|ultra[- ]detailed|extremely detailed|highly detailed|ultra realistic|trending on \w+|award[- ]winning|newest|score_\d+(_up)?)$/i

// ---------------------------------------------------------------------------
// Term helpers
// ---------------------------------------------------------------------------

const STOPWORDS = new Set(['the', 'and', 'with', 'for', 'from', 'into', 'onto', 'of', 'on', 'in', 'at', 'to', 'a', 'an', 'by', 'its', 'his', 'her'])

/** Split on commas / newlines, but not inside (weight:1.2) groups. */
export function splitTerms(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      cur += ch + text[++i]
      continue
    }
    if (ch === '(' || ch === '[') depth++
    else if ((ch === ')' || ch === ']') && depth > 0) depth--
    if ((ch === ',' || ch === '\n') && depth === 0) {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out.map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

function normTerm(term: string): string {
  return term.toLowerCase().replace(/\\/g, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim()
}

function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(w => w.length > 1 && !STOPWORDS.has(w))
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsPhrase(haystack: string, phrase: string): boolean {
  const p = normTerm(phrase)
  if (!p) return false
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(p)}([^a-z0-9]|$)`, 'i').test(haystack.replace(/\\/g, ''))
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

/**
 * Collects terms in order, skipping any term already present: exact duplicates always,
 * and (for automatic additions) terms whose every meaningful word is already in the prompt.
 */
class TermList {
  readonly terms: string[] = []
  private readonly seen = new Set<string>()
  private readonly words = new Set<string>()

  constructor(seedText = '') {
    for (const w of wordsOf(seedText)) this.words.add(w)
  }

  /** User terms: exact-duplicate removal only. */
  addUser(term: string): void {
    const key = normTerm(term)
    if (!key || this.seen.has(key)) return
    this.push(term, key)
  }

  /** Automatic terms: also skipped when the prompt already says it in other word order. */
  addAuto(term: string): boolean {
    const key = normTerm(term)
    if (!key || this.seen.has(key)) return false
    const ws = wordsOf(key)
    if (ws.length > 0 && ws.every(w => this.words.has(w))) return false
    this.push(term, key)
    return true
  }

  private push(term: string, key: string): void {
    this.terms.push(term)
    this.seen.add(key)
    for (const w of wordsOf(key)) this.words.add(w)
  }
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

/** Glue a style prefix onto prompt text. Prefix ending in a space binds directly. */
function applyPrefix(prefix: string, body: string, format: StudioPromptFormat): string {
  if (!prefix) return body
  if (!body) return prefix.replace(/\s+(of|depicting)\s*$/i, '').trim()
  if (/\s$/.test(prefix)) return prefix + body
  return format === 'natural' ? `${prefix}. ${body}` : `${prefix}, ${body}`
}

/** Append extra text to a body in the family's native punctuation. */
function appendClause(body: string, extra: string, format: StudioPromptFormat): string {
  if (!extra) return body
  if (format === 'natural') {
    const sentence = capitalize(extra) + (/[.!?]$/.test(extra) ? '' : '.')
    if (!body) return sentence
    return body + (/[.!?,;:]$/.test(body) ? ' ' : '. ') + sentence
  }
  if (!body) return extra
  return body + (/,$/.test(body) ? ' ' : ', ') + extra
}

function joinNegative(...parts: Array<string | undefined>): string {
  return parts
    .map(p => (p ?? '').trim().replace(/,+$/, '').trim())
    .filter(Boolean)
    .join(', ')
}

function compileLiteral(
  prompt: string,
  negativePrompt: string,
  family: StudioModelFamily,
  style: StudioStyle | undefined
): StudioPromptOutput {
  const rules = STUDIO_FAMILY_RULES[family]
  if (!style) {
    // Verbatim. Not trimmed, not reformatted.
    return { positive: prompt, negative: rules.usesNegative ? negativePrompt : '' }
  }
  const sp = style.prompts[family]
  const body = applyPrefix(sp.prefix, prompt.trim(), rules.format)
  return {
    positive: appendClause(body, sp.suffix, rules.format),
    negative: rules.usesNegative ? joinNegative(negativePrompt, sp.negative) : '',
    preferredFamily: style.preferredFamily,
  }
}

/** Light cleanup of the user's text for the family, never touching its meaning. */
function cleanUserPrompt(prompt: string, rules: StudioFamilyRules): string[] {
  let terms = splitTerms(prompt)
  if (rules.stripQualitySpam) {
    const kept = terms.filter(t => !QUALITY_SPAM.test(normTerm(t)))
    if (kept.length > 0) terms = kept
  }
  if (rules.format === 'booru') {
    // danbooru_tags -> danbooru tags (leave emoticons like ^_^ alone)
    terms = terms.map(t => t.replace(/([a-z0-9])_(?=[a-z0-9])/gi, '$1 '))
  }
  return terms.map(t => t.replace(/[\s.;]+$/, ''))
}

function subjectAdditions(
  analysis: StudioSubjectAnalysis,
  medium: StudioSubjectMedium,
  format: StudioPromptFormat
): { add: string[]; negative: string[] } {
  const add: string[] = []
  const negative: string[] = []
  for (const kind of analysis.kinds) {
    const rule = SUBJECT_RULES.find(r => r.kind === kind && (r.mediums === 'any' || r.mediums.includes(medium)))
    if (!rule) continue
    add.push(...(rule.add?.[format] ?? []))
    negative.push(...(rule.negative?.[format] ?? []))
  }
  return { add, negative }
}

function compileEnhanced(
  prompt: string,
  negativePrompt: string,
  family: StudioModelFamily,
  style: StudioStyle | undefined
): StudioPromptOutput {
  const rules = STUDIO_FAMILY_RULES[family]
  const sp: StudioStyleFamilyPrompt = style?.prompts[family] ?? { prefix: '', suffix: '', negative: '' }
  const analysis = analyzeStudioSubject(prompt)
  const medium: StudioSubjectMedium = style?.medium ?? analysis.medium
  const subject = subjectAdditions(analysis, medium, rules.format)
  // An already-rich prompt (typically an LLM expansion) needs no extra descriptive terms.
  if (wordsOf(prompt).length > RICH_PROMPT_WORDS) subject.add = []
  const wantsText = analysis.kinds.includes('text')

  const userTerms = cleanUserPrompt(prompt, rules)
  const list = new TermList(`${sp.prefix} ${userTerms.join(', ')}`)

  // Order: quality prefix -> subject (user's words) -> style -> subject-aware -> quality suffix.
  const head = rules.qualityPrefix.filter(t => !containsPhrase(prompt, t))

  const userList = new TermList()
  userTerms.forEach(t => userList.addUser(t))
  userList.terms.forEach(t => list.addUser(t))

  const styleTerms: string[] = []
  for (const t of splitTerms(sp.suffix)) if (list.addAuto(t)) styleTerms.push(t)
  const subjectTerms: string[] = []
  for (const t of subject.add) if (list.addAuto(t)) subjectTerms.push(t)
  const qualityTerms: string[] = []
  if (!style?.lowDetail) for (const t of rules.qualitySuffix[medium] ?? []) if (list.addAuto(t)) qualityTerms.push(t)

  let positive: string
  if (rules.format === 'natural') {
    let body = applyPrefix(sp.prefix, userList.terms.join(', '), 'natural')
    body = appendClause(body, styleTerms.join(', '), 'natural')
    positive = appendClause(body, subjectTerms.join(', '), 'natural')
    // Keep the user's own closing punctuation when nothing was appended after it.
    const closing = prompt.trim().match(/[.!?]$/)
    if (closing && positive && !/[.!?]$/.test(positive)) positive += closing[0]
  } else {
    const body = applyPrefix(sp.prefix, userList.terms.join(', '), rules.format)
    positive = [...head, body, ...styleTerms, ...subjectTerms, ...qualityTerms].filter(Boolean).join(', ')
  }

  let negative = ''
  if (rules.usesNegative) {
    const neg = new TermList()
    splitTerms(negativePrompt).forEach(t => neg.addUser(t))
    const userCount = neg.terms.length
    const auto = [
      ...splitTerms(sp.negative),
      ...subject.negative,
      ...(style ? [] : (rules.mediumNegative[medium] ?? [])),
      ...rules.baseNegative,
    ]
    for (const t of auto) {
      if (neg.terms.length - userCount >= rules.maxAutoNegativeTerms) break
      // Never negate something the user asked for.
      if (containsPhrase(prompt, t)) continue
      if (wantsText && TEXT_NEGATIVE_TERMS.has(normTerm(t))) continue
      neg.addUser(t)
    }
    negative = neg.terms.join(', ')
  }

  return { positive, negative, ...(style ? { preferredFamily: style.preferredFamily } : {}) }
}

/**
 * Compile the final positive/negative for a model family.
 * 'magic' behaves as 'enhanced' here — run `expandPromptWithLLM` first and pass its output in.
 */
export const compileStudioPrompt: CompileStudioPrompt = input => {
  const prompt = input.prompt ?? ''
  const negativePrompt = input.negativePrompt ?? ''
  const style = getStudioStyle(input.styleId)
  if (input.promptMode === 'literal') return compileLiteral(prompt, negativePrompt, input.family, style)
  return compileEnhanced(prompt, negativePrompt, input.family, style)
}

export const getStylePreferredFamily: GetStylePreferredFamily = styleId => getStudioStyle(styleId)?.preferredFamily

// ---------------------------------------------------------------------------
// 'magic' — LLM expansion through local Ollama
// ---------------------------------------------------------------------------

export const STUDIO_LLM_CONFIG = {
  baseUrl: 'http://localhost:11434',
  /** Ollama down / no models must be detected fast. */
  listTimeoutMs: 1500,
  /** Includes a cold model load on a GPU that is shared with ComfyUI. */
  generateTimeoutMs: 30000,
  temperature: 0.4,
  maxTokens: 220,
  /**
   * Seconds Ollama keeps the model in VRAM afterwards. 0 = unload immediately, because the
   * very next thing that happens is an image generation that wants the whole GPU.
   */
  keepAliveSeconds: 0,
  /** Hard cap on the expansion length, in words, per prompt format. */
  maxWords: { natural: 70, phrases: 40, booru: 36 } as Record<StudioPromptFormat, number>,
  /** Force a specific installed model (tuning/debug). null = pick from what is installed. */
  model: null as string | null,
}

const NOT_CHAT_MODEL = /embed|bge|minilm|nomic|rerank|whisper|llava|moondream|vision|clip|guard/i
const CODE_MODEL = /code|coder|sql|starcoder|deepseek-coder/i
/** Earlier = preferred. General instruct families that follow "output only X" reliably. */
const MODEL_FAMILY_PREFERENCE = [/qwen/i, /llama3|llama-3/i, /gemma/i, /mistral/i, /phi/i]

function modelSizeB(name: string): number | null {
  const m = name.match(/[:\-_](\d+(?:\.\d+)?)b\b/i)
  return m ? parseFloat(m[1]) : null
}

/**
 * Pick a chat model for prompt expansion from what is installed. Prefers general
 * instruct models around 7-9B (good instruction-following, fits beside an image model),
 * then smaller ones, then larger; skips embedding/vision models, deprioritises code models.
 */
export function pickOllamaModel(models: string[]): string | null {
  const candidates = models.filter(m => m && !NOT_CHAT_MODEL.test(m))
  if (candidates.length === 0) return null
  const score = (name: string): number => {
    let s = 0
    const fam = MODEL_FAMILY_PREFERENCE.findIndex(re => re.test(name))
    s += fam === -1 ? 0 : (MODEL_FAMILY_PREFERENCE.length - fam) * 2
    const size = modelSizeB(name)
    if (size === null) s += 4
    else if (size >= 6 && size <= 9) s += 10
    else if (size >= 3 && size < 6) s += 7
    else if (size > 9 && size <= 15) s += 5
    else if (size < 3) s += 2
    else s += 1
    if (CODE_MODEL.test(name)) s -= 6
    return s
  }
  return candidates
    .map((name, i) => ({ name, i, s: score(name) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)[0].name
}

const FORMAT_INSTRUCTIONS: Record<StudioPromptFormat, string> = {
  natural:
    'Write 1 to 3 plain descriptive sentences (at most 55 words) that will be appended directly after the user\'s prompt, the way an art director would finish describing the image. No lists, no keyword strings.',
  phrases:
    'Write ONE line of 5 to 8 short comma-separated descriptive phrases (at most 30 words total) that will be appended directly after the user\'s prompt. No full sentences.',
  booru:
    'Write ONE line of 6 to 12 comma-separated danbooru-style tags, lowercase, spaces instead of underscores, that will be appended directly after the user\'s prompt. Use real, common tags for pose, expression, clothing details, setting, lighting and composition. No sentences.',
}

/**
 * System prompt for the expansion model. Exported for tests and tuning.
 *
 * The model is asked for ADDITIONS ONLY. The user's own words are never sent through the
 * model's rewrite — `expandPromptWithLLM` keeps them verbatim and appends what comes back —
 * so the subject cannot drift no matter how the model behaves.
 */
export function buildExpansionSystemPrompt(family: StudioModelFamily, style?: StudioStyle): string {
  const format = STUDIO_FAMILY_RULES[family].format
  const lines = [
    'You add visual detail to short image-generation prompts.',
    'The user\'s prompt is kept exactly as written. You only write the extra detail that comes after it.',
    FORMAT_INSTRUCTIONS[format],
    'Rules:',
    '- Do NOT repeat, rephrase or restate the user\'s prompt or its subject. Start directly with new detail.',
    '- Add only what the user left unspecified: surroundings, composition and framing, lighting, color palette, textures, atmosphere.',
    '- Never contradict the user: keep their time of day, colors, counts, place and any quoted text as given.',
    '- Do not add new people, animals or story elements, and no brand names or artist names.',
    '- No quality buzzwords such as "masterpiece", "8k", "highly detailed", "award-winning".',
    '- Write in English.',
  ]
  if (style) {
    lines.push(
      `- The image will be rendered in this style: "${style.name}" (${style.description}). The style is applied separately, so do not name or describe the style or medium; just choose details that suit it.`
    )
  } else {
    lines.push('- Do not introduce an art style or medium the user did not ask for.')
  }
  lines.push('Output ONLY the added text. No preamble, no explanation, no quotes, no markdown, no negative prompt.')
  return lines.join('\n')
}

const PREAMBLE_LINE =
  /^(sure|certainly|of course|absolutely|okay|ok)\b[^\n]{0,60}[:!]$|^(sure|certainly|of course|absolutely|okay|ok)[.,]?$|^(here(?:'|’)?s|here is|here are|below is)\b[^\n]*:$/i
const INLINE_PREAMBLE = /^(?:(?:sure|certainly|of course|absolutely|okay|ok)[,!.]?\s*)?(?:here(?:'|’)?s|here is|here are|below is)[^:\n]{0,120}:\s*/i
const LABEL =
  /^(?:(?:the\s+)?(?:expanded|enhanced|final|rewritten|improved|revised|new|image|positive)?\s*(?:prompt|output|result|version|description)|expanded|positive)\s*[:\-–—]\s*/i
const COMMENTARY_LINE =
  /^(?:(?:note|notes|explanation|rationale|negative(?: prompt)?)\s*:|(?:this (?:prompt|version|expanded|description)|i (?:have|'ve|’ve|kept|added|made)|let me know|feel free|hope this)\b)/i
const TRAILING_SECTION = /\s*\(?\b(?:negative prompt|note)\s*:[\s\S]*$/i

/**
 * Strip LLM chatter from a model reply, leaving just the prompt text:
 * reasoning blocks, code fences, "Here is...:" preambles, "Prompt:" labels, markdown,
 * wrapping quotes, trailing notes and any negative-prompt section.
 */
export function sanitizeLLMPrompt(raw: string, family: StudioModelFamily): string {
  const format = STUDIO_FAMILY_RULES[family].format
  let text = (raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '')

  const fence = text.match(/```[a-z]*[ \t]*\r?\n?([\s\S]*?)```/i)
  if (fence && fence[1].trim()) text = fence[1]
  text = text.replace(/```/g, '')

  const stripMarkdown = (line: string): string =>
    line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s+/, '')
      .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/\*\*|__|`/g, '')
      .trim()

  let lines = text
    .split(/\r?\n/)
    .map(stripMarkdown)
    .filter(Boolean)

  // Leading "Sure! Here is your prompt:" lines.
  while (lines.length > 1 && PREAMBLE_LINE.test(lines[0])) lines.shift()
  // Everything from the first commentary / negative-prompt line onward.
  const cut = lines.findIndex((l, i) => i > 0 && COMMENTARY_LINE.test(l))
  if (cut > 0) lines = lines.slice(0, cut)
  // A bare label on its own line ("Expanded prompt:").
  while (lines.length > 1 && /^[\w\s]{0,30}:$/.test(lines[0])) lines.shift()

  const unquote = (s: string): string => {
    let out = s.trim()
    for (let i = 0; i < 3; i++) {
      const m = out.match(/^(["'“”‘’`])([\s\S]+?)(["'“”‘’`])[.]?$/)
      if (!m) break
      // `"OPEN" sign above a "CAFE"` starts and ends with quotes but is not wrapped in them:
      // there the first inner quote is a closing one (it follows a non-space character).
      const inner = m[2]
      const q = inner.search(/["“”]/)
      if (q > 0 && /["“”]/.test(m[1]) && !/\s/.test(inner[q - 1])) break
      out = inner.trim()
    }
    return out
  }

  lines = lines.map(l => unquote(unquote(l).replace(INLINE_PREAMBLE, '').replace(LABEL, '')))
  lines = lines.filter(Boolean)

  let out = lines.join(format === 'natural' ? ' ' : ', ')
  out = unquote(out.replace(TRAILING_SECTION, '')).replace(/\s+/g, ' ').trim()
  if (format !== 'natural') {
    out = splitTerms(out)
      .map(t => t.replace(/[.;]+$/, '').trim())
      .filter(Boolean)
      .join(', ')
    if (format === 'booru') out = out.replace(/([a-z0-9])_(?=[a-z0-9])/gi, '$1 ')
  }
  return out
}

function truncateWords(text: string, format: StudioPromptFormat, maxWords: number): string {
  if (text.split(/\s+/).length <= maxWords) return text
  if (format === 'natural') {
    const sentences = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [text]
    let out = ''
    for (const s of sentences) {
      if (`${out}${s}`.split(/\s+/).length > maxWords && out) break
      out += s
    }
    return out.trim().split(/\s+/).slice(0, maxWords).join(' ')
  }
  const kept: string[] = []
  let count = 0
  for (const term of splitTerms(text)) {
    count += term.split(/\s+/).length
    if (count > maxWords && kept.length > 0) break
    kept.push(term)
  }
  return kept.join(', ')
}

/**
 * Join the user's untouched prompt with the model's additions. If the model repeated the
 * prompt anyway, the repeat is dropped; for tag formats, additions that only restate words
 * the user already wrote are dropped too.
 */
export function mergeExpansion(original: string, additions: string, format: StudioPromptFormat): string {
  const base = original.trim().replace(/[\s,]+$/, '')
  let extra = additions.trim()
  const lead = base.replace(/[.!?]+$/, '').toLowerCase()
  if (lead && extra.toLowerCase().startsWith(lead)) {
    extra = extra.slice(lead.length).replace(/^[\s,.;:!?-]+/, '')
  }
  if (format !== 'natural') {
    const list = new TermList(base)
    extra = splitTerms(extra)
      .filter(t => !QUALITY_SPAM.test(normTerm(t)) && list.addAuto(t))
      .join(', ')
  }
  return appendClause(base, extra, format)
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), ms)
    promise.then(
      v => {
        clearTimeout(timer)
        resolve(v)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      }
    )
  })
}

async function listInstalledModels(): Promise<string[]> {
  try {
    // Lazy import: keeps the compile path free of main-process modules.
    const { ollamaService } = await import('../ollama')
    return (await withTimeout(ollamaService.listModels(), STUDIO_LLM_CONFIG.listTimeoutMs)) ?? []
  } catch {
    return []
  }
}

/**
 * Expand a prompt with the local LLM. Expansion only: the result always starts with the
 * user's own words, verbatim, followed by detail the model added. Returns null when Ollama is down, has no usable
 * model, times out, or returns nothing usable; the caller then falls back to 'enhanced'.
 *
 * The result is plain prompt text WITHOUT style affixes or quality tags — pass it through
 * `compileStudioPrompt({ promptMode: 'enhanced', styleId, ... })` to finish it.
 */
export const expandPromptWithLLM: ExpandPromptWithLLM = async (prompt, family, styleId) => {
  const original = (prompt ?? '').trim()
  if (!original) return null

  const model = STUDIO_LLM_CONFIG.model ?? pickOllamaModel(await listInstalledModels())
  if (!model) return null

  const format = STUDIO_FAMILY_RULES[family].format
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STUDIO_LLM_CONFIG.generateTimeoutMs)
  try {
    const response = await fetch(`${STUDIO_LLM_CONFIG.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        system: buildExpansionSystemPrompt(family, getStudioStyle(styleId)),
        prompt: `User prompt: ${original}`,
        stream: false,
        keep_alive: STUDIO_LLM_CONFIG.keepAliveSeconds,
        options: { temperature: STUDIO_LLM_CONFIG.temperature, num_predict: STUDIO_LLM_CONFIG.maxTokens },
      }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { response?: unknown }
    if (typeof data.response !== 'string') return null

    const additions = truncateWords(sanitizeLLMPrompt(data.response, family), format, STUDIO_LLM_CONFIG.maxWords[format])
    if (additions.length < 3) return null
    const merged = mergeExpansion(original, additions, format)
    // Nothing new survived (the model only parroted the prompt): report as unavailable.
    return merged.length > original.replace(/[\s,]+$/, '').length + 3 ? merged : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
