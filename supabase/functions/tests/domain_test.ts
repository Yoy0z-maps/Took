import { assertEquals as eq, assertThrows } from "@std/assert";
import { commonPromptSeq, nextOpening } from "../api/domain/schedule.ts";
import { assignOrder, planRoles } from "../api/domain/relay.ts";
import { canonicalCode, generateCode } from "../api/domain/joinCode.ts";
import { isCorrect } from "../api/domain/text.ts";
import { nudgeAvailableAt } from "../api/domain/nudge.ts";
import type { Content } from "../api/domain/types.ts";
import { type Candidate, pickWeek } from "../api/services/prompts.ts";

Deno.test("가운데는 모두 그리고 마지막만 맞힌다", () => {
  eq(planRoles(2, "PROMPT"), ["DRAW", "GUESS"]);
  eq(planRoles(3, "PROMPT"), ["DRAW", "DRAW", "GUESS"]);
  eq(planRoles(5, "DRAWING"), ["DRAW", "DRAW", "DRAW", "DRAW", "GUESS"]);
  eq(planRoles(1, "DRAWING"), ["GUESS"]);
  // 맞힐 그림이 없으면 끝낼 수 없다.
  for (const first of ["PROMPT", "TEXT"] as Content[]) eq(planRoles(1, first), null);
  eq(planRoles(0, "DRAWING"), null);
});

Deno.test("제시어를 본 사람은 가능하면 추측하지 않는다", () => {
  for (let i = 0; i < 200; i++) {
    eq(assignOrder(["a", "b", "c"], new Set(["a", "b"]), Math.random)[2], "c");
    eq(assignOrder(["a", "b"], new Set(["a", "b"]), Math.random).sort(), ["a", "b"]);
  }
});

Deno.test("공개 시각과 공통 번호는 한국 날짜 기준", () => {
  const kst = (s: string) => new Date(`${s}+09:00`);
  eq(nextOpening(kst("2026-12-28T23:59:00")), kst("2026-12-29T09:00:00"));
  eq(nextOpening(kst("2026-12-29T00:01:00")), kst("2026-12-30T09:00:00"));
  eq(commonPromptSeq(kst("2026-12-28T00:00:00"), "2026-12-28"), 1);
  eq(commonPromptSeq(kst("2026-12-30T00:01:00"), "2026-12-28"), 3);
  eq(commonPromptSeq(kst("2026-12-01T12:00:00"), "2026-12-28"), 1);
});

Deno.test("정답, 코드, 툭! 간격", () => {
  eq(isCorrect(" 졸린사자! ", "졸린 사자", []), true);
  eq(isCorrect("잠 오는 사자", "졸린 사자", ["잠오는 사자"]), true);
  eq(isCorrect("사자", "졸린 사자", []), false);
  eq(isCorrect("!!", "졸린 사자", []), false);
  eq(/^[A-HJKMNP-Z2-9]{6}$/.test(generateCode()), true);
  eq(canonicalCode(" ab-c 234 "), "ABC234");
  const [start, hour] = [new Date(0), 3_600_000];
  eq(nudgeAvailableAt(start, null), new Date(hour));
  eq(nudgeAvailableAt(start, new Date(3 * hour)), new Date(4 * hour));
});

Deno.test("주간 제시어는 형식과 중복을 거르고 번갈아 놓는다", () => {
  const make = (difficulty: Candidate["difficulty"], ...texts: string[]) =>
    texts.map((text): Candidate => ({ text, difficulty, aliases: [] }));
  const easy = make("EASY", "문어", "두 단어", "우산", "우산", "감자", "로봇", "사자");
  const normal = make("NORMAL", "하나", "졸린 곰", "화난 무", "작은 배", "큰 별");
  eq(pickWeek([...easy, ...normal], ["문어"]).map((c) => c.text), [
    "우산",
    "졸린 곰",
    "감자",
    "화난 무",
    "로봇",
    "작은 배",
    "사자",
  ]);
  assertThrows(() => pickWeek(easy, []));
});
