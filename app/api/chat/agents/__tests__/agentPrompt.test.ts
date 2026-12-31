import {
  AGENT_SYSTEM_CONTENT,
  CHAT_SYSTEM_CONTENT,
  agentPrompt,
  buildAgentSystemContent,
} from '../agentPrompt'
import { ARTIFACT_JSON_EXAMPLE } from '@/lib/priorAuth/artifactSchema'
import { WRITE_ONCE_JSON_EXAMPLE } from '@/lib/priorAuth/writeOnce'

describe('AGENT_SYSTEM_CONTENT', () => {
  it('enforces HIPAA / PHI removal', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/HIPAA Compliance/i)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Patient names, initials/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/remove all patient identifying information/)
  })

  it('describes the conditional Medicare vs Commercial workflow', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/commercial_guidelines_search/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/ncd_coverage_search/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/local_lcd_search/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/local_coverage_article_search/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/policy_content_extractor/)
  })

  it('asks for the guideline set instead of guessing when chat omits it', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/If `Guidelines` is missing, ask before searching/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/do NOT guess and do NOT call any tools/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Should I check Medicare or Commercial guidelines/)
  })

  it('lets a clarifying question through the JSON-only artifact rule', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/ONLY exception is a clarifying question/)
  })

  it('scopes policy_content_extractor to Medicare non-CMS URLs only', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/It is a Medicare-only tool/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/never for Commercial results/)
    // The old catch-all ("For any policies, guidelines, or articles found")
    // contradicted Step 3 and the Commercial rule.
    expect(AGENT_SYSTEM_CONTENT).not.toMatch(/For any policies, guidelines, or articles found/)
  })

  it('passes request context to medicare_policy_detail so long code lists are ranked', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/request's `diagnosis`, `treatment`, and any user-supplied `icd10`/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Prefer an LCA \("article"\)/)
  })

  it('tells the agent to use the codes medicare_multi_search attaches', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/when the output has an `articleCodes` object/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/never report "no codes" when it is present/)
  })

  it('tells the agent to skip Medicare matches for a different body region', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Do NOT select a match whose `matchedOn` contains "anatomy:mismatch"/)
  })

  it('keeps commercial source confidentiality rules', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Commercial Guidelines Confidentiality/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Never mention tool names, URLs/)
  })

  it('mandates the structured JSON artifact output', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/PriorAuthArtifact schema/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/single JSON object/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Prior Authorization Summary for \[Treatment\]/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/`priorAuthRequired`/)
  })

  it('includes the legal disclaimer requirement', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/`disclaimer`/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/does not guarantee approval/)
  })
})

describe('writing each repeat once', () => {
  it('is on by default', () => {
    expect(AGENT_SYSTEM_CONTENT).toBe(buildAgentSystemContent(true))
    expect(AGENT_SYSTEM_CONTENT).toContain(WRITE_ONCE_JSON_EXAMPLE)
  })

  it('asks for the full text whenever the two copies would differ', () => {
    expect(AGENT_SYSTEM_CONTENT).toMatch(/whenever ANYTHING in its detail, status or sub-criteria would differ/)
    expect(AGENT_SYSTEM_CONTENT).toMatch(/Never shorten, merge, reword or drop anything/)
  })

  it('leaves no trace when switched off', () => {
    const old = buildAgentSystemContent(false)
    expect(old).toContain(ARTIFACT_JSON_EXAMPLE)
    expect(old).not.toMatch(/`ref`|\{ title, ref \}|on a single line/)
    expect(old).toContain('suggestedCpt?: [{code,label}]')
  })

  it('does not touch the research rules or /chat', () => {
    const research = (p: string) => p.slice(0, p.indexOf('**4. '))
    expect(research(buildAgentSystemContent(true))).toBe(research(buildAgentSystemContent(false)))
    expect(CHAT_SYSTEM_CONTENT).not.toMatch(/`ref`/)
  })
})

// /chat and /agents do identical research and differ only in rendering. If the
// research half ever diverges, /chat quietly becomes the less grounded surface
// — which is exactly the failure these tests exist to prevent.
describe('CHAT_SYSTEM_CONTENT', () => {
  const researchRules = [
    /HIPAA Compliance/i,
    /remove all patient identifying information/,
    /commercial_guidelines_search/,
    /ncd_coverage_search/,
    /medicare_multi_search/,
    /Commercial Guidelines Confidentiality/,
    /Reproduce the guideline's criteria in FULL/,
    /Reconcile to the MOST SPECIFIC criteria/,
    /Scope codes to the requested procedure/,
    /Scoping NEVER empties the code lists/,
    /If `Guidelines` is missing, ask before searching/,
    /It is a Medicare-only tool/,
  ]

  it.each(researchRules)('carries the same research rule as /agents: %s', (rule) => {
    expect(CHAT_SYSTEM_CONTENT).toMatch(rule)
    expect(AGENT_SYSTEM_CONTENT).toMatch(rule)
  })

  it('asks for markdown, not the JSON artifact', () => {
    expect(CHAT_SYSTEM_CONTENT).toMatch(/Present Comprehensive Findings/)
    expect(CHAT_SYSTEM_CONTENT).toMatch(/Return markdown only/)
    expect(CHAT_SYSTEM_CONTENT).not.toMatch(/PriorAuthArtifact schema/)
    expect(CHAT_SYSTEM_CONTENT).not.toMatch(/prior-auth-summary/)
  })

  it('shares one research section with the agent prompt, byte for byte', () => {
    const research = (prompt: string) => prompt.slice(0, prompt.indexOf('**4. '))
    expect(research(CHAT_SYSTEM_CONTENT)).toBe(research(AGENT_SYSTEM_CONTENT))
    expect(research(CHAT_SYSTEM_CONTENT).length).toBeGreaterThan(1000)
  })
})

describe('agentPrompt template', () => {
  it('exports a valid ChatPromptTemplate-like object', () => {
    expect(agentPrompt).toBeTruthy()
    expect(typeof (agentPrompt as any).formatMessages).toBe('function')
  })
})
