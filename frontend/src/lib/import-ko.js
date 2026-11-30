// weight-anything exports (a "Grip type" column, one row per set, exercise names in Korean).
//
// The word-bag matcher in import-csv.js only reads a-z, so a Korean name came out empty and every
// lift landed as an exercise of your own filed under "upper legs". This reads them instead:
//   1. a curated table, checked name by name against the catalogue (below);
//   2. the catalogue's own Korean names (exercise-names/ko.js), compared without spaces;
//   3. nothing: the name stays your own, with a body part read from the Korean words.
//
// A name that points at a specific machine (a brand, a grip, an attachment) stays your own on
// purpose. Two machines that move the same way still load the muscles differently, and filing
// both under one catalogue entry would merge histories that should stay apart.

import KO from '../exercise-names/ko.js'
import { EXIDX, canonicalExId } from './exercises.js'

export const KO_SOURCE = 'weight-anything'

/** True when the header looks like that export: an exercise, a set type and a grip type. */
export const isKoreanLogHeader = normHeader =>
  normHeader.includes('exercise') && normHeader.includes('set type') && normHeader.includes('grip type')

export const hasHangul = s => /[ㄱ-ㆎ가-힣]/.test(String(s || ''))

const squash = s => String(s || '').replace(/\s+/g, '').toLowerCase()

// Checked against the catalogue one by one (English name and Korean name both read).
const KO_ALIAS = {
  '레그 레이즈': '1163',
  '랫 풀 다운': '2330',
  '라잉 덤벨 풀오버': '0375',
  '덤벨 인클라인 컬': '0318',
  '케이블 크로스오버 플라이': '1269',
  '어시스티드 머신 풀 업': '0017',
  '덤벨 트라이셉스 익스텐션': '0430',
  '케이블 페이스 풀': '0203',
  '머신 시티드 딥스': '1451',
  '밴드 풀 업': '0970',
  '원 암 덤벨 로우': '0292',
  '케이블 시티드 로우': '0861',
  '케이블 익스터널 로테이션': '0235',
  '케이블 사이드 레이즈': '0178',
  '스미스 머신 오버헤드 숄더 프레스': '0766',
  '네거티브 풀업': '7385',
  '맨몸 스쿼트': '3948',
  '덤벨 바이셉 컬': '0294',
  '머신 플라이': '0596',
  '케이블 트라이셉 푸시 다운': '0241',
  '인클라인 체스트 프레스': '1299',
  '머신 프리쳐 컬': '0592',
  '머신 와이드 풀 다운': '2665',
  '머신 티 바 로우': '0606',
  '머신 로우 로우': '4214',
  '머신 디클라인 벤치 프레스': '1300',
  '머신 리버스 플라이': '0602',
  '이지바 바이셉 컬': '0447',
  '머신 크런치': '1452',
  '원 암 머신 아이소 레터럴 로우': '1313',
  '레버 원 암 레터럴 하이 로우': '1356',
  '레그 익스텐션': '0585',
  '레그 프레스': '0739',
  '스텝 밀': '2311',
  '싸이클': '2138',
  '시티드 바벨 비하인드 넥 프레스': '0086',
  '인클라인 트레드밀': '3666',
  '힙 어브덕션': '0597',
  '힙 어덕션': '0598',
  '덤벨 인클라인 T-레이즈': '3542',
  '덤벨 인클라인 플라이': '0319',
  // Confirmed by the lifter, 2026-11-30:
  '케이블 로프 트라이셉 익스텐션': '0200',  // standing, high pulley, rope pushed down (not overhead)
  '케이블 체스트 프레스': '3359',            // standing split stance, no bench, pressed straight forward
  '머신 레그 프레스': '2267',                // seated horizontal (NewTech A-SLP); 레그 프레스 stays the 45° sled
  // The catalogue spells "머신 체스트프레스" twice (0576, 0577); the first is the one meant.
  '머신 체스트 프레스': '0576',
}

// Your own on purpose, each with the body part it works. Either the name is a specific machine
// (brand, grip, attachment), or the catalogue has more than one movement it could be and a
// guess would file the history under the wrong lift. The import summary lets you pick one.
const KO_OWN = {
  '케이블 리어 델트 플라이': 'shoulders',
  '프론트 로우': 'back',
  '원 암 머신 프리쳐 컬': 'upper arms',
  '플레이트 숄더 프레스': 'shoulders',
  '머신 인클라인 벤치 프레스': 'chest',          // logged apart from 인클라인 체스트 프레스
  '맥 그립 랫 풀 다운': 'back',
  '브이 스쿼트': 'upper legs',
  '아스날 숄더 프레스 뉴트럴 그립': 'shoulders',
  '아스날 숄더 프레스 오버 그립': 'shoulders',
  '해머 MTS 숄더 프레스': 'shoulders',
  '케이블 딥스': 'upper arms',
}

const ALIAS = new Map(Object.entries(KO_ALIAS).map(([k, v]) => [squash(k), v]))
const OWN = new Map(Object.entries(KO_OWN).map(([k, v]) => [squash(k), v]))

let KO_IDX = null
function koIndex() {
  if (KO_IDX) return KO_IDX
  KO_IDX = new Map()
  // Lowest id first, so a name the catalogue spells twice resolves the same way every time.
  for (const id of Object.keys(KO).sort()) {
    const k = squash(KO[id])
    if (!KO_IDX.has(k) && EXIDX[id]) KO_IDX.set(k, id)
  }
  return KO_IDX
}

/** The catalogue id a Korean name means, or null (keep it as your own). */
export function matchKoreanExercise(name) {
  const k = squash(name)
  if (!k || OWN.has(k)) return null
  const aliased = ALIAS.get(k)
  if (aliased && EXIDX[aliased]) return canonicalExId(aliased)
  const id = koIndex().get(k)
  return id ? canonicalExId(id) : null
}

// Words in the name -> body part, for an exercise of your own. First match wins, so the
// specific words come before the general ones ("레그 레이즈" is abs, not legs).
const KO_BP = [
  [/레그레이즈|크런치|싯업|플랭크|복근/, 'waist'],
  [/트레드밀|싸이클|사이클|자전거|스텝밀|로잉머신|러닝|걷기/, 'cardio'],
  [/카프/, 'lower legs'],
  [/숄더|레이즈|델트|페이스풀|비하인드넥|밀리터리/, 'shoulders'],
  [/컬|트라이셉|삼두|이두|딥스|푸시다운|킥백/, 'upper arms'],
  [/체스트|벤치|플라이|푸시업|가슴/, 'chest'],
  [/로우|풀다운|풀업|친업|풀오버|데드리프트/, 'back'],
  [/스쿼트|런지|레그|힙|둔근|햄스트링/, 'upper legs'],
]

/** The body part a Korean name works, or null. */
export function koBodyPart(name) {
  const k = squash(name)
  if (OWN.has(k)) return OWN.get(k)
  return (KO_BP.find(([re]) => re.test(k)) || [])[1] || null
}

// The export's set types. 보조 is a set finished with help (a spotter, a push); the app has no
// field for that, so it rides along as the set's note rather than being dropped.
export const koSetType = v => {
  const s = String(v || '').trim()
  if (s === '실패') return 'failure'
  if (s === '워밍업' || s === '웜업') return 'warmup'
  if (s === '드롭') return 'drop'
  if (s === '보조') return 'assisted'
  return 'normal'
}
export const KO_ASSISTED_NOTE = '보조'
