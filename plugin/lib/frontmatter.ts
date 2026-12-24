/**
 * Reads SKILL.md frontmatter the way OpenCode does.
 *
 * OpenCode parses it with gray-matter, whose YAML parser is js-yaml 3. When that
 * fails, OpenCode turns some values into block text and tries again (`sanitize`
 * in `packages/core/src/config/markdown.ts`). Another YAML parser accepts
 * different input, so keep the js-yaml major version in step with gray-matter.
 */

import yaml from "js-yaml"

/** A top-level `key: value`, with the lines up to the next top-level key. */
export interface FrontmatterEntry {
  key: string
  /** The value on the key's own line, as written. */
  value: string
  /** Line number in SKILL.md. */
  line: number
  text: string
}

export interface Frontmatter {
  /** Values by key. When `error` is set, only the readable entries are parsed. */
  data: Record<string, unknown>
  entries: FrontmatterEntry[]
  /** Entries that are not valid YAML on their own. */
  broken: FrontmatterEntry[]
  /** Why OpenCode cannot load this frontmatter, and the entry at fault if there is one. */
  error?: { reason: string; entry?: FrontmatterEntry }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function load(text: string): { data?: Record<string, unknown>; reason: string } {
  try {
    const data: unknown = yaml.safeLoad(text)
    return { data: isRecord(data) ? data : {}, reason: "" }
  } catch (error) {
    return { reason: (error as { reason?: string }).reason ?? String(error) }
  }
}

function splitEntries(frontmatterText: string): FrontmatterEntry[] {
  let line = 2 // The opening --- is line 1.
  return frontmatterText.split(/\n(?=["']?[A-Za-z_][\w-]*["']?[ \t]*:)/).map((text) => {
    const match = text.match(/^["']?([A-Za-z_][\w-]*)["']?[ \t]*:(.*)/)
    const entry = { key: match?.[1] ?? "", value: match?.[2].trim() ?? "", line, text }
    line += text.split("\n").length
    return entry
  })
}

/** Brackets that a line leaves open, as the closing ones still expected, and the quote it is in. */
interface OpenFlow {
  closers: string[]
  quote: string
}

/** Read a line of a `[...]` or `{...}` value: what it leaves open, or whether text follows the end. */
function scanFlow(line: string, { closers, quote }: OpenFlow): OpenFlow | "closed" | "text after" {
  const open = [...closers]
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    const before = line[i - 1] ?? " "
    if (quote) {
      const escaped = quote === '"' ? char === "\\" : char === "'" && line[i + 1] === "'"
      if (escaped) i++
      else if (char === quote) quote = ""
    } else if (/["']/.test(char) && /[\s[{,:]/.test(before)) quote = char
    else if (char === "#" && /\s/.test(before)) break
    else if (char === "[") open.push("]")
    else if (char === "{") open.push("}")
    else if (char === "]" || char === "}") {
      if (open.pop() !== char) return "closed"
      if (!open.length) return /^\s*[^\s#]/.test(line.slice(i + 1)) ? "text after" : "closed"
    }
  }
  return { closers: open, quote }
}

/** Turn values into block text, line by line, by the rules of OpenCode's `sanitize`. */
function repair(text: string): string {
  let flow: OpenFlow | undefined
  const scan = (line: string, from: OpenFlow) => {
    const result = scanFlow(line, from)
    flow = typeof result === "object" ? result : undefined
    return result
  }
  const repairLine = (line: string): string => {
    if (flow) {
      scan(line, flow)
      return line
    }
    const [, key, rest = ""] = line.match(/^([A-Za-z_]\w*)\s*:\s*(.*)$/) ?? []
    const value = rest.trim()
    const repairable = /^[[{]/.test(value)
      ? scan(value, { closers: [], quote: "" }) === "text after"
      : value.includes(":") && !/^["']/.test(value) && !load(line).data
    return repairable ? `${key}: |-\n  ${value}` : line
  }
  return text.split("\n").map(repairLine).join("\n")
}

/** Read frontmatter text (without the `---` lines, with LF line ends). */
export function readFrontmatter(frontmatterText: string): Frontmatter {
  const entries = splitEntries(frontmatterText)
  const whole = load(frontmatterText)
  if (whole.data) return { data: whole.data, entries, broken: [] }

  const broken = entries.filter((entry) => !load(entry.text).data)
  const repaired = load(repair(frontmatterText))
  if (repaired.data) return { data: repaired.data, entries, broken }

  const data: Record<string, unknown> = {}
  let error: Frontmatter["error"]
  for (const entry of entries) {
    const own = load(repair(entry.text))
    if (!own.data) error ??= { reason: own.reason, entry }
    Object.assign(data, own.data ?? { [entry.key]: entry.value.replace(/^['"]|['"]$/g, "") })
  }
  return { data, entries, broken, error: error ?? { reason: repaired.reason } }
}
