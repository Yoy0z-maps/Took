export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
}
export interface PushOutcome {
  /** 접수되면 나중에 영수증을 확인할 티켓 ID. */
  id?: string;
  /** 실패 이유. DeviceNotRegistered면 그 기기에 더 보내지 않는다. */
  error?: string;
}
export interface PushService {
  /** 보낸 순서대로 결과를 돌려준다. 한 번에 최대 100개. 요청 전체가 실패하면 예외를 던진다. */
  send(messages: PushMessage[]): Promise<PushOutcome[]>;
  /** 아직 없는 영수증은 결과에서 빠진다. */
  receipts(ids: string[]): Promise<Map<string, PushOutcome>>;
}

interface Reply {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}
const errorOf = (r: Reply) =>
  r.status === "ok" ? undefined : r.details?.error ?? r.message ?? "Unknown";

/** https://docs.expo.dev/push-notifications/sending-notifications/ */
export function expoPush(baseUrl: string, accessToken?: string): PushService {
  async function post(path: string, body: unknown) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const response = await fetch(`${baseUrl}/${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const reply = await response.json().catch(() => null);
    if (!response.ok || !reply?.data) {
      // 응답 본문에는 기기 토큰이 들어 있을 수 있어 오류 코드만 남긴다.
      throw new Error(`Expo push ${response.status} ${reply?.errors?.[0]?.code ?? ""}`);
    }
    return reply.data;
  }
  return {
    async send(messages) {
      const day = 86_400;
      const replies: Reply[] = await post(
        "send",
        messages.map((m) => ({
          ...m,
          sound: "default",
          priority: "high",
          channelId: "default",
          ttl: day,
        })),
      );
      if (replies.length !== messages.length) throw new Error("Expo push 응답 수가 다릅니다.");
      return replies.map((r) => ({ id: r.id, error: errorOf(r) }));
    },
    async receipts(ids) {
      const replies: Record<string, Reply> = await post("getReceipts", { ids });
      return new Map(Object.entries(replies).map(([id, r]) => [id, { id, error: errorOf(r) }]));
    },
  };
}
