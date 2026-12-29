import { assertEquals as eq, assertThrows } from "@std/assert";
import { commonPromptSeq, nextOpening } from "../api/domain/schedule.ts";
import { assignOrder, planRoles, replanRoles } from "../api/domain/relay.ts";
import { canonicalCode, generateCode } from "../api/domain/joinCode.ts";
import { isCorrect, reveals } from "../api/domain/text.ts";
import { nudgeAvailableAt } from "../api/domain/nudge.ts";
import { type Content, outputOf } from "../api/domain/types.ts";
import { type Candidate, pickWeek } from "../api/services/prompts.ts";

Deno.test("인원별 역할", () => {
  eq(planRoles(2, "PROMPT"), ["DRAW", "GUESS"]);
  eq(planRoles(3, "PROMPT"), ["HINT", "DRAW", "GUESS"]);
  eq(planRoles(4, "PROMPT"), ["DRAW", "DESCRIBE", "DRAW", "GUESS"]);
  eq(planRoles(5, "PROMPT"), ["HINT", "DRAW", "DESCRIBE", "DRAW", "GUESS"]);
});

Deno.test("모든 배정은 실제로 진행할 수 있다", () => {
  for (const first of ["PROMPT", "TEXT", "DRAWING"] as Content[]) {
    for (let n = 1; n <= 5; n++) {
      const roles = planRoles(n, first);
      if (!roles) {
        eq([n, first !== "DRAWING"], [1, true]);
        continue;
      }
      eq(roles.indexOf("GUESS"), n - 1);
      let given = first;
      for (const role of roles) {
        if (role === "DESCRIBE" || role === "GUESS") eq(given, "DRAWING");
        if (role === "HINT") eq(given === "DRAWING", false);
        given = outputOf(role);
      }
    }
  }
});

Deno.test("이탈하면 작업 중인 역할을 가능한 한 유지한다", () => {
  eq(replanRoles(1, "PROMPT", "DRAW"), { active: "DRAW", waiting: ["GUESS"] });
  eq(replanRoles(1, "PROMPT", "HINT"), { active: "DRAW", waiting: ["GUESS"] });
  eq(replanRoles(0, "DRAWING", "DESCRIBE"), { active: "GUESS", waiting: [] });
  eq(replanRoles(0, "PROMPT", "DRAW"), null);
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

Deno.test("정답, 힌트, 코드, 툭! 간격", () => {
  eq(isCorrect(" 졸린사자! ", "졸린 사자", []), true);
  eq(isCorrect("잠 오는 사자", "졸린 사자", ["잠오는 사자"]), true);
  eq(isCorrect("사자", "졸린 사자", []), false);
  eq(isCorrect("!!", "졸린 사자", []), false);
  eq(reveals("아주 졸린 사 자", "졸린 사자"), true);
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
