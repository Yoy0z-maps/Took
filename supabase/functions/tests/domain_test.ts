import { assertEquals as eq, assertThrows } from "@std/assert";
import {
  commonPromptSeq,
  isZone,
  localDate,
  localTime,
  nextOpening,
  upcomingOpening,
} from "../api/domain/schedule.ts";
import { assignOrder, planRoles } from "../api/domain/relay.ts";
import { canonicalCode, generateCode } from "../api/domain/joinCode.ts";
import { isCorrect, mentions } from "../api/domain/text.ts";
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

const SEOUL = "Asia/Seoul";
Deno.test("공개 시각과 공통 번호는 한국 날짜 기준", () => {
  const kst = (s: string) => new Date(`${s}+09:00`);
  eq(nextOpening(kst("2026-12-28T23:59:00"), SEOUL), kst("2026-12-29T09:00:00"));
  eq(nextOpening(kst("2026-12-29T00:01:00"), SEOUL), kst("2026-12-30T09:00:00"));
  eq(commonPromptSeq(kst("2026-12-28T00:00:00"), "2026-12-28", SEOUL), 1);
  eq(commonPromptSeq(kst("2026-12-30T00:01:00"), "2026-12-28", SEOUL), 3);
  eq(commonPromptSeq(kst("2026-12-01T12:00:00"), "2026-12-28", SEOUL), 1);
});

Deno.test("정답, 코드, 툭! 간격", () => {
  eq(isCorrect(" 졸린사자! ", ["졸린 사자"]), true);
  eq(isCorrect("잠 오는 사자", ["졸린 사자", "잠오는 사자"]), true);
  eq(isCorrect("사자", ["졸린 사자"]), false);
  eq(isCorrect("!!", ["졸린 사자"]), false);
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

Deno.test("그룹의 하루는 지역 시간을 따르고 서머타임에도 09:00에 연다", () => {
  const NY = "America/New_York";
  // 2027-03-14 02:00에 한 시간이 앞당겨진다.
  eq(nextOpening(new Date("2027-03-13T12:00:00-05:00"), NY), new Date("2027-03-14T09:00:00-04:00"));
  eq(nextOpening(new Date("2027-11-06T12:00:00-04:00"), NY), new Date("2027-11-07T09:00:00-05:00"));
  eq(localTime("2027-03-14", 24, NY), new Date("2027-03-15T00:00:00-04:00"));
  eq(localTime("2027-03-14", 0, NY), new Date("2027-03-14T00:00:00-05:00"));
  eq(localDate(new Date("2026-12-29T08:00:00+09:00"), NY), "2026-12-28");
  eq(
    upcomingOpening(new Date("2026-12-29T08:59:00-05:00"), NY),
    new Date("2026-12-29T09:00:00-05:00"),
  );
  eq(
    upcomingOpening(new Date("2026-12-29T09:00:00-05:00"), NY),
    new Date("2026-12-30T09:00:00-05:00"),
  );
  eq(["Asia/Tokyo", "UTC", "Etc/GMT+5"].map(isZone), [true, true, true]);
  eq(["", "+09:00", "Moon/Base", "x'; drop", null, 9].map(isZone), Array(6).fill(false));
});

Deno.test("다른 언어로 적은 답도 표기 차이를 넘어 맞힌다", () => {
  const answers = ["졸린 사자", "Sleepy lion", "眠そうなライオン", "犯困的狮子", "想睡覺的獅子"];
  for (
    const guess of [
      "a sleepy LION!",
      "the sleepy lions",
      "ＳＬＥＥＰＹ ｌｉｏｎ",
      "眠そうならいおん",
      "犯困的狮子。",
      "想睡覺的獅子",
    ]
  ) eq(isCorrect(guess, answers), true, guess);
  for (const guess of ["lion", "the", "", "ライオン", "獅子"]) eq(isCorrect(guess, answers), false);
  eq(isCorrect("The", ["The"]), true);
});

Deno.test("힌트에 정답이 있는지 볼 때 영어는 낱말로 센다", () => {
  eq(mentions("Some people find it scary.", "car"), false);
  eq(mentions("Cars go fast.", "car"), true);
  eq(mentions("비 올 때 우산처럼 쓴다", "우산"), true);
  eq(mentions("家で水を入れる。", "水"), true);
});
