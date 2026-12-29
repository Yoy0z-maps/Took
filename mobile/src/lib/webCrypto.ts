import * as Crypto from 'expo-crypto';

// React Native에는 WebCrypto가 없다. 없으면 Supabase가 로그인 확인 값을 약한 난수로 만들므로 필요한 두 함수만 채운다.
const scope = globalThis as { crypto?: { subtle?: unknown } };
if (!scope.crypto?.subtle) {
  scope.crypto = {
    getRandomValues: Crypto.getRandomValues,
    subtle: {
      digest: (algorithm: string, data: BufferSource) => {
        if (algorithm !== 'SHA-256') throw new Error(`지원하지 않는 해시: ${algorithm}`);
        return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
      },
    },
  } as { subtle: unknown };
}
