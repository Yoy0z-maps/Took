import { assertEquals, assertRejects } from "@std/assert";
import { openAiGames } from "../api/gameAi.ts";

Deno.test("OpenAI 키가 없어도 서버는 켜지고 AI를 부를 때만 실패한다", async () => {
  const ai = openAiGames("", "model");
  assertEquals(ai.model, "model");
  await assertRejects(() => ai.guess([{ category: "동물", hint: "집에서 산다." }], "ko"));
});
