import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"

import { expect, test } from "bun:test"

import { validateSkill } from "../lib/validate"

const withSkill = <T>(frontmatter: string, fn: (skillPath: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), "skill-creator-validate-"))
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "SKILL.md"), `---\n${frontmatter}\n---\n\n# Test Skill\n`)
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Windows checkouts (core.autocrlf=true) write EVERY line ending — the
// frontmatter delimiters included — as CRLF. Build the whole document that way
// so the fixture has no bare LF that would make the test pass by accident.
const withCrlfSkill = <T>(frontmatter: string, fn: (skillPath: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), "skill-creator-validate-"))
  try {
    mkdirSync(dir, { recursive: true })
    const contents = `---\n${frontmatter}\n---\n\n# Test Skill\n`.split("\n").join("\r\n")
    // Fixture sanity: no bare LF and no lone CR remain (a full CRLF document).
    const stripped = contents.replace(/\r\n/g, "")
    expect(stripped.includes("\n")).toBe(false)
    expect(stripped.includes("\r")).toBe(false)
    writeFileSync(join(dir, "SKILL.md"), contents)
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test("quoted description containing colon-space passes", () => {
  withSkill(
    `name: pdf-reader
description: "Use for PDF files: reading, extracting."`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("unquoted description without colon-space passes", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files, reading and extracting.`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("bundled skill fixture passes validation", () => {
  expect(validateSkill(join(import.meta.dir, "..", "skill"))).toEqual({
    valid: true,
    message: "Skill is valid!",
  })
})

test("unquoted description with colon-space fails with quote hint", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files: reading, extracting.`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("description")
      expect(result.message).toContain("line 3")
      expect(result.message).toContain("Hint: quote the value")
      expect(result.message).toContain("description: \"your text here\"")
      expect(result.message).toContain(
        "unquoted values containing ': ' or ending with ':' are invalid YAML",
      )
      expect(result.message).toContain("runtime will drop this skill")
    },
  )
})

test("single-quoted description containing colon-space passes", () => {
  withSkill(
    `name: pdf-reader
description: 'Use for PDF files: reading, extracting.'`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("block scalar content with colon-space passes", () => {
  withSkill(
    `name: pdf-reader
description: |2-
  Use for PDF files: reading, extracting.`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("unquoted value with colon-space mid-value fails", () => {
  withSkill(
    `name: pdf-reader
description: Use when reading docs.
compatibility: Works with docs: markdown and PDF`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("compatibility")
      expect(result.message).toContain("line 4")
    },
  )
})

test("unquoted value ending with colon fails", () => {
  withSkill(
    `name: pdf-reader
description: Note:`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("description")
      expect(result.message).toContain("line 3")
      expect(result.message).toContain("Hint: quote the value")
    },
  )
})

test("unquoted value with trailing colon-space fails after trim (ends-with-colon path)", () => {
  withSkill(
    `name: pdf-reader
description: Note: `,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("description")
      expect(result.message).toContain("line 3")
      expect(result.message).toContain("Hint: quote the value")
    },
  )
})

test("unquoted value with colon-tab fails", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files:\treading`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("description")
      expect(result.message).toContain("line 3")
    },
  )
})

test("unquoted name with colon-space fails before name validation", () => {
  withSkill(
    `name: pdf: reader
description: Use when reading docs.`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("name")
      expect(result.message).toContain("line 2")
      expect(result.message).toContain("Hint: quote the value")
    },
  )
})

test("CRLF frontmatter passes validation", () => {
  withCrlfSkill(
    `name: pdf-reader
description: "Use for PDF files: reading, extracting."`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("CRLF block scalar description passes validation", () => {
  withCrlfSkill(
    `name: pdf-reader
description: |2-
  Use for PDF files: reading, extracting.`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("CRLF unquoted colon-space still fails with correct line number", () => {
  withCrlfSkill(
    `name: pdf-reader
description: Use for PDF files: reading, extracting.`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain("description")
      expect(result.message).toContain("line 3")
      expect(result.message).toContain("Hint: quote the value")
    },
  )
})

test("metadata.opencode/autoinvoke accepts OpenCode boolean spellings", () => {
  const values = [
    "true", "yes", "on", "1", "false", "no", "off", "0",
    "1.0", "+1", "01", "0_1", "0x1", "1e0", "0.0", "-0", "00",
    `" OFF " # request only`,
    "|2- # request only\n    false",
    "\n    # request only\n    false",
  ]
  for (const value of values) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
metadata:
  opencode/autoinvoke: ${value}`,
      (skillPath) => {
        expect({ value, valid: validateSkill(skillPath).valid }).toEqual({ value, valid: true })
      },
    )
  }
})

test("metadata.opencode/autoinvoke rejects values OpenCode ignores", () => {
  const entries = [
    "opencode/autoinvoke: maybe",
    "opencode/autoinvoke: y",
    '"opencode/autoinvoke": 2',
    'opencode/autoinvoke: "1.0"',
    "opencode/autoinvoke:",
    "opencode/autoinvoke: |\n    maybe",
    "opencode/autoinvoke: false\n    probably",
  ]
  for (const entry of entries) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
metadata:
  author: example
  ${entry}`,
      (skillPath) => {
        const result = validateSkill(skillPath)
        expect({ entry, valid: result.valid }).toEqual({ entry, valid: false })
        expect(result.message).toContain("metadata.opencode/autoinvoke")
      },
    )
  }
})

test("metadata.opencode/autoinvoke validation is scoped to the direct metadata entry", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files, reading and extracting.
metadata:
  opencode/autoinvoke: false
  custom:
    opencode/autoinvoke: maybe`,
    (skillPath) => expect(validateSkill(skillPath).valid).toBe(true),
  )
})

test("disable-model-invocation is an allowed frontmatter key", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files, reading and extracting.
disable-model-invocation: true`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: true,
        message: "Skill is valid!",
      })
    },
  )
})

test("unknown frontmatter key still fails with the unexpected-key message", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files, reading and extracting.
descripton: misspelled key`,
    (skillPath) => {
      const result = validateSkill(skillPath)

      expect(result.valid).toBe(false)
      expect(result.message).toContain(
        "Unexpected key(s) in SKILL.md frontmatter: descripton.",
      )
      expect(result.message).toContain("disable-model-invocation")
    },
  )
})

test("disable-model-invocation accepts the values OpenCode reads", () => {
  const values = [
    "true",
    "false",
    "True",
    "FALSE",
    "yes",
    "no",
    "on",
    "off",
    "1",
    "0",
    `"true"`,
    `'false'`,
    "true # hide from the model",
    `"true" # hide from the model`,
    `'off' # keep it listed`,
  ]
  for (const value of values) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
disable-model-invocation: ${value}`,
      (skillPath) => {
        expect({ value, result: validateSkill(skillPath) }).toEqual({
          value,
          result: { valid: true, message: "Skill is valid!" },
        })
      },
    )
  }
})

test("disable-model-invocation rejects values OpenCode ignores", () => {
  const values = [
    "ture",
    "maybe",
    "2",
    `""`,
    "",
    `"true # hide"`,
    `"true`,
    `"true" extra`,
  ]
  for (const value of values) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
disable-model-invocation: ${value}`,
      (skillPath) => {
        const result = validateSkill(skillPath)

        expect({
          value,
          valid: result.valid,
          named: result.message.includes(
            "Invalid value for 'disable-model-invocation'",
          ),
        }).toEqual({ value, valid: false, named: true })
      },
    )
  }
})

test("disable-model-invocation error names the value and the accepted spellings", () => {
  withSkill(
    `name: pdf-reader
description: Use for PDF files, reading and extracting.
disable-model-invocation: ture`,
    (skillPath) => {
      expect(validateSkill(skillPath)).toEqual({
        valid: false,
        message:
          "Invalid value for 'disable-model-invocation': ture. Use true or false. OpenCode reads only true/false, yes/no, on/off and 1/0, and ignores any other value.",
      })
    },
  )
})

test("disable-model-invocation reads YAML forms the way OpenCode does, with LF and CRLF", () => {
  const cases: [string, boolean][] = [
    // Number spellings of 1 and 0.
    ["1.0", true],
    ["+1", true],
    ["01", true],
    ["0x1", true],
    ["1e0", true],
    ["0.0", true],
    ["-0", true],
    ["2.0", false],
    [`"1.0"`, false],
    // Block scalars and a value on the next line.
    ["|\n  true", true],
    ["| # hide it\n  true", true],
    ["|\n true", true],
    ["\n  true", true],
    ["|\n  maybe", false],
    ["\n  maybe", false],
  ]
  for (const [value, valid] of cases) {
    const frontmatter = `name: pdf-reader
description: Use for PDF files, reading and extracting.
disable-model-invocation: ${value}`
    for (const run of [withSkill, withCrlfSkill]) {
      run(frontmatter, (skillPath) => {
        expect({ value, valid: validateSkill(skillPath).valid }).toEqual({ value, valid })
      })
    }
  }
})

test("boolean field errors name the value that was read", () => {
  const cases = [
    ["disable-model-invocation: |\n  maybe", "'disable-model-invocation': maybe."],
    ["disable-model-invocation: # hide", "'disable-model-invocation': (empty)."],
    ["disable-model-invocation: 2", "'disable-model-invocation': 2."],
    ["metadata:\n  opencode/autoinvoke: maybe", "'metadata.opencode/autoinvoke': maybe."],
    ["metadata:\n  opencode/autoinvoke:", "'metadata.opencode/autoinvoke': (empty)."],
  ]
  for (const [entry, expected] of cases) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
${entry}`,
      (skillPath) => expect(validateSkill(skillPath).message).toContain(expected),
    )
  }
})

test("malformed YAML in another field does not change how the boolean is read", () => {
  const cases = [
    ["true", true],
    ["1.0", true],
    ["\n  true", true],
    ["maybe", false],
    [`"true" extra`, false],
  ] as const
  for (const [value, valid] of cases) {
    withSkill(
      `name: pdf-reader
description: [PDF] Use for PDF files, reading and extracting.
disable-model-invocation: ${value}`,
      (skillPath) => expect({ value, valid: validateSkill(skillPath).valid }).toEqual({ value, valid }),
    )
  }
})

test("a colon in a trailing comment or a quoted value is not an unquoted colon", () => {
  const entries = [
    "name: pdf-reader # note: internal\ndescription: Use for PDF files.",
    "name: pdf-reader\ndescription: Use for PDF files. # note: internal",
    `name: pdf-reader\ndescription: "Use for: PDF files." # note: internal`,
    `name: pdf-reader\ndescription: "Use for \\"PDF\\": reading."`,
    `name: pdf-reader\ndescription: 'It''s for: PDF files.'`,
    "name: pdf-reader\ndescription: Use for PDF files.\ndisable-model-invocation: true # hide: yes",
  ]
  for (const entry of entries) {
    withSkill(entry, (skillPath) => {
      expect({ entry, result: validateSkill(skillPath) }).toEqual({
        entry,
        result: { valid: true, message: "Skill is valid!" },
      })
    })
  }
  withSkill("name: pdf-reader\ndescription: Use for: PDF files. # note", (skillPath) => {
    expect(validateSkill(skillPath).message).toContain("unquoted values containing ': '")
  })
})

test("name and description checks read the value without quotes and comment", () => {
  withSkill(`name: "PDF Reader" # title\ndescription: Use for PDF files.`, (skillPath) => {
    expect(validateSkill(skillPath).message).toContain("Name 'PDF Reader' should be kebab-case")
  })
  withSkill("name: pdf-reader\ndescription: # todo", (skillPath) => {
    expect(validateSkill(skillPath).message).toBe("Missing 'description' in frontmatter")
  })
  withSkill("name: pdf-reader\ndescription: | # note\n  Use for PDF files.", (skillPath) => {
    expect(validateSkill(skillPath).valid).toBe(true)
  })
})

test("a quoted disable-model-invocation key is checked too", () => {
  for (const [value, valid] of [["true", true], ["maybe", false]] as const) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
"disable-model-invocation": ${value}`,
      (skillPath) => expect({ value, valid: validateSkill(skillPath).valid }).toEqual({ value, valid }),
    )
  }
})

test("a boolean field with a list or a self-referencing value fails without throwing", () => {
  for (const entry of [
    "disable-model-invocation: [true]",
    "disable-model-invocation: &a [*a]",
    "metadata:\n  opencode/autoinvoke: &a [*a]",
  ]) {
    withSkill(
      `name: pdf-reader
description: Use for PDF files, reading and extracting.
${entry}`,
      (skillPath) => expect(validateSkill(skillPath).message).toContain("Invalid value for"),
    )
  }
})

test("an unresolved alias in another field does not hide an invalid autoinvoke value", () => {
  for (const [value, valid] of [["false", true], ["1.0", true], ["maybe", false]] as const) {
    withSkill(
      `name: pdf-reader
description: *Use* for PDF files after 10:30.
metadata:
  opencode/autoinvoke: ${value}`,
      (skillPath) => expect({ value, valid: validateSkill(skillPath).valid }).toEqual({ value, valid }),
    )
  }
})

test("a block description is read with one-space indentation and past blank lines", () => {
  for (const [text, message] of [
    [" Use for PDF files.", "Skill is valid!"],
    ["\n  Use for PDF files.", "Skill is valid!"],
    ["  Use for PDF files.\n\n  Not for <b>.", "Description cannot contain angle brackets (< or >)"],
  ]) {
    withSkill(`name: pdf-reader\ndescription: |\n${text}\nlicense: MIT`, (skillPath) =>
      expect(validateSkill(skillPath).message).toBe(message),
    )
  }
})

test("frontmatter that OpenCode cannot load fails, with the field and line", () => {
  for (const [entries, expected] of [
    [`metadata:\n  opencode/autoinvoke: "false" extra`, "value for 'metadata' on line 4: not valid YAML"],
    ["metadata:\n  opencode/autoinvoke: *missing", "value for 'metadata' on line 4: not valid YAML"],
    ["metadata:\n  opencode/autoinvoke: false\n  note: [PDF] files", "value for 'metadata' on line 4: not valid YAML"],
    ["compatibility: >-\n  Node 18\nlicense: *MIT", "value for 'license' on line 6: not valid YAML"],
    ["license: MIT\nlicense: ISC", "Invalid frontmatter: not valid YAML (duplicated mapping key)"],
  ]) {
    withSkill(
      `name: pdf-reader\ndescription: Use for PDF files, reading and extracting.\n${entries}`,
      (skillPath) => expect(validateSkill(skillPath).message).toContain(expected),
    )
  }
})

test("a leading tag passes only where OpenCode turns the value into text", () => {
  for (const [entries, message] of [
    ["description: [PDF] Use for PDF files, see #12", "Skill is valid!"],
    ["description: [Issue#12] Use for PDF files", "Skill is valid!"],
    ["description: [Issue #12] Use for PDF files", "value for 'description' on line 3: not valid YAML"],
    ["description: [PDF} Use for PDF files", "value for 'description' on line 3: not valid YAML"],
    ["description: [PDF] Use for PDF files\nlicense: [MIT #2] text", "value for 'license' on line 4: not valid YAML"],
    ["description: ['PDF''s] files']\nlicense: [MIT] text", "Invalid value for 'description': the runtime needs text"],
    ["description: Use for PDF files\nallowed-tools: [Read,\nWrite]\nlicense: [MIT] text", "Skill is valid!"],
  ]) {
    withSkill(`name: pdf-reader\n${entries}`, (skillPath) =>
      expect(validateSkill(skillPath).message).toContain(message),
    )
  }
})

test("a name or description that OpenCode does not read as text fails", () => {
  for (const [frontmatter, key] of [
    ["name: pdf-reader\ndescription: [TODO: Complete explanation of what the skill does.]", "description"],
    ["name: pdf-reader\ndescription: {Use for: PDF files}", "description"],
    ["name: pdf-reader\ndescription: 2026", "description"],
    ["name: true\ndescription: Use for PDF files.", "name"],
  ]) {
    withSkill(frontmatter, (skillPath) =>
      expect(validateSkill(skillPath).message).toContain(`Invalid value for '${key}': the runtime needs text`),
    )
  }
})

test("a value that OpenCode repairs does not change how other fields are read", () => {
  for (const [entries, message] of [
    [`allowed-tools: [Read, "Bash(git: *)"] # note: x`, "Skill is valid!"],
    [`metadata: {\n  "a": "b: c"\n}`, "Skill is valid!"],
    ["disable-model-invocation: 0x1", "Skill is valid!"],
    ["metadata:\n  note: *missing", "value for 'metadata' on line 4: not valid YAML"],
    ["compatibility: Needs git: 2.40", "Invalid frontmatter value for 'compatibility' on line 4"],
  ]) {
    withSkill(`name: pdf-reader\ndescription: [PDF] Use it for "a [b] c" files.\n${entries}`, (skillPath) =>
      expect(validateSkill(skillPath).message).toContain(message),
    )
  }
})

test("wrapped quotes, lists and maps that contain ': ' pass when the YAML is valid", () => {
  for (const frontmatter of [
    "description: 'Use when: the user asks about PDF files, or\n  needs to merge them.'",
    "description: Use for PDF files.\nallowed-tools: [Read, Write] # note: x",
    `description: Use for PDF files.\nallowed-tools: [Read, "Bash(git: *)"]`,
    "description: Use for PDF files.\nmetadata: {} # note: x",
  ]) {
    withSkill(`name: pdf-reader\n${frontmatter}`, (skillPath) =>
      expect(validateSkill(skillPath).message).toBe("Skill is valid!"),
    )
  }
})

test("description checks read the whole wrapped or folded text", () => {
  const paragraph = "a".repeat(200)
  const folded = (lines: string[]) => `description: >\n${lines.map((line) => `  ${line}`).join("\n\n")}`
  for (const [frontmatter, message] of [
    ["description: Use for PDF files,\n  not for <b>.", "Description cannot contain angle brackets (< or >)"],
    // Five paragraphs and four breaks: 1024 characters.
    [folded([...Array(4).fill(paragraph), "a".repeat(220)]), "Skill is valid!"],
    [folded([...Array(4).fill(paragraph), "a".repeat(221)]), "Description is too long (1025 characters). Maximum is 1024 characters."],
  ]) {
    withSkill(`name: pdf-reader\n${frontmatter}`, (skillPath) =>
      expect(validateSkill(skillPath).message).toBe(message),
    )
  }
})
