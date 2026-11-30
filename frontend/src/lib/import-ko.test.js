import { describe, expect, it } from 'vitest'
import { parseWorkoutCSV, detectSource, parseCSV, localStamp } from './import-csv.js'
import { matchKoreanExercise, koBodyPart, KO_SOURCE } from './import-ko.js'

// Rows in the shape of a real export (Korean names, one row per set, the session's start in UTC on
// every row, "-" for an empty cell, distance in km under a "(m)" header).
const KO_LOG = [
  'Date,Exercise,Weight(kg),Reps,Duration(s),Distance(m),Rpe,Set type,Grip type',
  '2026-02-02T21:33:15.227147Z,스미스 머신 벤치 프레스,28.12,10,-,-,-,일반,노멀',
  '2026-02-02T21:33:15.227147Z,스미스 머신 벤치 프레스,28.12,7,-,-,-,실패,노멀',
  '2026-02-02T21:33:15.227147Z,랫 풀 다운,12.47,10,-,-,-,일반,노멀',
  '2026-02-02T21:33:15.227147Z,아스날 숄더 프레스 뉴트럴 그립,20,10,-,-,-,일반,노멀',
  '2026-02-02T21:33:15.227147Z,아스날 숄더 프레스 오버 그립,20,10,-,-,-,일반,노멀',
  '2026-02-02T23:54:20.660342Z,덤벨 해머 컬,3.18,10,-,-,-,일반,노멀',
  '2026-02-02T23:54:20.660342Z,레버 원 암 레터럴 하이 로우,25,10,-,-,-,보조,노멀',
  '2026-02-02T23:54:20.660342Z,싸이클,-,-,330,1.52,-,일반,노멀',
].join('\n')

describe('the Korean log', () => {
  const parsed = parseWorkoutCSV(KO_LOG, { unit: 'kg' })
  const sets = parsed.workouts.flatMap(w => w.entries.flatMap(e => e.sets))

  it('is recognised by its header', () => {
    expect(detectSource(parseCSV(KO_LOG)[0])).toBe(KO_SOURCE)
    expect(parsed.source).toBe(KO_SOURCE)
  })

  it('keeps two sessions on one day apart', () => {
    expect(parsed.workouts).toHaveLength(2)
  })

  it('reads the UTC stamp as the local day', () => {
    const local = new Date('2026-02-02T21:33:15.227147Z')
    const day = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`
    expect(parsed.workouts[0].d).toBe(day)
  })

  it('matches Korean names to the catalogue', () => {
    const ids = parsed.workouts.flatMap(w => w.entries.map(e => e.id))
    expect(ids).toContain('0748')   // 스미스 머신 벤치 프레스, the catalogue's own Korean name
    expect(ids).toContain('2330')   // 랫 풀 다운, from the curated table
    expect(ids).toContain('0313')   // 덤벨 해머 컬
    expect(ids).toContain('1356')   // 레버 원 암 레터럴 하이 로우
  })

  it('keeps a named machine as its own exercise, one per grip, with the right body part', () => {
    expect(parsed.customEx.map(c => c.n).sort()).toEqual(['아스날 숄더 프레스 뉴트럴 그립', '아스날 숄더 프레스 오버 그립'])
    expect(parsed.customEx.every(c => c.bp === 'shoulders')).toBe(true)
  })

  it('reads 실패 as a failure set and keeps 보조 as the set note', () => {
    expect(sets.filter(s => s.failure)).toHaveLength(1)
    expect(sets.filter(s => s.note === '보조')).toHaveLength(1)
  })

  it('reads the distance column as kilometres', () => {
    const ride = sets.find(s => s.min !== undefined)
    expect(ride.min).toBe(5.5)
    expect(ride.speed).toBe(16.6)
  })
})

describe('Korean names', () => {
  it('match without caring about spaces', () => {
    expect(matchKoreanExercise('랫풀다운')).toBe(matchKoreanExercise('랫 풀 다운'))
  })
  it('stay your own when the name is a specific machine', () => {
    expect(matchKoreanExercise('해머 MTS 숄더 프레스')).toBeNull()
  })
  it('give a body part, abs before legs', () => {
    expect(koBodyPart('행잉 레그 레이즈')).toBe('waist')
    expect(koBodyPart('불가리안 스쿼트')).toBe('upper legs')
    expect(koBodyPart('케이블 딥스')).toBe('upper arms')
  })
})

describe('localStamp', () => {
  it('leaves a time without a zone alone', () => {
    expect(localStamp('2026-02-02 21:33')).toBe('2026-02-02 21:33')
  })
})
