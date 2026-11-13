// 이름은 이 파일의 함수로만 다룬다 (주문 수집·전달·로그인·시드 공용). 11-11 건우님 결정, 01-plan §0
//
// 두 가지를 따로 만든다.
// - normalizeName: 저장하고 화면에 보여 줄 이름. 한글 이름은 띄어쓰기를 모두 지우고("김 건우" → "김건우"),
//   다른 문자가 섞인 이름(외국 이름)은 띄어쓰기를 하나로만 줄인다("John  Smith" → "John Smith"). 대소문자는 그대로 둔다.
// - nameKey: 같은 사람인지 비교할 때만 쓰는 열쇠. 띄어쓰기·대소문자·구분 기호(- . · ' ,)를 모두 무시한다.
//   서랍 열쇠(번호 + 이름)와 로그인 이름 비교가 이 값을 쓴다. 화면에는 보이지 않는다.
// 이름 순서가 바뀐 경우("Smith John")는 같은 사람으로 보지 않는다. 그런 서랍은 어드민에서 합친다.

const NAME_MAX = 50
// 보이지 않는 글자: 폭 없는 공백·방향 표시·단어 결합자·BOM·소프트 하이픈
const INVISIBLE = /[​-‏‪-‮⁠-⁤﻿­]/g
const HANGUL_ONLY = /^[\p{Script=Hangul} ]+$/u
// 비교할 때 무시하는 구분 기호: 하이픈류, 마침표, 쉼표, 따옴표, 가운뎃점(·・‧ㆍ, 첫가끝 아래아)
const SEPARATORS = /[\s\-‐-―.,'‘’`·・‧ㆍᆞ]/g

export function normalizeName(input: string): string | null {
  const s = input.normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
  if (!s || s.length > NAME_MAX) return null
  return HANGUL_ONLY.test(s) ? s.replace(/ /g, '') : s
}

export function nameKey(input: string): string {
  return (normalizeName(input) ?? '').replace(SEPARATORS, '').toLowerCase()
}
