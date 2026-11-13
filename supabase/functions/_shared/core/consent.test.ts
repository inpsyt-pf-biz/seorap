import { assertEquals } from '@std/assert'
import { consentGiven, consentNeeded, isTermsDoc, publishProblems, termsTextProblems } from './consent.ts'

// 예: 1판(처음) → 2판(내용 바뀜, 다시 동의받기) → 3판(표기만 고침). current = 3, required = 2
Deno.test('서랍 이용 동의: 동의한 적 없거나, 다시 동의받기로 게시한 판보다 낮은 판에 동의했으면 다시 묻는다', () => {
  assertEquals(consentNeeded(null, 2), true)
  assertEquals(consentNeeded(1, 2), true)
  assertEquals(consentNeeded(2, 2), false) // 2판에 동의한 고객은 3판(표기만 고침)이 나와도 다시 묻지 않는다
  assertEquals(consentNeeded(3, 2), false)
  assertEquals(consentNeeded(null, 0), false) // 게시한 판이 없으면 묻지 않는다
})

Deno.test('서랍 이용 동의: 요청에 실린 판이 지금 보이는 판일 때만 동의로 본다', () => {
  assertEquals(consentGiven(3, 3), true)
  assertEquals(consentGiven(2, 3), false) // 옛 판을 띄워 둔 화면
  assertEquals(consentGiven('3', 3), false)
  assertEquals(consentGiven(true, 3), false)
  assertEquals(consentGiven(undefined, 3), false)
  assertEquals(consentGiven(0, 0), false)
})

Deno.test('서랍 약관: 문서는 두 가지뿐이고, 제목·본문은 비거나 너무 길면 안 된다', () => {
  assertEquals([isTermsDoc('owner_consent'), isTermsDoc('privacy_policy'), isTermsDoc('terms'), isTermsDoc(1)], [true, true, false, false])
  assertEquals(termsTextProblems('owner_consent', { title: '동의', body: '본문' }), [])
  assertEquals(termsTextProblems('owner_consent', { title: ' ', body: '' }), ['title', 'body'])
  assertEquals(termsTextProblems('owner_consent', { title: '가'.repeat(61), body: '가'.repeat(3001) }), ['title', 'body'])
  assertEquals(termsTextProblems('privacy_policy', { title: '처리방침', body: '가'.repeat(3001) }), []) // 처리방침은 길어도 된다
})

Deno.test('서랍 약관 게시: 바뀐 점은 필수, 동의 문서는 다시 동의받을지를 고르고, 처리방침은 시행일을 적는다', () => {
  const text = { title: '동의', body: '본문' }
  const prev = { title: '동의', body: '옛 본문' }
  assertEquals(publishProblems('owner_consent', { ...text, changeNote: '보관 기간 추가', reconsent: true }, prev), [])
  assertEquals(publishProblems('owner_consent', { ...text, changeNote: '오탈자', reconsent: false }, prev), [])
  assertEquals(publishProblems('owner_consent', { ...text, changeNote: ' ', reconsent: true }, prev), ['changeNote'])
  assertEquals(publishProblems('owner_consent', { ...text, changeNote: '추가' }, prev), ['reconsent'])
  // 첫 판은 다시 묻지 않기로 게시할 수 없다 (모두가 처음 동의하는 판이다)
  assertEquals(publishProblems('owner_consent', { ...text, changeNote: '처음', reconsent: false }, null), ['reconsent'])
  assertEquals(publishProblems('privacy_policy', { ...text, changeNote: '처음', effectiveOn: '2026-12-01' }, null), [])
  assertEquals(publishProblems('privacy_policy', { ...text, changeNote: '처음' }, null), ['effectiveOn'])
  assertEquals(publishProblems('privacy_policy', { ...text, changeNote: '처음', effectiveOn: '12월 1일' }, null), ['effectiveOn'])
})

Deno.test('서랍 약관 게시: 제목과 본문이 지난 판과 똑같으면 게시하지 않는다', () => {
  const same = { title: '동의', body: '본문' }
  assertEquals(publishProblems('owner_consent', { title: ' 동의 ', body: '본문\n', changeNote: '다시', reconsent: true }, same), ['same'])
})
