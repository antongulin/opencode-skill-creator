/**
 * Skill validation — validates SKILL.md frontmatter and structure.
 *
 * Mirrors scripts/quick_validate.py for the common frontmatter checks.
 * Checks the values that OpenCode reads from the YAML.
 */

import { existsSync, readFileSync } from "fs"
import { join } from "path"
import { inspect } from "util"

import { isRecord, readFrontmatter } from "./frontmatter"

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

  const { data, broken, error } = readFrontmatter(match[1])

  // OpenCode repairs some of these values, but they are not valid YAML
  const colon = broken.find(
    ({ key, value }) => /^[a-z]/.test(key) && (/:[ \t]/.test(value) || value.endsWith(":")),
  )
  if (colon) {
    return {
      valid: false,
      message: `Invalid frontmatter value for '${colon.key}' on line ${colon.line}: unquoted values containing ': ' or ending with ':' are invalid YAML and the runtime will drop this skill. Hint: quote the value (e.g. ${colon.key}: "your text here").`,
    }
  }
  if (error) {
    const { entry, reason } = error
    const place = entry?.key ? `value for '${entry.key}' on line ${entry.line}` : "frontmatter"
    return {
      valid: false,
      message: `Invalid ${place}: not valid YAML (${reason}). The runtime will drop this skill. Hint: quote values that contain special characters.`,
    }
  }

  // Check for unexpected properties
  const unexpectedKeys = Object.keys(data).filter(
    (k) => /^[a-z][a-z0-9_-]*$/.test(k) && !ALLOWED_PROPERTIES.has(k)
  )
  if (unexpectedKeys.length > 0) {
    return {
      valid: false,
      message: `Unexpected key(s) in SKILL.md frontmatter: ${unexpectedKeys.sort().join(", ")}. Allowed properties are: ${[...ALLOWED_PROPERTIES].sort().join(", ")}`,
    }
  }

  // Check required fields
  const text: Record<string, string> = {}
  for (const key of ["name", "description"]) {
    const value = data[key] ?? ""
    if (typeof value !== "string") {
      return {
        valid: false,
        message: `Invalid value for '${key}': the runtime needs text and will drop this skill. Hint: quote the value (e.g. ${key}: "your text here").`,
      }
    }
    text[key] = value.trim()
    if (!text[key]) return { valid: false, message: `Missing '${key}' in frontmatter` }
  }
  const { name, description } = text

  // Validate name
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

  // Validate description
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

  // Validate compatibility (optional)
  const { compatibility } = data
  if (typeof compatibility === "string" && compatibility.trim().length > 500) {
    return {
      valid: false,
      message: `Compatibility is too long (${compatibility.trim().length} characters). Maximum is 500 characters.`,
    }
  }

  // Validate the optional boolean fields
  const disableKey = "disable-model-invocation"
  if (Object.hasOwn(data, disableKey) && !isBooleanLike(data[disableKey])) {
    return invalidBoolean(disableKey, data[disableKey])
  }

  const autoinvokeKey = "opencode/autoinvoke"
  const { metadata } = data
  if (
    isRecord(metadata) &&
    Object.hasOwn(metadata, autoinvokeKey) &&
    !isBooleanLike(metadata[autoinvokeKey])
  ) {
    return invalidBoolean(`metadata.${autoinvokeKey}`, metadata[autoinvokeKey])
  }

  return { valid: true, message: "Skill is valid!" }
}
