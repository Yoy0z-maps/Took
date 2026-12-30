import { assertEquals as eq } from "@std/assert";
import { drawing, prepareDatabase, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const BAD = "아 씨발";
const png = (decorations?: unknown) => {
  const form = new FormData();
  form.set("file", new File([drawing() as BlobPart], "a.png", { type: "image/png" }));
  if (decorations) form.set("decorations", JSON.stringify(decorations));
  return form;
};
const words = (text: string) => [
  { kind: "TEXT", x: 0.5, y: 0.5, size: 0.1, angle: 0, text, color: "#FFFFFF", fill: false },
];
scenario("닉네임, 그룹 이름, 댓글, 스토리의 글, 추측에서 욕설을 막는다", async (w) => {
  const { group, users } = await w.group(2);
  const [me] = users;
  const blocked = async (method: string, path: string, o: object) =>
    eq(await w.fails(422, me, method, path, o), "BLOCKED_TEXT", path);
  await blocked("PUT", "/me", { json: { nickname: BAD } });
  await blocked("POST", "/groups", { json: { name: BAD } });
  const story = `/stories/${crypto.randomUUID()}`;
  await blocked("PUT", story, { form: png(words(BAD)) });
  eq(w.files.size, 0);
  await w.call(me, "PUT", story, { form: png(words("안녕")), expect: 204 });
  const post = story.replace("stories", "posts");
  await blocked("PUT", `${post}/decorations`, { json: { decorations: words(BAD) } });
  const comment = `comments/${crypto.randomUUID()}`;
  await blocked("PUT", `${post}/${comment}`, { json: { text: BAD } });
  await w.call(me, "PUT", `${post}/${comment}`, { json: { text: "솜씨 발휘했네" }, expect: 204 });

  await w.tick(21);
  const [first, last] = await w.order(group, me);
  await w.play(group, first);
  const refused = await w.play(group, last, { answer: BAD, expect: 422 });
  eq(refused.error.code, "BLOCKED_TEXT");
  await w.play(group, last, { answer: "모르겠다" });
  const [{ round_id }] = await w.call(me, "GET", `/groups/${group}/rounds`);
  await blocked("PUT", `/rounds/${round_id}/${comment}`, { json: { text: BAD } });
});

scenario("제시어에 거르는 말이 들어 있어도 정답은 받는다", async (w) => {
  const { group, users } = await w.group(2);
  await sql`update prompts set text = '시발' where seq = 1`;
  await w.tick(21);
  const [first, last] = await w.order(group, users[0]);
  await w.play(group, first);
  eq((await w.play(group, last, { answer: "시발" })).round_status, "COMPLETED");
});
