const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * iOS의 위젯 고르기 화면에 나오는 설명을 언어마다 보여 준다.
 * expo-widgets는 한 언어로만 적을 수 있어, 만들어진 Swift 코드의 설명을 휴대폰 언어로 고르게 바꾼다.
 * (Android는 locales의 문자열로 바뀐다.)
 */
module.exports = (config, { descriptions }) =>
  withDangerousMod(config, [
    'ios',
    (c) => {
      const root = c.modRequest.platformProjectRoot;
      const files = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.swift') && !f.startsWith('Pods'));
      const list = Object.entries(descriptions).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ');
      const pick =
        `{ let all = [${list}]; ` +
        `let tag = Bundle.preferredLocalizations(from: Array(all.keys), forPreferences: Locale.preferredLanguages).first ?? "en"; ` +
        `return Text(verbatim: all[tag] ?? all["en"]!) }()`;
      let changed = 0;
      for (const file of files) {
        const full = path.join(root, file);
        const code = fs.readFileSync(full, 'utf8');
        const next = code.replace(`.description(${JSON.stringify(descriptions.en)})`, () => `.description(${pick})`);
        if (next !== code) {
          fs.writeFileSync(full, next);
          changed++;
        }
      }
      if (!changed) throw new Error('위젯 설명을 찾지 못했습니다. expo-widgets가 만드는 코드가 바뀌었는지 확인하세요.');
      return c;
    },
  ]);
