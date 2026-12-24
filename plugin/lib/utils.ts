/**
 * Shared utilities for skill-creator plugin.
 */

import { readFileSync } from "fs"
import { join } from "path"

import { readFrontmatter } from "./frontmatter"

export interface SkillMeta {
  name: string
  description: string
  fullContent: string
}

/**
 * Parse a SKILL.md file and return its name, description, and full content.
 *
 * Name and description are read as OpenCode reads them. For frontmatter that
 * OpenCode cannot load, each one is read on its own as far as possible.
 */
export function parseSkillMd(skillPath: string): SkillMeta {
  const content = readFileSync(join(skillPath, "SKILL.md"), "utf-8")
  const lines = content.split("\n")

  if (lines[0].trim() !== "---") {
    throw new Error("SKILL.md missing frontmatter (no opening ---)")
  }

  const endIdx = lines.findIndex((line, index) => index > 0 && line.startsWith("---"))
  if (endIdx === -1) {
    throw new Error("SKILL.md missing frontmatter (no closing ---)")
  }

  const frontmatterText = lines.slice(1, endIdx).map((line) => `${line.replace(/\r$/, "")}\n`).join("")
  const { data, entries } = readFrontmatter(frontmatterText)
  const text = (key: string): string => {
    const value = data[key]
    if (typeof value === "string") return value
    // A number, list or map: keep what was written.
    return value == null ? "" : (entries.find((entry) => entry.key === key)?.value ?? "")
  }

  return { name: text("name"), description: text("description"), fullContent: content }
}
