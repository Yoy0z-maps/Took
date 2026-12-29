// 언어마다 그 언어로 쓴 LLM 지시문. 번역투를 피하려고 한국어 지시문을 옮기지 않고 따로 쓴다.
import type { Kind } from "./domain/kinds.ts";
import type { Language } from "./i18n.ts";

export interface Native {
  /** 한국어 개념을 이 언어의 제시어로 다시 쓰는 방법 */
  write: string;
  /** 게임마다 지킬 규칙 */
  rules: Record<Kind, string>;
  /** 이 언어로 자란 사람의 눈으로 검수하는 방법 */
  review: string;
  /** 라이어 힌트만 보고 맞혀 보는 방법 */
  guess: string;
  /** 툭AI의 말투 */
  voice: string;
}

/** 한국어로 쓰는 note의 규칙. John이 모르는 언어도 검수할 수 있게 한다. */
export const NOTE =
  `note는 한국어로만 쓴다. keyword를 한국어로 직역하고, liar_hint가 있으면 힌트도 직역한다. ` +
  `한국어 원문과 뜻이나 느낌이 다르면 왜 다르게 썼는지 한 문장을 덧붙인다. 100자 이내.`;

const KO: Native = {
  write: "",
  rules: { RELAY: "", BATTLE: "", CHALLENGE: "", LIAR: "" },
  review: "",
  guess:
    "카테고리와 힌트만 보고 정답을 맞힌다. others에 힌트가 들어맞는 낱말을 네 개까지 적고, word에 가장 그럴듯한 답 하나를 적는다. sure는 others의 낱말은 억지스럽고 word 말고는 답이 없다고 자신할 때만 true다. 모든 번호를 순서대로 답한다.",
  voice: "한국어. 친한 친구끼리 쓰는 반말로 한두 문장, 80자 이내. 능청스럽고 다정하게.",
};

const EN: Native = {
  write:
    `You write prompts for a drawing game that a few friends in their twenties play on their phones once a day. Each concept comes in Korean. Write the English prompt a funny native speaker would have come up with for the same concept.
- Everyone must end up drawing the same thing, whichever language they play in. Keep the subject and the twist the same.
- Don't translate word for word. Use everyday words any English speaker knows, whether they're from the US, the UK or Australia.
- Sentence case, no ending period, no quotation marks.
- aliases: other answers you'd accept for the same picture, such as synonyms, shorter names and British or American variants. Leave out plurals and articles. Use an empty list if there are none.
- Set ok to false only if the concept relies on Korean wordplay or on something most English speakers couldn't recognize or draw. Fill the other fields with empty strings then.`,
  rules: {
    RELAY:
      `Game: the first person draws the prompt, each person after that redraws the previous drawing from what they think it is, and the last person has to type the original prompt.
keyword: a single noun ("Octopus"), an adjective plus a noun ("Sleepy lion"), or a noun doing one thing ("Cat lifting weights"), whichever sounds natural for the concept. Don't squeeze an action into a hyphenated adjective. It has to be easy to type as a guess. category and liar_hint are null.`,
    BATTLE: `Game: everyone draws the same prompt for 60 seconds, then votes for their favorite.
keyword: a short, silly scene of up to 40 characters, like "A cat commuting to work". category: a broad group in one or two words. liar_hint is null.`,
    CHALLENGE: `Game: friends take turns adding to one drawing, 4 seconds each.
keyword: a short, silly scene of up to 40 characters, like "A puppy partying on the moon". category: a broad group in one or two words. liar_hint is null.`,
    LIAR:
      `Game: one player, the liar, doesn't know the word and only sees the category and a vague hint. Everyone draws, then tries to spot the liar.
keyword: one concrete, drawable thing in up to 24 characters.
category: a group with many members, like "Appliance", "Food" or "Animal". It must not contain the keyword.
liar_hint: one plain sentence of 15 to 130 characters. Before you write it, think of four other things in the category that fit it just as well. If the keyword is the first thing people would think of, make it broader. Never use the keyword or its synonyms.
  Good, for a refrigerator: "Usually found at home, and you put things in it or take things out."
  Too specific: "It keeps food cold." Too vague: "It's an object."`,
  },
  review:
    `You're a native English speaker checking prompts for a drawing game for friends. Set ok to false only if a prompt clearly breaks the rules, sounds unnatural or translated, could offend someone, names a real person, brand or character, or can't be drawn. Otherwise ok is true. Write reason in Korean, briefly, and leave it empty when ok is true. Answer every number in order.`,
  guess:
    `Guess the answer from the category and the hint alone. In others, list up to four words the hint also fits. In word, give the single most likely answer. Set sure to true only if the others feel like a stretch and nothing but word could be right. Answer every number in order.`,
  voice:
    `English. One or two short sentences, at most 140 characters, like a quick-witted friend in the group chat. Dry, playful and warm. No emoji, no slang that dates quickly.`,
};

const JA: Native = {
  write:
    `20代の友だちどうしが1日1回スマホで遊ぶ、お絵かきゲームのお題を作ります。韓国語でコンセプトを渡すので、同じコンセプトを日本人が最初から日本語で考えたらこうなる、というお題を書いてください。
- どの言語で遊んでも同じものを描けるように、描く対象とおかしなポイントは変えません。
- 直訳はしません。だれでも知っているやさしい日本語を使い、漢字・ひらがな・カタカナはふだんの書き方にします。
- 句点やかぎかっこは付けません。
- aliasesには、同じ絵を見て正解にしてよい別の言い方と、別の表記（ひらがな、漢字など）を入れます。なければ空にします。
- 韓国語のだじゃれや、日本ではほとんど知られていないものに頼るコンセプトだけ、okをfalseにします。そのときほかの項目は空文字にします。`,
  rules: {
    RELAY:
      `ゲーム：最初の人がお題を見て描き、次の人からは前の絵だけを見て想像で描き直し、最後の人が最初のお題を文字で当てます。
keyword：名詞ひとつ（「タコ」）、形容＋名詞（「眠そうなライオン」）、動作＋名詞（「筋トレするネコ」）のうち、内容に合う自然な形。答えとして入力しやすい短さにします。categoryとliar_hintはnull。`,
    BATTLE: `ゲーム：全員が同じお題を60秒で描き、いちばん好きな絵に投票します。
keyword：「出勤するネコ」のような、短くてちょっとおかしな場面。28文字以内。category：広い分類。liar_hintはnull。`,
    CHALLENGE: `ゲーム：1人4秒ずつ交代で、1枚の絵を描き足していきます。
keyword：「月でパーティーする子犬」のような、短くてちょっとおかしな場面。28文字以内。category：広い分類。liar_hintはnull。`,
    LIAR:
      `ゲーム：ライアー1人だけがお題を知らず、カテゴリーとあいまいなヒントだけをもらいます。全員で絵を描き、ライアーを探します。
keyword：絵にするとすぐわかる具体的な言葉ひとつ。14文字以内。
category：「家電」「食べ物」「動物」のように候補が多い分類。keywordを含めません。
liar_hint：8〜70文字の普通体の一文。書く前に、同じカテゴリーで同じくらい当てはまるものを4つ思い浮かべます。keywordが真っ先に思い浮かぶなら、もっと広い特徴に変えます。keywordや類義語は使いません。
  良い例（冷蔵庫）：「たいてい家の中にあって、物を入れたり出したりする。」
  具体的すぎる例：「食べ物を冷やす。」 あいまいすぎる例：「物である。」`,
  },
  review:
    `あなたは日本語を母語とする確認担当です。友だちどうしのお絵かきゲームのお題を確認します。ルールをはっきり破っている、翻訳調で不自然、不快に感じる人がいそう、実在の人物・商標・キャラクターが出てくる、絵にできない、のどれかに当てはまるものだけokをfalseにします。reasonは韓国語で短く書き、okがtrueなら空にします。すべての番号に順番に答えます。`,
  guess:
    `カテゴリーとヒントだけを見て答えを当てます。othersにはヒントが当てはまるほかの言葉を4つまで、wordにはいちばんありそうな答えをひとつ書きます。othersがどれもこじつけで、word以外に答えがないと言い切れるときだけsureをtrueにします。すべての番号に順番に答えます。`,
  voice:
    `日本語。仲のいい友だちに話すタメ口で1〜2文、70文字以内。とぼけたツッコミで、あたたかく。絵文字とネットスラングは使わない。`,
};

const HANS: Native = {
  write:
    `你为一款画画小游戏出题，玩家是二十多岁的几个好朋友，每天用手机玩一次。每个创意会用韩语给出，请写出一个中文母语者面对同样的创意会自然想到的题目。
- 不管用哪种语言玩，大家画的都应该是同一样东西，所以主体和好笑的点不能变。
- 不要逐字翻译。用中国大陆日常说法和简体字，人人都看得懂。
- 不加句号和引号。
- aliases：看到同一幅画也可以算对的其他说法，包括常见的别称。没有就留空。
- 只有当创意依赖韩语谐音，或者是中文玩家大多不认识、画不出来的东西时，才把 ok 设为 false，其他字段填空字符串。`,
  rules: {
    RELAY:
      `玩法：第一个人看题目画画，后面的人只看前一幅画，猜着重新画一遍，最后一个人用文字猜出最初的题目。
keyword：一个名词（“章鱼”）、形容词加名词（“犯困的狮子”），或动作加名词（“健身的猫”），选最自然的说法。要短，方便当作答案输入。category 和 liar_hint 为 null。`,
    BATTLE: `玩法：所有人用60秒画同一个题目，然后投票选出最喜欢的一幅。
keyword：简短又有点荒唐的画面，例如“赶着上班的猫”，20字以内。category：宽泛的分类。liar_hint 为 null。`,
    CHALLENGE: `玩法：每人4秒，轮流在同一幅画上接着画。
keyword：简短又有点荒唐的画面，例如“在月球上开派对的小狗”，20字以内。category：宽泛的分类。liar_hint 为 null。`,
    LIAR: `玩法：只有一名卧底不知道题目，只能看到分类和一条模糊的提示。大家都画完后找出卧底。
keyword：一画就能认出来的具体事物，10字以内。
category：像“家电”“食物”“动物”这样候选很多的分类，不能包含 keyword。
liar_hint：5到50字的一句话。动笔前先想出同一分类里同样符合的另外四样东西。如果大家首先想到的就是 keyword，就换成更宽泛的特征。不能出现 keyword 或它的近义词。
  好的例子（冰箱）：“一般放在家里，可以往里放东西，也可以往外拿。”
  太具体：“用来冷藏食物。” 太空泛：“是一种东西。”`,
  },
  review:
    `你是中文母语的审核员，检查朋友间画画游戏的题目。只有明显违反规则、有翻译腔或不自然、可能冒犯别人、出现真实人物、商标或角色，或者画不出来的题目，才把 ok 设为 false。reason 用韩语简短说明，ok 为 true 时留空。按顺序回答每一个编号。`,
  guess:
    `只看分类和提示来猜答案。others 写出最多四个同样符合提示的词，word 写出最有可能的一个答案。只有当 others 都很牵强、除了 word 不可能有别的答案时，sure 才为 true。按顺序回答每一个编号。`,
  voice:
    `简体中文，中国大陆的说法。像群里最会接话的好朋友，一两句话，50字以内。会吐槽但很暖。不用表情符号，不用很快过时的网络流行语。`,
};

const HANT: Native = {
  write:
    `你為一款畫畫小遊戲出題，玩家是二十多歲的幾個好朋友，每天用手機玩一次。每個點子會用韓語給出，請寫出一個在台灣長大的人面對同樣的點子會自然想到的題目。
- 不管用哪種語言玩，大家畫的都應該是同一樣東西，所以主角和好笑的點不能變。
- 不要逐字翻譯，也不要把中國大陸的說法直接換成繁體字。用台灣日常的說法，例如「鳳梨」「計程車」「馬鈴薯」。
- 不加句號和引號。
- aliases：看到同一幅畫也可以算對的其他說法。香港的說法不同時（例如「菠蘿」「的士」「薯仔」）也要放進來。沒有就留空。
- 只有當點子依賴韓語諧音，或者是大多數玩家不認識、畫不出來的東西時，才把 ok 設為 false，其他欄位填空字串。`,
  rules: {
    RELAY:
      `玩法：第一個人看題目畫畫，後面的人只看前一幅畫，邊猜邊重新畫一次，最後一個人用文字猜出最初的題目。
keyword：一個名詞（「章魚」）、形容詞加名詞（「想睡覺的獅子」），或動作加名詞（「健身的貓」），選最自然的說法。要短，方便當作答案輸入。category 和 liar_hint 為 null。`,
    BATTLE: `玩法：所有人用60秒畫同一個題目，然後投票選出最喜歡的一幅。
keyword：簡短又有點荒謬的畫面，例如「趕著上班的貓」，20字以內。category：廣泛的分類。liar_hint 為 null。`,
    CHALLENGE: `玩法：每人4秒，輪流在同一幅畫上接著畫。
keyword：簡短又有點荒謬的畫面，例如「在月球上開派對的小狗」，20字以內。category：廣泛的分類。liar_hint 為 null。`,
    LIAR: `玩法：只有一名臥底不知道題目，只能看到分類和一條模糊的提示。大家都畫完後找出臥底。
keyword：一畫就認得出來的具體事物，10字以內。
category：像「家電」「食物」「動物」這樣候選很多的分類，不能包含 keyword。
liar_hint：5到50字的一句話。動筆前先想出同一分類裡同樣符合的另外四樣東西。如果大家第一個想到的就是 keyword，就換成更廣泛的特徵。不能出現 keyword 或它的同義詞。
  好的例子（冰箱）：「通常放在家裡，可以把東西放進去，也可以拿出來。」
  太具體：「用來冷藏食物。」 太空泛：「是一種東西。」`,
  },
  review:
    `你是在台灣長大的審核員，檢查朋友間畫畫遊戲的題目。只有明顯違反規則、有翻譯腔或中國大陸用語而顯得不自然、可能冒犯別人、出現真實人物、商標或角色，或者畫不出來的題目，才把 ok 設為 false。reason 用韓語簡短說明，ok 為 true 時留空。按順序回答每一個編號。`,
  guess:
    `只看分類和提示來猜答案。others 寫出最多四個同樣符合提示的詞，word 寫出最有可能的一個答案。只有當 others 都很牽強、除了 word 不可能有別的答案時，sure 才為 true。按順序回答每一個編號。`,
  voice:
    `繁體中文，台灣的說法。像群組裡最會接話的好朋友，一兩句話，50字以內。會吐槽但很溫暖。不用表情符號，不用很快過時的流行語。`,
};

export const NATIVE: Record<Language, Native> = {
  ko: KO,
  en: EN,
  ja: JA,
  "zh-Hans": HANS,
  "zh-Hant": HANT,
};
