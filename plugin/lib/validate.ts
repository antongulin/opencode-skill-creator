/**
 * Skill validation — validates SKILL.md frontmatter and structure.
 *
 * Mirrors scripts/quick_validate.py for the common frontmatter checks.
 * Parses YAML to read the nested OpenCode metadata override.
 */

import { existsSync, readFileSync } from "fs"
import { join } from "path"
import { parse } from "yaml"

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

// Intentionally simple first/last-char check — this validator is a lint
// heuristic for common frontmatter mistakes, not a full YAML parser.
function isQuotedValue(value: string): boolean {
  return (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  )
}

function isBlockScalarMarker(value: string): boolean {
  // header allows indentation (1-9) and chomping (+/-) indicators in either order
  return /^[|>](?:[1-9][+-]?|[+-][1-9]?)?$/.test(value)
}

/**
 * Text of a one-line YAML scalar as a YAML parser reads it, for the simple
 * forms this validator handles: a quoted value is the text between its quotes
 * (followed by nothing or a comment), and a plain value drops a trailing
 * ` # comment`. Returns undefined when the quoting is not valid YAML.
 */
function scalarText(raw: string): string | undefined {
  const quote = raw[0]
  if (quote === '"' || quote === "'") {
    const end = raw.indexOf(quote, 1)
    if (end === -1) return undefined
    const after = raw.slice(end + 1)
    if (after.trim() !== "" && !/^\s+#/.test(after)) return undefined
    return raw.slice(1, end)
  }
  return raw.replace(/\s+#.*$/, "")
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function validateMetadataAutoinvoke(frontmatterText: string): ValidationResult | undefined {
  let frontmatter: unknown
  try {
    frontmatter = parse(frontmatterText, {
      version: "1.1",
      // Match the host's numeric forms without resolving y/n as booleans.
      customTags: (tags) => tags.filter((tag) => tag.tag !== "tag:yaml.org,2002:bool"),
      logLevel: "silent",
    })
  } catch {
    // The existing validator owns diagnostics for malformed frontmatter.
    return undefined
  }

  const key = "opencode/autoinvoke"
  if (!isRecord(frontmatter) || !isRecord(frontmatter.metadata)) return undefined
  if (!Object.hasOwn(frontmatter.metadata, key)) return undefined

  const value = frontmatter.metadata[key]
  if (
    typeof value === "boolean" ||
    value === 0 ||
    value === 1 ||
    (typeof value === "string" && BOOLEAN_LIKE_VALUES.has(value.trim().toLowerCase()))
  ) return undefined

  return {
    valid: false,
    message: "Invalid value for 'metadata.opencode/autoinvoke'. Use true or false (also accepts yes/no, on/off, and 1/0).",
  }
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

  // Parse frontmatter into key-value pairs (simple line-based parsing)
  const frontmatter: Record<string, string> = {}
  const rawValues: Record<string, string> = {}
  let currentKey = ""
  let currentValue = ""
  let inMultiline = false

  const frontmatterLines = frontmatterText.split("\n")
  for (const [index, line] of frontmatterLines.entries()) {
    if (inMultiline) {
      if (line.startsWith("  ") || line.startsWith("\t")) {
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
      rawValues[currentKey] = value

      if (
        value &&
        !isQuotedValue(value) &&
        !isBlockScalarMarker(value) &&
        (/:[ \t]/.test(value) || value.endsWith(":"))
      ) {
        return {
          valid: false,
          // +2: frontmatter starts on file line 2, after the opening ---
          message: `Invalid frontmatter value for '${currentKey}' on line ${index + 2}: unquoted values containing ': ' or ending with ':' are invalid YAML and the runtime will drop this skill. Hint: quote the value (e.g. ${currentKey}: "your text here").`,
        }
      }

      if (isBlockScalarMarker(value)) {
        currentValue = ""
        inMultiline = true
      } else if (
        currentKey === "metadata" &&
        (value === "" || value === "{}")
      ) {
        // metadata is a map — accept it as present
        frontmatter[currentKey] = value
      } else {
        frontmatter[currentKey] = value.replace(/^['"]|['"]$/g, "")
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

  // Validate disable-model-invocation (optional) from its raw text, so quotes
  // and a trailing comment are read the way OpenCode's YAML parser reads them.
  const rawDisableModelInvocation = rawValues["disable-model-invocation"]
  if (rawDisableModelInvocation !== undefined) {
    const text = isBlockScalarMarker(rawDisableModelInvocation)
      ? frontmatter["disable-model-invocation"]
      : scalarText(rawDisableModelInvocation)
    if (
      text === undefined ||
      !BOOLEAN_LIKE_VALUES.has(text.trim().toLowerCase())
    ) {
      return {
        valid: false,
        message: `Invalid value for 'disable-model-invocation': ${rawDisableModelInvocation || "(empty)"}. Use true or false. OpenCode reads only true/false, yes/no, on/off and 1/0, and ignores any other value.`,
      }
    }
  }

  return validateMetadataAutoinvoke(frontmatterText) ?? { valid: true, message: "Skill is valid!" }
}
