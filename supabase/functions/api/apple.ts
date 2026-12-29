// Apple로 로그인한 사람이 계정을 지울 때 Apple 쪽 연결도 끊는다.
import { importPKCS8, SignJWT } from "jose";

export interface AppleKey {
  teamId: string;
  keyId: string;
  /** .p8 파일의 내용 */
  privateKey: string;
  clientId: string;
}
/** 앱이 방금 받은 인증 코드로 연결을 끊는다. 열쇠가 없거나 실패하면 false. */
export type RevokeApple = (code: string) => Promise<boolean>;

const APPLE = "https://appleid.apple.com";

export function appleRevoker(key: AppleKey, post: typeof fetch = fetch): RevokeApple {
  return async (code) => {
    if (!key.teamId || !key.keyId || !key.privateKey) return false;
    try {
      const secret = await new SignJWT({})
        .setProtectedHeader({ alg: "ES256", kid: key.keyId })
        .setIssuer(key.teamId).setSubject(key.clientId).setAudience(APPLE)
        .setIssuedAt().setExpirationTime("5m")
        .sign(await importPKCS8(key.privateKey.replaceAll("\\n", "\n"), "ES256"));
      const send = (path: string, form: Record<string, string>) =>
        post(`${APPLE}${path}`, {
          method: "POST",
          body: new URLSearchParams({ client_id: key.clientId, client_secret: secret, ...form }),
          signal: AbortSignal.timeout(10_000),
        });
      const issued = await send("/auth/token", { grant_type: "authorization_code", code });
      const { refresh_token, error } = await issued.json();
      if (!refresh_token) throw new Error(`token ${issued.status} ${error ?? ""}`);
      const revoked = await send("/auth/revoke", {
        token: refresh_token,
        token_type_hint: "refresh_token",
      });
      if (!revoked.ok) throw new Error(`revoke ${revoked.status}`);
      return true;
    } catch (e) {
      console.error("apple revoke failed", e instanceof Error ? e.message : e);
      return false;
    }
  };
}
