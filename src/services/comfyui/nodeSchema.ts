/**
 * Node-schema check: compares a workflow ForgeUI built with what the running ComfyUI says
 * its nodes accept (GET /object_info).
 *
 * Why: ComfyUI validates required inputs and links before it runs a prompt, but it passes
 * any extra input straight to the node as a keyword argument. When a custom node pack
 * (ComfyUI-WanVideoWrapper, for one) renames or drops an input, the prompt is accepted and
 * then dies mid-run with "process() got an unexpected keyword argument ...". This check
 * catches that, and a missing node, input or link-type change, before anything is queued,
 * and names the node and the input.
 *
 * Used before every video run (VideoGenerationService) and by the live schema test
 * (nodeSchema.live.test.ts), which checks every video graph against a running ComfyUI.
 */

/** One input's spec from /object_info: [type, options?]. type is a string or a list of choices. */
type InputSpec = [unknown, Record<string, unknown>?] | unknown[]

export interface ObjectInfoNode {
  input?: {
    required?: Record<string, InputSpec>
    optional?: Record<string, InputSpec>
    hidden?: Record<string, unknown>
  }
  output?: unknown[]
}

export type ObjectInfo = Record<string, ObjectInfoNode>

export type WorkflowNodes = Record<string, { class_type: string; inputs: Record<string, unknown> }>

export interface SchemaProblem {
  nodeId: string
  classType: string
  kind: 'missing-node' | 'unknown-input' | 'missing-input' | 'link-type' | 'bad-link'
  input?: string
  message: string
}

const isLink = (value: unknown): value is [string, number] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'number'

/** The type name of an input spec, or null for a list of choices (a combo). */
function inputType(spec: InputSpec | undefined): string | null {
  const t = Array.isArray(spec) ? spec[0] : undefined
  if (typeof t !== 'string') return null
  return t === 'COMBO' ? null : t
}

/** ComfyUI's own rule: "*" matches anything, and a comma list matches any of its types. */
function typesMatch(output: string, input: string): boolean {
  if (output === '*' || input === '*') return true
  const outs = output.split(',').map(s => s.trim())
  const ins = input.split(',').map(s => s.trim())
  return outs.some(o => ins.includes(o))
}

/**
 * Every problem in `prompt` against `objectInfo`. An empty list means every node exists,
 * every input is one the node declares, every required input is set, and every link
 * carries the type the input expects.
 */
export function checkWorkflowSchema(prompt: WorkflowNodes, objectInfo: ObjectInfo): SchemaProblem[] {
  const problems: SchemaProblem[] = []
  for (const [nodeId, node] of Object.entries(prompt)) {
    const classType = node.class_type
    const info = objectInfo[classType]
    if (!info) {
      problems.push({
        nodeId,
        classType,
        kind: 'missing-node',
        message: `${classType} (node ${nodeId}) is not installed in ComfyUI.`,
      })
      continue
    }
    const required = info.input?.required ?? {}
    const optional = info.input?.optional ?? {}
    const hidden = info.input?.hidden ?? {}
    const inputs = node.inputs ?? {}

    for (const name of Object.keys(inputs)) {
      if (name in required || name in optional || name in hidden) continue
      problems.push({
        nodeId,
        classType,
        kind: 'unknown-input',
        input: name,
        message: `${classType} (node ${nodeId}) has no input "${name}". It takes: ${[...Object.keys(required), ...Object.keys(optional)].join(', ') || 'nothing'}.`,
      })
    }

    for (const name of Object.keys(required)) {
      if (name in inputs) continue
      problems.push({
        nodeId,
        classType,
        kind: 'missing-input',
        input: name,
        message: `${classType} (node ${nodeId}) needs input "${name}", which ForgeUI does not set.`,
      })
    }

    for (const [name, value] of Object.entries(inputs)) {
      if (!isLink(value)) continue
      const spec = (required[name] ?? optional[name]) as InputSpec | undefined
      const expected = inputType(spec)
      const source = prompt[value[0]]
      if (!source) {
        problems.push({
          nodeId,
          classType,
          kind: 'bad-link',
          input: name,
          message: `${classType} (node ${nodeId}) input "${name}" links to node ${value[0]}, which is not in the workflow.`,
        })
        continue
      }
      const sourceOutputs = objectInfo[source.class_type]?.output
      if (!expected || !sourceOutputs) continue // a combo fed by a link, or an unknown source (reported above)
      const produced = sourceOutputs[value[1]]
      if (typeof produced !== 'string') {
        problems.push({
          nodeId,
          classType,
          kind: 'bad-link',
          input: name,
          message: `${classType} (node ${nodeId}) input "${name}" reads output ${value[1]} of ${source.class_type} (node ${value[0]}), which has only ${sourceOutputs.length} output(s).`,
        })
        continue
      }
      if (!typesMatch(produced, expected)) {
        problems.push({
          nodeId,
          classType,
          kind: 'link-type',
          input: name,
          message: `${classType} (node ${nodeId}) input "${name}" expects ${expected}, but ${source.class_type} (node ${value[0]}) output ${value[1]} is ${produced}.`,
        })
      }
    }
  }
  return problems
}

/** One message for a failed check, naming each node and input. */
export function describeSchemaProblems(problems: SchemaProblem[], what = 'this workflow'): string {
  const lines = problems.slice(0, 8).map(p => `- ${p.message}`)
  if (problems.length > 8) lines.push(`- ...and ${problems.length - 8} more.`)
  return (
    `ForgeUI's ${what} does not match the nodes installed in ComfyUI, so it was not started ` +
    `(a custom node pack was probably updated):\n${lines.join('\n')}`
  )
}

/**
 * Reads /object_info for just the node types `prompt` uses. A type ComfyUI does not know
 * is left out (the check reports it as not installed). Throws when ComfyUI cannot be reached.
 */
export async function fetchObjectInfoFor(
  baseUrl: string,
  prompt: WorkflowNodes,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 10_000
): Promise<ObjectInfo> {
  const types = [...new Set(Object.values(prompt).map(n => n.class_type))]
  const info: ObjectInfo = {}
  await Promise.all(
    types.map(async type => {
      const resp = await fetchImpl(`${baseUrl}/object_info/${encodeURIComponent(type)}`, { signal: AbortSignal.timeout(timeoutMs) })
      if (!resp.ok) throw new Error(`ComfyUI answered HTTP ${resp.status} for /object_info/${type}`)
      const body = (await resp.json()) as ObjectInfo
      if (body && typeof body === 'object' && body[type]) info[type] = body[type]
    })
  )
  return info
}

/** Fetches the schema and checks `prompt`. Returns the problems, or `{ unreachable }` when ComfyUI did not answer. */
export async function checkWorkflowAgainstComfy(
  baseUrl: string,
  prompt: WorkflowNodes,
  fetchImpl: typeof fetch = fetch
): Promise<{ problems: SchemaProblem[] } | { unreachable: string }> {
  let info: ObjectInfo
  try {
    info = await fetchObjectInfoFor(baseUrl, prompt, fetchImpl)
  } catch (err) {
    return { unreachable: err instanceof Error ? err.message : String(err) }
  }
  return { problems: checkWorkflowSchema(prompt, info) }
}
