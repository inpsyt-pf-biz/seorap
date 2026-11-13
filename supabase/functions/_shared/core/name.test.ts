import { assertEquals, assertNotEquals } from '@std/assert'
import { nameKey, normalizeName } from './name.ts'

// 11-11 건우님: " 김건우" "김건우 " "김 건우"는 같은 사람. 외국 이름은 띄어쓰기를 지워 보여 주면 안 된다
Deno.test('보여 줄 이름: 한글 이름은 띄어쓰기를 모두 지운다', () => {
  for (const s of [' 김건우', '김건우 ', '김 건우', ' 김  건 우 ', '김　건우', '김 건우', '김​건우', '﻿김건우']) {
    assertEquals(normalizeName(s), '김건우', JSON.stringify(s))
  }
  // 자모를 풀어 쓴 입력(맥 등)도 같은 글자로 모은다
  assertEquals(normalizeName('김건우'.normalize('NFD')), '김건우')
  assertEquals(normalizeName('남궁 민수'), '남궁민수')
})

Deno.test('보여 줄 이름: 다른 문자가 섞인 이름은 띄어쓰기를 하나로만 줄이고 대소문자는 그대로 둔다', () => {
  assertEquals(normalizeName('  John   Smith '), 'John Smith')
  assertEquals(normalizeName('Nguyen　Van An'), 'Nguyen Van An')
  assertEquals(normalizeName('Ｊｏｈｎ Ｓｍｉｔｈ'), 'John Smith') // 전각 글자
  assertEquals(normalizeName('김 John'), '김 John')
  assertEquals(normalizeName('Mary-Jane O\'Neil'), 'Mary-Jane O\'Neil')
})

Deno.test('보여 줄 이름: 비었거나 너무 길면 없음', () => {
  assertEquals(normalizeName(''), null)
  assertEquals(normalizeName('  ​ '), null)
  assertEquals(normalizeName('가'.repeat(51)), null)
})

Deno.test('비교 열쇠: 띄어쓰기·대소문자·구분 기호 차이는 같은 사람으로 본다', () => {
  assertEquals(nameKey('김 건우'), nameKey('김건우'))
  assertEquals(nameKey(' 김건우 '), '김건우')
  assertEquals(nameKey('John Smith'), nameKey('JOHN SMITH'))
  assertEquals(nameKey('John Smith'), nameKey('JohnSmith'))
  assertEquals(nameKey('Mary-Jane'), nameKey('Mary Jane'))
  assertEquals(nameKey('마이클·잭슨'), nameKey('마이클 잭슨'))
  assertEquals(nameKey('마이클ㆍ잭슨'), nameKey('마이클잭슨')) // 천지인 자판의 가운뎃점
})

Deno.test('비교 열쇠: 글자가 다르면 다른 사람이고, 빈 이름은 빈 열쇠', () => {
  assertNotEquals(nameKey('김건우'), nameKey('김건후'))
  assertNotEquals(nameKey('John Smith'), nameKey('Smith John')) // 순서가 바뀐 이름은 같은 사람으로 보지 않는다
  assertEquals(nameKey('   '), '')
})
