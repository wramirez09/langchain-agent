import { bodyRegions, isAnatomyWord, regionFit } from '../anatomy'

const regions = (t?: string) => [...bodyRegions(t)].sort()

describe('bodyRegions', () => {
  it.each([
    ['Magnetic Resonance Imaging (MRI) of the knee', ['lower_extremity']],
    ['Billing and Coding: Magnetic Resonance Imaging of the Head and Neck', ['head_neck']],
    ['Billing and Coding: MRI of the Lower Extremities', ['lower_extremity']],
    ['Lumbar spine MRI for radiculopathy', ['spine']],
    ['Screening mammography', ['breast']],
    ['CT of the abdomen and pelvis', ['abdomen_pelvis']],
    ['Rotator cuff tear, right shoulder', ['upper_extremity']],
  ])('%s', (text, expected) => {
    expect(regions(text)).toEqual(expected)
  })

  it('reads anatomical phrases before single words', () => {
    // a hip fracture, not the neck
    expect(regions('Displaced femoral neck fracture')).toEqual(['lower_extremity'])
    expect(regions('fracture of the neck of the femur')).toEqual(['lower_extremity'])
    expect(regions('humeral head avascular necrosis')).toEqual(['upper_extremity'])
    // spine, not chest
    expect(regions('thoracic spine compression fracture')).toEqual(['spine'])
  })

  it('treats a bare "extremity" as either limb', () => {
    expect(regions('Extremity Imaging')).toEqual(['lower_extremity', 'upper_extremity'])
  })

  it('finds nothing in generic or ambiguous text', () => {
    expect(regions('Magnetic Resonance Angiography')).toEqual([])
    // cervix or cervical spine â€” ambiguous, so neither
    expect(regions('cervical')).toEqual([])
    expect(regions('headache and handling')).toEqual([])
    expect(regions(undefined)).toEqual([])
  })

  it('keeps working across repeated calls (global regex state)', () => {
    for (let i = 0; i < 3; i++) {
      expect(regions('femoral neck fracture')).toEqual(['lower_extremity'])
    }
  })
})

describe('regionFit', () => {
  const knee = bodyRegions('MRI knee')
  it('matches when a region is shared', () => {
    expect(regionFit(knee, bodyRegions('MRI of the Lower Extremities'))).toBe('match')
    expect(regionFit(knee, bodyRegions('Extremity Imaging'))).toBe('match')
  })
  it('mismatches when the title names only other regions', () => {
    expect(regionFit(knee, bodyRegions('MRI of the Head and Neck'))).toBe('mismatch')
  })
  it('is unknown when either side names no region', () => {
    expect(regionFit(knee, bodyRegions('Magnetic Resonance Angiography'))).toBe('unknown')
    expect(regionFit(bodyRegions('MRI'), bodyRegions('MRI of the Head and Neck'))).toBe('unknown')
  })
})

describe('isAnatomyWord', () => {
  it('knows body parts and bare limbs, not procedures', () => {
    expect(isAnatomyWord('knee')).toBe(true)
    expect(isAnatomyWord('extremity')).toBe(true)
    expect(isAnatomyWord('mri')).toBe(false)
    expect(isAnatomyWord('orthoses')).toBe(false)
  })
})
