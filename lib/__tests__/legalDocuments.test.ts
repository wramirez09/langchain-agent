import {
  TERMS_OF_SERVICE,
  PRIVACY_POLICY,
  AI_SUBSCRIPTION_AGREEMENT,
} from '../legalDocuments'

describe('legalDocuments', () => {
  it('TERMS_OF_SERVICE has expected sections and HIPAA notice', () => {
    expect(TERMS_OF_SERVICE).toMatch(/# Terms of Service/)
    expect(TERMS_OF_SERVICE).toMatch(/HIPAA Compliance and Data Use/)
    expect(TERMS_OF_SERVICE).toMatch(/Limitation of Liability/i)
    expect(TERMS_OF_SERVICE).toMatch(/sales@notedoctor.ai/i)
  })

  it('PRIVACY_POLICY mentions PHI prohibition and GDPR rights', () => {
    expect(PRIVACY_POLICY).toMatch(/# Privacy Policy/)
    expect(PRIVACY_POLICY).toMatch(/PHI Prohibition/)
    expect(PRIVACY_POLICY).toMatch(/GDPR/)
  })

  it('AI_SUBSCRIPTION_AGREEMENT references NoteDoctorAi LLC', () => {
    expect(AI_SUBSCRIPTION_AGREEMENT).toMatch(/NoteDoctorAi\s?LLC/i)
    expect(AI_SUBSCRIPTION_AGREEMENT).toMatch(/Subscription Agreement/)
  })

  it('describes the shared five-month allowance in both agreements', () => {
    for (const doc of [TERMS_OF_SERVICE, AI_SUBSCRIPTION_AGREEMENT]) {
      expect(doc).toContain('5 queries per month for 5 consecutive months from account signup')
      expect(doc).toContain('Screenings, follow-up questions and API or MCP lookups')
      expect(doc).toContain('does not convert automatically')
    }
  })

  it('all docs are non-empty strings', () => {
    for (const d of [TERMS_OF_SERVICE, PRIVACY_POLICY, AI_SUBSCRIPTION_AGREEMENT]) {
      expect(typeof d).toBe('string')
      expect(d.length).toBeGreaterThan(100)
    }
  })
})
