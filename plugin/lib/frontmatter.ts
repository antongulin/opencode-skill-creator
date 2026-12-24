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

/** Whether text follows a leading `[...]` or `{...}`, as in `[Tag] text`. */
function hasTextAfterBrackets(value: string): boolean {
  let depth = 0
  let quote = ""
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (quote) {
      if (char === "\\" && quote === '"') i++
      else if (char === quote) quote = ""
    } else if (/["']/.test(char) && /[\s[{,:]/.test(value[i - 1])) quote = char
    else if (/[[{]/.test(char)) depth++
    else if (/[\]}]/.test(char) && --depth === 0) return /^\s*[^\s#]/.test(value.slice(i + 1))
  }
  return false
}

/** Turn a value into block text where OpenCode does. */
function repair({ key, value, text }: FrontmatterEntry): string {
  const [firstLine, ...rest] = text.split("\n")
  const repairable =
    /^\w+\s*:/.test(text) &&
    !/^["']/.test(value) &&
    (/^[[{]/.test(value) ? hasTextAfterBrackets(value) : value.includes(":") && !load(firstLine).data)
  return repairable ? [`${key}: |-`, `  ${value}`, ...rest].join("\n") : text
}

/** Read frontmatter text (without the `---` lines, with LF line ends). */
export function readFrontmatter(frontmatterText: string): Frontmatter {
  const entries = splitEntries(frontmatterText)
  const whole = load(frontmatterText)
  if (whole.data) return { data: whole.data, entries, broken: [] }

  const broken = entries.filter((entry) => !load(entry.text).data)
  const repaired = load(entries.map(repair).join("\n"))
  if (repaired.data) return { data: repaired.data, entries, broken }

  const data: Record<string, unknown> = {}
  let error: Frontmatter["error"]
  for (const entry of entries) {
    const own = load(repair(entry))
    if (!own.data) error ??= { reason: own.reason, entry }
    Object.assign(data, own.data ?? { [entry.key]: entry.value.replace(/^['"]|['"]$/g, "") })
  }
  return { data, entries, broken, error: error ?? { reason: repaired.reason } }
}
