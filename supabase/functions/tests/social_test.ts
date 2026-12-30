import { assertEquals as eq } from "@std/assert";
import { drawing, prepareDatabase, PROMPTS, World } from "./world.ts";

const sql = await prepareDatabase();
const scenario = (name: string, run: (w: World) => Promise<void>) =>
  Deno.test({
    name,
    fn: async () => await run(await World.create(sql)),
    sanitizeResources: false,
    sanitizeOps: false,
  });

const skip = (w: World, group: string, user: string) =>
  w.call(user, "POST", `/groups/${group}/sit-out`);

async function finished(w: World, size = 2) {
  const { group, users, code } = await w.group(size);
  await w.tick(21);
  for (const u of await w.order(group, users[0])) await w.play(group, u, { answer: "모름" });
  const [round] = await w.call(users[0], "GET", `/groups/${group}/rounds`);
  return { group, users, code, round: round.round_id as string };
}

scenario("며칠째인지와 지금 차례인 사람", async (w) => {
  const { group, users } = await w.group(2);
  const read = () => w.call(users[0], "GET", `/groups/${group}`);
  eq([(await read()).day, (await read()).active], [1, null]);
  await w.tick(21);
  const [first] = await w.order(group, users[0]);
  eq([(await read()).day, (await read()).active.user_id], [2, first]);
});

scenario("제시어는 차례에서 본 사람에게만 보인다", async (w) => {
  const { group, users } = await w.group(3);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  const seen = async () =>
    await Promise.all(order.map(async (u) => (await w.current(group, u)).prompt));
  eq(await seen(), [PROMPTS[0], null, null]);
  await w.play(group, order[0]);
  eq(await seen(), [PROMPTS[0], null, null]);
});

scenario("불참하면 다음 사람에게 넘어가고 마지막 사람이 맞힌다", async (w) => {
  const { group, users } = await w.group(4);
  await w.tick(21);
  const order = await w.order(group, users[0]);
  await w.play(group, order[0]);
  eq((await skip(w, group, order[1])).rest_until, null);
  const now = await w.current(group, order[2]);
  eq(
    now.steps.map((s: { status: string }) => s.status),
    [
      "SUBMITTED",
      "SKIPPED",
      "ACTIVE",
      "WAITING",
    ].map((s) => s),
  );
  eq(await w.fails(409, order[1], "POST", `/groups/${group}/sit-out`), "NOTHING_TO_SKIP");
  eq(await w.fails(409, order[0], "POST", `/groups/${group}/sit-out`), "NOTHING_TO_SKIP");
  await w.play(group, order[2]);
  await w.play(group, order[3], { answer: PROMPTS[0] });
  const [done] = await w.call(order[1], "GET", `/groups/${group}/rounds`);
  eq(done.guessed_correctly, true); // 불참한 사람도 결과를 본다
});

scenario("내 차례 전에도 불참할 수 있고 순서가 이어진다", async (w) => {
  for (const size of [3, 4, 5]) {
    for (let who = 0; who < size; who++) {
      const world = await World.create(w.sql);
      const { group, users } = await world.group(size);
      await world.tick(21);
      const order = await world.order(group, users[0]);
      eq((await skip(world, group, order[who])).rest_until, null);
      for (const u of order.filter((_, i) => i !== who)) {
        await world.play(group, u, { answer: "글" });
      }
      eq((await world.call(users[0], "GET", `/groups/${group}/rounds`)).length, 1);
    }
  }
});

scenario("혼자 남게 되면 그림을 남긴 채 다음 날까지 쉰다", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21); // 29일 09:00
  const [first, second] = await w.order(group, users[0]);
  const token = await w.device(second);
  await w.play(group, first);
  await w.deliver();
  w.sent = [];
  const until = "2026-12-30T00:00:00.000Z";
  eq((await skip(w, group, second)).rest_until, until);
  eq((await skip(w, group, second)).rest_until, until); // 다시 눌러도 같다
  const view = await w.current(group, first);
  eq([view.steps[1].status, view.steps[1].resting], ["ACTIVE", true]);
  w.now = new Date("2026-12-29T14:00:00Z");
  eq(await w.fails(409, first, "POST", `/groups/${group}/nudge`), "NUDGE_TOO_SOON");
  eq((await w.deliver()).sent ?? 0, 0);
  w.now = new Date("2026-12-30T00:01:00Z");
  await w.deliver();
  eq(w.sent.map((m) => m.to), [token]);
  eq((await w.current(group, first)).steps[1].resting, false);
  await w.play(group, second, { answer: PROMPTS[0] });
  const [done] = await w.call(first, "GET", `/groups/${group}/rounds`);
  eq(done.guessed_correctly, true);
});

scenario("뒷사람이 쉬기로 해도 앞사람은 오늘 할 수 있다", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  await skip(w, group, second);
  await w.play(group, first);
  eq((await w.current(group, first)).steps[1].resting, true);
  await w.play(group, second, { answer: "마음이 바뀌었다" }); // 쉬는 중에도 할 수 있다
  eq((await w.call(first, "GET", `/groups/${group}/rounds`)).length, 1);
});

scenario("완성된 릴레이에 댓글을 달고 내 것만 지운다", async (w) => {
  const { group, users: [a, b], code, round } = await finished(w);
  const path = `/rounds/${round}/comments`;
  const [one, two] = [crypto.randomUUID(), crypto.randomUUID()];
  const put = (u: string, id: string, text: string, expect = 204) =>
    w.call(u, "PUT", `${path}/${id}`, { json: { text }, expect });
  await put(a, one, "  이게   사자야? ");
  await put(a, one, "이게 사자야?"); // 같은 요청은 한 번만
  w.now = new Date(w.now.getTime() + 1000);
  await put(b, two, "ㅋㅋㅋ");
  await put(b, crypto.randomUUID(), " ", 422);
  await put(b, crypto.randomUUID(), "가".repeat(201), 422);
  const list = await w.call(b, "GET", path);
  eq(list.map((c: { body: string }) => c.body), ["이게 사자야?", "ㅋㅋㅋ"]);
  eq((await w.call(a, "GET", `/groups/${group}/rounds`))[0].comment_count, 2);
  await w.fails(404, b, "DELETE", `/comments/${one}`);
  await w.call(a, "DELETE", `/comments/${one}`, { expect: 204 });
  eq((await w.call(b, "GET", path)).length, 1);
  // 완성 뒤에 들어온 사람과 그룹 밖의 사람은 볼 수 없다.
  w.now = new Date(w.now.getTime() + 1000);
  const late = await w.user("늦은친구");
  await w.fails(404, late, "GET", path);
  await w.call(late, "POST", "/groups/join", { json: { code } });
  await w.fails(404, late, "GET", path);
  await w.fails(404, late, "PUT", `${path}/${crypto.randomUUID()}`, { json: { text: "안녕" } });
});

scenario("완성된 릴레이에 좋아요를 한 번만 누르고 되돌린다", async (w) => {
  const { users: [a, b], code, round } = await finished(w);
  const like = (u: string, method = "PUT") =>
    w.call(u, method, `/rounds/${round}/like`, { expect: 204 });
  const seen = async (u: string) => {
    const { like_count, liked } = await w.call(u, "GET", `/rounds/${round}/result`);
    return [like_count, liked];
  };
  eq(await seen(a), [0, false]);
  await like(a);
  await like(a);
  eq([await seen(a), await seen(b)], [[1, true], [1, false]]);
  await like(b);
  eq(await seen(a), [2, true]);
  await like(a, "DELETE");
  await like(a, "DELETE");
  eq([await seen(a), await seen(b)], [[1, false], [1, true]]);
  // 완성 뒤에 들어온 사람은 누를 수 없다.
  w.now = new Date(w.now.getTime() + 1000);
  const late = await w.user("늦은친구");
  await w.call(late, "POST", "/groups/join", { json: { code } });
  await w.fails(404, late, "PUT", `/rounds/${round}/like`);
});

scenario("진행 중인 릴레이에는 댓글이나 좋아요를 달 수 없다", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21);
  const { round_id } = await w.current(group, users[0]);
  eq(await w.fails(409, users[0], "GET", `/rounds/${round_id}/comments`), "ROUND_NOT_FINISHED");
  eq(await w.fails(409, users[0], "PUT", `/rounds/${round_id}/like`), "ROUND_NOT_FINISHED");
});

scenario("프로필 사진을 바꾸면 친구에게 보이고 예전 파일은 지운다", async (w) => {
  const { group, users: [a, b] } = await finished(w);
  const upload = (png: Uint8Array, expect = 200) => {
    const form = new FormData();
    form.set("file", new File([png as BlobPart], "a.png", { type: "image/png" }));
    return w.call(a, "PUT", "/me/avatar", { form, expect });
  };
  const avatars = () => [...w.files.keys()].filter((k) => k.startsWith("avatars/"));
  const first = (await upload(drawing())).avatar_id;
  const second = (await upload(drawing(false, 100))).avatar_id;
  eq(avatars(), [`avatars/${second}.png`]);
  await w.fails(404, b, "GET", `/avatars/${first}`);
  await w.call(b, "GET", `/avatars/${second}`);
  const { members } = await w.call(b, "GET", `/groups/${group}`);
  eq(members.find((m: { user_id: string }) => m.user_id === a).avatar_id, second);
  await upload(new Uint8Array(50), 422);
  eq((await w.call(a, "PUT", "/me", { json: { nickname: "새이름" } })).avatar_id, second);
  eq((await w.call(a, "DELETE", "/me/avatar")).avatar_id, null);
  eq(avatars(), []);
});

scenario("완성된 릴레이의 내 그림만 고를 수 있다", async (w) => {
  const { group, users } = await w.group(2);
  await w.tick(21);
  const [first, second] = await w.order(group, users[0]);
  await w.play(group, first);
  eq(await w.call(first, "GET", "/me/drawings"), []);
  await w.play(group, second);
  const [mine] = await w.call(first, "GET", "/me/drawings");
  eq(mine.prompt, PROMPTS[0]);
  await w.call(first, "GET", mine.drawing_url.replace("/api/v1", ""));
  eq(await w.call(second, "GET", "/me/drawings"), []);
});
