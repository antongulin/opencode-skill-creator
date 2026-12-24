/**
 * Skill validation — validates SKILL.md frontmatter and structure.
 *
 * Mirrors scripts/quick_validate.py for the common frontmatter checks.
 * Parses YAML to read the boolean fields as OpenCode does.
 */

import { existsSync, readFileSync } from "fs"
import { join } from "path"
import { inspect } from "util"
import { parseDocument } from "yaml"

import { BLOCK_SCALAR_HEADER_RE, scalarText, scalarTextOrRaw } from "./utils"

export interface ValidationResult {
  valid: boolean
  message: string
}

/** Allowed top-level frontmatter keys. */
const ALLOWED_PROPERTIES = new Set([
  "name",
  "description",
  "license",
  "allowed-tools",
  "metadata",
  "compatibility",
  "disable-model-invocation",
])

/**
 * Boolean spellings from OpenCode V2's `booleanValue` in
 * `packages/core/src/config/plugin/skill-file.ts`, used for
 * `disable-model-invocation` and `metadata.opencode/autoinvoke`.
 */
const BOOLEAN_LIKE_VALUES = new Set([
  "true",
  "yes",
  "on",
  "1",
  "false",
  "no",
  "off",
  "0",
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Whether OpenCode's `booleanValue` reads this parsed YAML value as true or false. */
function isBooleanLike(value: unknown): boolean {
  if (typeof value === "string") return BOOLEAN_LIKE_VALUES.has(value.trim().toLowerCase())
  return typeof value === "boolean" || value === 0 || value === 1
}

function invalidBoolean(field: string, value: unknown): ValidationResult {
  const text = typeof value === "string" ? value.trim() : value == null ? "" : inspect(value)
  return {
    valid: false,
    message: `Invalid value for '${field}': ${text || "(empty)"}. Use true or false. OpenCode reads only true/false, yes/no, on/off and 1/0, and ignores any other value.`,
  }
}

/**
 * Parse frontmatter text with the YAML forms OpenCode reads. `hasErrors` marks
 * malformed YAML, where `data` holds only what the parser could recover.
 */
function parseFrontmatter(
  frontmatterText: string,
): { data: Record<string, unknown>; hasErrors: boolean } {
  try {
    const doc = parseDocument(frontmatterText, {
      version: "1.1",
      // Match the host's numeric forms without resolving y/n as booleans.
      customTags: (tags) => tags.filter((tag) => tag.tag !== "tag:yaml.org,2002:bool"),
      logLevel: "silent",
    })
    const data: unknown = doc.toJS()
    if (isRecord(data)) return { data, hasErrors: doc.errors.length > 0 }
  } catch {
    // An unresolved alias throws; the line-based checks still apply.
  }
  return { data: {}, hasErrors: true }
}

/**
 * Read one top-level field, or undefined when it is absent. In malformed
 * frontmatter the field's own lines (the key line and the indented lines below
 * it) are parsed alone, so an error in another field cannot change it.
 * `malformed` holds the raw text when the field itself is malformed.
 */
function readField(
  frontmatterText: string,
  { data, hasErrors }: ReturnType<typeof parseFrontmatter>,
  key: string,
): { value: unknown; malformed?: string } | undefined {
  if (!hasErrors) return Object.hasOwn(data, key) ? { value: data[key] } : undefined
  const entry = frontmatterText.match(
    new RegExp(`^(["']?)${key}\\1[ \\t]*:(.*(?:\\n(?:[ \\t].*)?)*)`, "m"),
  )
  if (!entry) return undefined
  const own = parseFrontmatter(entry[0])
  return { value: own.data[key], malformed: own.hasErrors ? entry[2] : undefined }
}

/**
 * Validate a skill directory.
 *
 * Checks that SKILL.md exists, has well-formed YAML frontmatter with required
 * fields, enforces naming conventions, description limits, etc.
 */
export function validateSkill(skillPath: string): ValidationResult {
  const skillMdPath = join(skillPath, "SKILL.md")

  // Check SKILL.md exists
  if (!existsSync(skillMdPath)) {
    return { valid: false, message: "SKILL.md not found" }
  }

  // Normalize CRLF (Windows checkouts with autocrlf) to LF up front — every
  // regex and split below assumes \n, and a stray \r would either reject valid
  // frontmatter outright or break per-line key/value matching.
  const content = readFileSync(skillMdPath, "utf-8").replace(/\r\n/g, "\n")
  if (!content.startsWith("---")) {
    return { valid: false, message: "No YAML frontmatter found" }
  }

  // Extract frontmatter text
  const match = content.match(/^---\n([\s\S]*?)\n---/)
  if (!match) {
    return { valid: false, message: "Invalid frontmatter format" }
  }

  const frontmatterText = match[1]

  const parsed = parseFrontmatter(frontmatterText)

  // Parse frontmatter into key-value pairs (simple line-based parsing)
  const frontmatter: Record<string, string> = {}
  let currentKey = ""
  let currentValue = ""
  let inMultiline = false

  const frontmatterLines = frontmatterText.split("\n")
  for (const [index, line] of frontmatterLines.entries()) {
    if (inMultiline) {
      if (line === "" || /^[ \t]/.test(line)) {
        currentValue += " " + line.trim()
        continue
      } else {
        frontmatter[currentKey] = currentValue.trim()
        inMultiline = false
      }
    }

    const kvMatch = line.match(/^([a-z][a-z0-9_-]*)\s*:\s*(.*)$/)
    if (kvMatch) {
      currentKey = kvMatch[1]
      const value = kvMatch[2].trim()

      if (
        parsed.hasErrors &&
        scalarText(value) === undefined &&
        !BLOCK_SCALAR_HEADER_RE.test(value) &&
        (/:[ \t]/.test(value) || value.endsWith(":"))
      ) {
        return {
          valid: false,
          // +2: frontmatter starts on file line 2, after the opening ---
          message: `Invalid frontmatter value for '${currentKey}' on line ${index + 2}: unquoted values containing ': ' or ending with ':' are invalid YAML and the runtime will drop this skill. Hint: quote the value (e.g. ${currentKey}: "your text here").`,
        }
      }

      if (BLOCK_SCALAR_HEADER_RE.test(value)) {
        currentValue = ""
        inMultiline = true
      } else if (
        currentKey === "metadata" &&
        (value === "" || value === "{}")
      ) {
        // metadata is a map — accept it as present
        frontmatter[currentKey] = value
      } else {
        frontmatter[currentKey] = scalarTextOrRaw(value)
      }
    } else if (line.match(/^\s+\w+\s*:/)) {
      // Nested key under metadata — skip but ensure parent key is present
      if (!frontmatter["metadata"]) {
        frontmatter["metadata"] = "(map)"
      }
    }
  }

  if (inMultiline && currentKey) {
    frontmatter[currentKey] = currentValue.trim()
  }

  // Clean YAML gives the exact text, also of values that wrap over several lines
  if (!parsed.hasErrors) {
    for (const key of Object.keys(frontmatter)) {
      const value = parsed.data[key]
      if (typeof value === "string") frontmatter[key] = value
    }
  }

  // Check for unexpected properties
  const unexpectedKeys = Object.keys(frontmatter).filter(
    (k) => !ALLOWED_PROPERTIES.has(k)
  )
  if (unexpectedKeys.length > 0) {
    return {
      valid: false,
      message: `Unexpected key(s) in SKILL.md frontmatter: ${unexpectedKeys.sort().join(", ")}. Allowed properties are: ${[...ALLOWED_PROPERTIES].sort().join(", ")}`,
    }
  }

  // Check required fields
  if (!frontmatter["name"]) {
    return { valid: false, message: "Missing 'name' in frontmatter" }
  }
  if (!frontmatter["description"]) {
    return { valid: false, message: "Missing 'description' in frontmatter" }
  }

  // Validate name
  const name = frontmatter["name"].trim()
  if (name) {
    if (!/^[a-z0-9-]+$/.test(name)) {
      return {
        valid: false,
        message: `Name '${name}' should be kebab-case (lowercase letters, digits, and hyphens only)`,
      }
    }
    if (name.startsWith("-") || name.endsWith("-") || name.includes("--")) {
      return {
        valid: false,
        message: `Name '${name}' cannot start/end with hyphen or contain consecutive hyphens`,
      }
    }
    if (name.length > 64) {
      return {
        valid: false,
        message: `Name is too long (${name.length} characters). Maximum is 64 characters.`,
      }
    }
  }

  // Validate description
  const description = frontmatter["description"].trim()
  if (description) {
    if (description.includes("<") || description.includes(">")) {
      return {
        valid: false,
        message: "Description cannot contain angle brackets (< or >)",
      }
    }
    if (description.length > 1024) {
      return {
        valid: false,
        message: `Description is too long (${description.length} characters). Maximum is 1024 characters.`,
      }
    }
  }

  // Validate compatibility (optional)
  const compatibility = frontmatter["compatibility"]
  if (compatibility) {
    if (compatibility.length > 500) {
      return {
        valid: false,
        message: `Compatibility is too long (${compatibility.length} characters). Maximum is 500 characters.`,
      }
    }
  }

  // Validate the optional boolean fields as OpenCode reads them
  const disableKey = "disable-model-invocation"
  const disable = readField(frontmatterText, parsed, disableKey)
  if (disable && (disable.malformed !== undefined || !isBooleanLike(disable.value))) {
    return invalidBoolean(disableKey, disable.malformed ?? disable.value)
  }

  const autoinvokeKey = "opencode/autoinvoke"
  const metadataField = readField(frontmatterText, parsed, "metadata")
  if (metadataField?.malformed !== undefined) {
    return {
      valid: false,
      message: "Invalid YAML in 'metadata'. OpenCode may not load this skill. Quote values that contain special characters.",
    }
  }
  const metadata = metadataField?.value
  if (
    isRecord(metadata) &&
    Object.hasOwn(metadata, autoinvokeKey) &&
    !isBooleanLike(metadata[autoinvokeKey])
  ) {
    return invalidBoolean(`metadata.${autoinvokeKey}`, metadata[autoinvokeKey])
  }

  return { valid: true, message: "Skill is valid!" }
}
