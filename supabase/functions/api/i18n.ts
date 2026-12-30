// 서버가 사람에게 보여 주는 말. 언어를 더할 때는 LANGUAGES에 넣고 타입 오류가 난 곳을 채운다.
export const LANGUAGES = ["ko", "en", "ja", "zh-Hans", "zh-Hant"] as const;
export type Language = (typeof LANGUAGES)[number];
/** 한국어로 먼저 쓴 제시어를 옮겨 쓸 언어. */
export const TRANSLATED = LANGUAGES.filter((l) => l !== "ko");
export type Texts = Record<Language, string>;

/** 앱이 보낸 언어. 언어를 보내지 않는 예전 앱이면 null이고, 모르는 언어면 영어다. */
export function parseLanguage(header: string | undefined): Language | null {
  if (!header) return null;
  return LANGUAGES.find((l) => l === header) ?? "en";
}

/** {이름} 자리를 채운다. 언어마다 다른 값은 Texts로 준다. */
export function fill(texts: Texts, values: Record<string, string | number | Texts>): Texts {
  const one = (l: Language) =>
    texts[l].replace(/\{(\w+)\}/g, (_, name) => {
      const value = values[name];
      return String(typeof value === "object" ? value[l] : value);
    });
  return Object.fromEntries(LANGUAGES.map((l) => [l, one(l)])) as Texts;
}

/** 운영자만 보는 말은 한국어로만 쓴다. */
export const koreanOnly = (text: string): Texts =>
  fill({ ko: text, en: text, ja: text, "zh-Hans": text, "zh-Hant": text }, {});

/** 이름 여러 개를 그 언어의 쉼표로 잇는다. */
export const join = (items: Texts[]): Texts =>
  Object.fromEntries(
    LANGUAGES.map((
      l,
    ) => [l, items.map((t) => t[l]).join(l === "ja" || l.startsWith("zh") ? "、" : ", ")]),
  ) as Texts;

export const GONE_NAME: Texts = {
  ko: "탈퇴한 친구",
  en: "Former friend",
  ja: "退会した友だち",
  "zh-Hans": "已注销的朋友",
  "zh-Hant": "已離開的朋友",
};
/** 보는 사람이 신고하거나 차단해서 가린 그림이나 글. */
export const HIDDEN: Texts = {
  ko: "가린 내용이에요",
  en: "Hidden from you",
  ja: "非表示にした内容です",
  "zh-Hans": "已为你隐藏",
  "zh-Hant": "已為你隱藏",
};
/** 지운 릴레이 기록. DB에는 한국어로 남기고 보여 줄 때 바꾼다. */
export const ERASED: Record<"drawing" | "text", Texts> = {
  drawing: {
    ko: "지운 그림이에요",
    en: "This drawing was deleted",
    ja: "削除された絵です",
    "zh-Hans": "这幅画已删除",
    "zh-Hant": "這幅畫已刪除",
  },
  text: {
    ko: "지운 글이에요",
    en: "This text was deleted",
    ja: "削除された文です",
    "zh-Hans": "这段文字已删除",
    "zh-Hant": "這段文字已刪除",
  },
};

export const MODE_NAMES: Record<"BATTLE" | "CHALLENGE" | "LIAR", Texts> = {
  BATTLE: {
    ko: "그림 대결",
    en: "Drawing Battle",
    ja: "お絵かきバトル",
    "zh-Hans": "画画对决",
    "zh-Hant": "畫畫對決",
  },
  CHALLENGE: {
    ko: "4초 챌린지",
    en: "4-Second Challenge",
    ja: "4秒チャレンジ",
    "zh-Hans": "4秒挑战",
    "zh-Hant": "4秒挑戰",
  },
  LIAR: {
    ko: "라이어 게임",
    en: "Liar Game",
    ja: "ライアーゲーム",
    "zh-Hans": "谁是卧底",
    "zh-Hant": "誰是臥底",
  },
};

export const PUSH = {
  YOUR_TURN: {
    ko: "지금 네 차례야! 친구에게 재미를 툭!",
    en: "You're up! Toss your friends a laugh.",
    ja: "きみの番だよ！友だちに笑いをポンッと届けよう。",
    "zh-Hans": "轮到你啦！给朋友们来点乐子吧。",
    "zh-Hant": "輪到你囉！給朋友來點笑料吧。",
  },
  RESTED: {
    ko: "푹 쉬었어? 다시 네 차례야!",
    en: "All rested? It's your turn again!",
    ja: "ゆっくり休めた？またきみの番だよ！",
    "zh-Hans": "休息好了吗？又轮到你啦！",
    "zh-Hant": "休息夠了嗎？又輪到你囉！",
  },
  ROUND_COMPLETED: {
    ko: "릴레이가 완성됐어! 어떻게 바뀌었을까?",
    en: "The relay is done! See what it turned into.",
    ja: "リレーが完成！どんなふうに変わったかな？",
    "zh-Hans": "接力完成啦！看看最后变成了什么？",
    "zh-Hant": "接力完成囉！來看看最後變成什麼？",
  },
  NUDGE: {
    ko: "툭! {name}님이 기다리고 있어. 네 차례야!",
    en: "Poke! {name} is waiting. It's your turn!",
    ja: "つんっ！{name}さんが待ってるよ。きみの番！",
    "zh-Hans": "戳！{name} 在等你，轮到你啦！",
    "zh-Hant": "戳！{name} 在等你，輪到你囉！",
  },
  GAMES_OPENED: {
    ko: "오늘의 {games} 시작! 잠깐 그리고 가.",
    en: "Now open: {games}. Got a minute to draw?",
    ja: "今日の{games}がスタート！ちょっと描いていこう。",
    "zh-Hans": "今天的{games}开始啦！来画两笔吧。",
    "zh-Hant": "今天的{games}開始囉！來畫幾筆吧。",
  },
  GAME_TURN: {
    ko: "4초 챌린지, 네 차례야! 딱 4초만 그려 줘.",
    en: "4-Second Challenge: you're up! It only takes 4 seconds.",
    ja: "4秒チャレンジ、きみの番！描くのは4秒だけ。",
    "zh-Hans": "4秒挑战轮到你啦！只画4秒就好。",
    "zh-Hant": "4秒挑戰輪到你囉！只要畫4秒就好。",
  },
  VOTE_LIAR: {
    ko: "그림이 다 모였어. 라이어는 누구일까?",
    en: "All the drawings are in. So who's the liar?",
    ja: "絵がそろったよ。ライアーはだれだ？",
    "zh-Hans": "画都交齐了。谁是卧底？",
    "zh-Hant": "畫都交齊了。誰是臥底？",
  },
  VOTE_BATTLE: {
    ko: "그림이 다 모였어! 제일 마음에 드는 그림을 골라 줘.",
    en: "All the drawings are in! Pick your favorite.",
    ja: "絵がそろったよ！いちばん好きな絵を選んでね。",
    "zh-Hans": "画都交齐啦！选出你最喜欢的一幅吧。",
    "zh-Hant": "畫都交齊囉！選出你最喜歡的一幅吧。",
  },
  CLOSED_BATTLE: {
    ko: "오늘의 그림 대결 결과가 나왔어!",
    en: "Today's Drawing Battle results are in!",
    ja: "今日のお絵かきバトルの結果が出たよ！",
    "zh-Hans": "今天的画画对决出结果啦！",
    "zh-Hant": "今天的畫畫對決結果出爐囉！",
  },
  CLOSED_CHALLENGE: {
    ko: "4초씩 그린 우리 그림이 완성됐어!",
    en: "Our drawing is done, 4 seconds at a time!",
    ja: "4秒ずつ描いたみんなの絵が完成したよ！",
    "zh-Hans": "每人4秒，我们的画完成啦！",
    "zh-Hant": "每人4秒，我們的畫完成囉！",
  },
  CLOSED_LIAR: {
    ko: "라이어의 정체가 밝혀졌어!",
    en: "The liar has been revealed!",
    ja: "ライアーの正体が明らかに！",
    "zh-Hans": "卧底的身份揭晓啦！",
    "zh-Hant": "臥底的身分揭曉囉！",
  },
  FRIEND_REQUEST: {
    ko: "{name}님이 친구가 되고 싶대!",
    en: "{name} wants to be friends!",
    ja: "{name}さんから友だち申請が届いたよ！",
    "zh-Hans": "{name} 想和你成为朋友！",
    "zh-Hant": "{name} 想和你成為朋友！",
  },
  FRIEND_ACCEPTED: {
    ko: "이제 {name}님과 친구야! 그림을 구경하러 가 볼까?",
    en: "You and {name} are friends now! Go see their drawings.",
    ja: "{name}さんと友だちになったよ！絵を見にいこう。",
    "zh-Hans": "你和 {name} 成为朋友啦！去看看 TA 的画吧。",
    "zh-Hant": "你和 {name} 成為朋友囉！去看看對方的畫吧。",
  },
  REMOVED: {
    ko: "신고받은 내용을 확인하고 지웠어요. 이유: {reason}",
    en: "We reviewed a report and removed something you posted. Reason: {reason}",
    ja: "通報された内容を確認し、削除しました。理由：{reason}",
    "zh-Hans": "我们核实了举报，并删除了你发布的内容。原因：{reason}",
    "zh-Hant": "我們確認了檢舉，並刪除了你發布的內容。原因：{reason}",
  },
  PROFILE_REMOVED: {
    ko: "신고받은 프로필을 확인하고 사진과 닉네임을 지웠어요. 이유: {reason}",
    en: "We reviewed a report and reset your photo and nickname. Reason: {reason}",
    ja: "通報されたプロフィールを確認し、写真とニックネームをリセットしました。理由：{reason}",
    "zh-Hans": "我们核实了举报，并重置了你的头像和昵称。原因：{reason}",
    "zh-Hant": "我們確認了檢舉，並重設了你的大頭貼和暱稱。原因：{reason}",
  },
  PORTRAIT: {
    ko: "{name}님이 너를 그려 줬어! 너만 볼 수 있어.",
    en: "{name} drew you! Only you can see it.",
    ja: "{name}さんがきみを描いてくれたよ！見られるのはきみだけ。",
    "zh-Hans": "{name} 画了你！只有你能看到哦。",
    "zh-Hant": "{name} 畫了你！只有你看得到喔。",
  },
} satisfies Record<string, Texts>;

/** 신고하는 이유 */
export const REASONS = {
  SEXUAL: {
    ko: "성적인 내용",
    en: "Sexual content",
    ja: "性的な内容",
    "zh-Hans": "色情内容",
    "zh-Hant": "色情內容",
  },
  VIOLENCE: {
    ko: "폭력적이거나 위험한 내용",
    en: "Violent or dangerous content",
    ja: "暴力的または危険な内容",
    "zh-Hans": "暴力或危险内容",
    "zh-Hant": "暴力或危險內容",
  },
  ABUSE: {
    ko: "괴롭힘이나 혐오",
    en: "Harassment or hate",
    ja: "いやがらせやヘイト",
    "zh-Hans": "骚扰或仇恨",
    "zh-Hant": "騷擾或仇恨",
  },
  SPAM: {
    ko: "스팸이나 광고",
    en: "Spam or ads",
    ja: "スパムや広告",
    "zh-Hans": "垃圾信息或广告",
    "zh-Hant": "垃圾訊息或廣告",
  },
  OTHER: {
    ko: "기타",
    en: "Something else",
    ja: "その他",
    "zh-Hans": "其他",
    "zh-Hant": "其他",
  },
} satisfies Record<string, Texts>;

const EMPTY: Texts = {
  ko: "빈 그림은 보낼 수 없어요.",
  en: "You can't send a blank drawing.",
  ja: "何も描いていない絵は送れません。",
  "zh-Hans": "不能提交空白的画。",
  "zh-Hant": "不能送出空白的畫。",
};

export const ERRORS = {
  NOT_FOUND: {
    ko: "찾을 수 없어요.",
    en: "We couldn't find that.",
    ja: "見つかりませんでした。",
    "zh-Hans": "没有找到。",
    "zh-Hant": "找不到。",
  },
  INTERNAL: {
    ko: "잠시 후 다시 시도해 주세요.",
    en: "Please try again in a moment.",
    ja: "少し待ってからもう一度お試しください。",
    "zh-Hans": "请稍后再试。",
    "zh-Hant": "請稍後再試一次。",
  },
  UNAUTHENTICATED: {
    ko: "로그인이 필요해요.",
    en: "Please log in.",
    ja: "ログインしてください。",
    "zh-Hans": "请先登录。",
    "zh-Hant": "請先登入。",
  },
  BAD_REQUEST: {
    ko: "요청 형식이 올바르지 않아요.",
    en: "Something was wrong with that request.",
    ja: "リクエストの形式が正しくありません。",
    "zh-Hans": "请求格式不正确。",
    "zh-Hant": "請求格式不正確。",
  },
  KEY_REQUIRED: {
    ko: "Idempotency-Key가 필요해요.",
    en: "Idempotency-Key is required.",
    ja: "Idempotency-Keyが必要です。",
    "zh-Hans": "缺少 Idempotency-Key。",
    "zh-Hant": "缺少 Idempotency-Key。",
  },
  FILE_TOO_LARGE: {
    ko: "그림 파일이 너무 커요.",
    en: "That drawing file is too large.",
    ja: "絵のファイルが大きすぎます。",
    "zh-Hans": "图片文件太大了。",
    "zh-Hant": "圖片檔案太大了。",
  },
  FILE_REQUIRED: {
    ko: "그림 파일이 필요해요.",
    en: "A drawing file is required.",
    ja: "絵のファイルが必要です。",
    "zh-Hans": "需要图片文件。",
    "zh-Hant": "需要圖片檔案。",
  },
  PNG_ONLY: {
    ko: "PNG 그림만 보낼 수 있어요.",
    en: "Only PNG drawings can be sent.",
    ja: "送れるのはPNGの絵だけです。",
    "zh-Hans": "只能提交 PNG 图片。",
    "zh-Hant": "只能送出 PNG 圖片。",
  },
  IMAGE_SIZE: {
    ko: "그림은 {max}px 이하여야 해요.",
    en: "Drawings must be {max}px or smaller.",
    ja: "絵は{max}px以下にしてください。",
    "zh-Hans": "图片不能超过 {max}px。",
    "zh-Hant": "圖片不能超過 {max}px。",
  },
  UNREADABLE: {
    ko: "그림 파일을 읽을 수 없어요.",
    en: "We couldn't read that drawing file.",
    ja: "絵のファイルを読み込めませんでした。",
    "zh-Hans": "无法读取图片文件。",
    "zh-Hant": "無法讀取圖片檔案。",
  },
  PNG_FORMAT: {
    ko: "8비트 RGB 또는 RGBA PNG만 보낼 수 있어요.",
    en: "Only 8-bit RGB or RGBA PNGs can be sent.",
    ja: "送れるのは8ビットのRGBまたはRGBAのPNGだけです。",
    "zh-Hans": "只能提交 8 位 RGB 或 RGBA 的 PNG。",
    "zh-Hant": "只能送出 8 位元 RGB 或 RGBA 的 PNG。",
  },
  EMPTY_DRAWING: EMPTY,
  BLOCKED_TEXT: {
    ko: "욕설이나 성적인 말, 혐오 표현이 들어 있어요. 고쳐서 다시 보내 주세요.",
    en: "This contains offensive or sexual language. Please change it and try again.",
    ja: "悪口や性的な言葉、差別的な表現が含まれています。直してからもう一度送ってください。",
    "zh-Hans": "内容包含脏话、色情或歧视性词语，请修改后再试。",
    "zh-Hant": "內容包含髒話、色情或歧視性字眼，請修改後再試一次。",
  },
  BLOCKED_DRAWING: {
    ko: "선정적이거나 잔인해 보이는 그림이나 사진은 올릴 수 없어요. 바꿔서 다시 보내 주세요.",
    en:
      "Drawings or photos that look sexual or gory can't be posted. Please change it and try again.",
    ja: "性的または残酷に見える絵や写真は投稿できません。変えてからもう一度送ってください。",
    "zh-Hans": "看起来色情或血腥的画或照片不能发布，请修改后再试。",
    "zh-Hant": "看起來色情或血腥的畫或照片不能發布，請修改後再試一次。",
  },
  BAD_STROKES: {
    ko: "그림 형식이 올바르지 않아요.",
    en: "Something was wrong with that drawing.",
    ja: "絵の形式が正しくありません。",
    "zh-Hans": "画的格式不正确。",
    "zh-Hant": "畫的格式不正確。",
  },
  TEXT_REQUIRED: {
    ko: "내용을 적어 주세요.",
    en: "Please write something.",
    ja: "内容を入力してください。",
    "zh-Hans": "请写点内容。",
    "zh-Hant": "請寫點內容。",
  },
  TEXT_LENGTH: {
    ko: "1~{max}자로 적어 주세요.",
    en: "Please use 1 to {max} characters.",
    ja: "1〜{max}文字で入力してください。",
    "zh-Hans": "请输入 1–{max} 个字。",
    "zh-Hant": "請輸入 1–{max} 個字。",
  },
  NICKNAME_LENGTH: {
    ko: "닉네임: 1~{max}자로 적어 주세요.",
    en: "Nicknames must be 1 to {max} characters.",
    ja: "ニックネームは1〜{max}文字で入力してください。",
    "zh-Hans": "昵称请输入 1–{max} 个字。",
    "zh-Hant": "暱稱請輸入 1–{max} 個字。",
  },
  GROUP_NAME_LENGTH: {
    ko: "그룹 이름: 1~{max}자로 적어 주세요.",
    en: "Group names must be 1 to {max} characters.",
    ja: "グループ名は1〜{max}文字で入力してください。",
    "zh-Hans": "群组名请输入 1–{max} 个字。",
    "zh-Hant": "群組名稱請輸入 1–{max} 個字。",
  },
  TERMS_CHANGED: {
    ko: "앱을 새 버전으로 바꿔 주세요.",
    en: "Please update the app.",
    ja: "アプリを最新版に更新してください。",
    "zh-Hans": "请更新到最新版本。",
    "zh-Hant": "請更新到最新版本。",
  },
  PROFILE_REQUIRED: {
    ko: "먼저 닉네임을 정해 주세요.",
    en: "Pick a nickname first.",
    ja: "先にニックネームを決めてください。",
    "zh-Hans": "请先取一个昵称。",
    "zh-Hant": "請先取一個暱稱。",
  },
  INVALID_JOIN_CODE: {
    ko: "코드를 다시 확인해 주세요.",
    en: "Please check the code and try again.",
    ja: "コードをもう一度ご確認ください。",
    "zh-Hans": "请再确认一下邀请码。",
    "zh-Hant": "請再確認一次邀請碼。",
  },
  GROUP_FULL: {
    ko: "그룹 정원이 가득 찼어요.",
    en: "This group is full.",
    ja: "このグループは満員です。",
    "zh-Hans": "这个群组已经满员了。",
    "zh-Hant": "這個群組已經滿了。",
  },
  INVALID_FRIEND_CODE: {
    ko: "친구 코드를 다시 확인해 주세요.",
    en: "Please check the friend code and try again.",
    ja: "友だちコードをもう一度ご確認ください。",
    "zh-Hans": "请再确认一下好友码。",
    "zh-Hant": "請再確認一次好友碼。",
  },
  CANNOT_BEFRIEND_SELF: {
    ko: "내 코드예요. 친구의 코드를 적어 주세요.",
    en: "That's your own code. Enter a friend's code.",
    ja: "自分のコードです。友だちのコードを入力してください。",
    "zh-Hans": "这是你自己的好友码，请输入朋友的好友码。",
    "zh-Hant": "這是你自己的好友碼，請輸入朋友的好友碼。",
  },
  BLOCKED: {
    ko: "차단한 사람이에요. 먼저 차단을 풀어 주세요.",
    en: "You've blocked this person. Unblock them first.",
    ja: "ブロックしている人です。先にブロックを解除してください。",
    "zh-Hans": "你已拉黑此人，请先解除拉黑。",
    "zh-Hant": "你已封鎖此人，請先解除封鎖。",
  },
  OWNER_ONLY: {
    ko: "방장만 할 수 있어요.",
    en: "Only the group owner can do that.",
    ja: "リーダーだけができます。",
    "zh-Hans": "只有群主可以操作。",
    "zh-Hant": "只有群主可以這麼做。",
  },
  NO_TURN_TO_SKIP: {
    ko: "지금은 불참할 차례가 없어요.",
    en: "You don't have a turn to skip right now.",
    ja: "今はパスできる番がありません。",
    "zh-Hans": "现在没有可以跳过的回合。",
    "zh-Hant": "現在沒有可以跳過的回合。",
  },
  TURN_NOT_ACTIVE: {
    ko: "지금은 참여할 수 있는 차례가 아니에요.",
    en: "It's not your turn right now.",
    ja: "今はあなたの番ではありません。",
    "zh-Hans": "现在还没轮到你。",
    "zh-Hant": "現在還沒輪到你。",
  },
  TURN_SUBMITTED: {
    ko: "이미 제출한 차례예요.",
    en: "You've already sent this turn.",
    ja: "この番はもう提出済みです。",
    "zh-Hans": "这一轮你已经提交过了。",
    "zh-Hant": "這一輪你已經交過了。",
  },
  IDEMPOTENCY_CONFLICT: {
    ko: "같은 요청 키로 다른 내용을 보냈어요.",
    en: "That request was already used for something else.",
    ja: "同じリクエストキーで違う内容が送られました。",
    "zh-Hans": "同一个请求提交了不同的内容。",
    "zh-Hant": "同一個請求送出了不同的內容。",
  },
  ROLE_MISMATCH: {
    ko: "역할이 바뀌었어요. 화면을 새로 고쳐 주세요.",
    en: "Your role changed. Please refresh the screen.",
    ja: "役割が変わりました。画面を更新してください。",
    "zh-Hans": "你的角色变了，请刷新页面。",
    "zh-Hant": "你的角色變了，請重新整理畫面。",
  },
  NO_ACTIVE_TURN: {
    ko: "지금은 찌를 사람이 없어요.",
    en: "There's no one to poke right now.",
    ja: "今はつつける人がいません。",
    "zh-Hans": "现在没有可以戳的人。",
    "zh-Hant": "現在沒有可以戳的人。",
  },
  CANNOT_NUDGE_SELF: {
    ko: "지금은 내 차례예요!",
    en: "It's your own turn!",
    ja: "今は自分の番です！",
    "zh-Hans": "现在轮到你自己啦！",
    "zh-Hant": "現在輪到你自己囉！",
  },
  NUDGE_TOO_SOON: {
    ko: "조금 더 기다렸다가 찔러 주세요.",
    en: "Give them a little longer before you poke.",
    ja: "もう少し待ってからつついてください。",
    "zh-Hans": "再等一会儿再戳吧。",
    "zh-Hant": "再等一下再戳吧。",
  },
  ROUND_NOT_FINISHED: {
    ko: "아직 릴레이가 끝나지 않았어요.",
    en: "This relay isn't finished yet.",
    ja: "リレーはまだ終わっていません。",
    "zh-Hans": "接力还没有结束。",
    "zh-Hant": "接力還沒結束。",
  },
  TOO_MANY_COMMENTS: {
    ko: "댓글이 가득 찼어요.",
    en: "There's no room for more comments.",
    ja: "コメントがいっぱいです。",
    "zh-Hans": "评论已经满了。",
    "zh-Hant": "留言已經滿了。",
  },
  BAD_PUSH_TOKEN: {
    ko: "푸시 토큰이 올바르지 않아요.",
    en: "That push token isn't valid.",
    ja: "プッシュトークンが正しくありません。",
    "zh-Hans": "推送令牌不正确。",
    "zh-Hant": "推播權杖不正確。",
  },
  BAD_GAME_SETTINGS: {
    ko: "게임 설정이 올바르지 않아요.",
    en: "Those game settings aren't valid.",
    ja: "ゲームの設定が正しくありません。",
    "zh-Hans": "游戏设置不正确。",
    "zh-Hant": "遊戲設定不正確。",
  },
  NOT_A_PLAYER: {
    ko: "이번 게임은 구경하고 다음부터 함께해요.",
    en: "Watch this one and join in on the next game.",
    ja: "今回は見学して、次のゲームから参加しましょう。",
    "zh-Hans": "这局先观战，下一局再一起玩吧。",
    "zh-Hant": "這場先觀戰，下一場再一起玩吧。",
  },
  DRAWING_SUBMITTED: {
    ko: "이미 그림을 냈어요.",
    en: "You've already sent your drawing.",
    ja: "もう絵を提出しています。",
    "zh-Hans": "你已经交过画了。",
    "zh-Hant": "你已經交過畫了。",
  },
  TIME_OVER: {
    ko: "그릴 수 있는 시간이 지났어요.",
    en: "Time's up for drawing.",
    ja: "絵を描ける時間が過ぎました。",
    "zh-Hans": "画画的时间已经过了。",
    "zh-Hant": "畫畫的時間已經過了。",
  },
  NOT_YOUR_TURN_YET: {
    ko: "아직 내 차례가 아니에요.",
    en: "It's not your turn yet.",
    ja: "まだあなたの番ではありません。",
    "zh-Hans": "还没轮到你。",
    "zh-Hant": "還沒輪到你。",
  },
  NOT_STARTED: {
    ko: "시작 버튼을 먼저 눌러 주세요.",
    en: "Tap Start first.",
    ja: "先にスタートを押してください。",
    "zh-Hans": "请先点开始。",
    "zh-Hant": "請先按開始。",
  },
  CANNOT_REST: {
    ko: "지금은 쉴 수 없어요.",
    en: "You can't sit this one out right now.",
    ja: "今はお休みできません。",
    "zh-Hans": "现在不能休息。",
    "zh-Hant": "現在不能休息。",
  },
  ALREADY_VOTED: {
    ko: "이미 투표했어요.",
    en: "You've already voted.",
    ja: "もう投票しています。",
    "zh-Hans": "你已经投过票了。",
    "zh-Hant": "你已經投過票了。",
  },
  VOTING_CLOSED: {
    ko: "지금은 투표할 수 없어요.",
    en: "Voting isn't open right now.",
    ja: "今は投票できません。",
    "zh-Hans": "现在不能投票。",
    "zh-Hant": "現在不能投票。",
  },
  VOTER_NOT_ELIGIBLE: {
    ko: "그림을 낸 사람만 투표할 수 있어요.",
    en: "Only people who sent a drawing can vote.",
    ja: "投票できるのは絵を提出した人だけです。",
    "zh-Hans": "只有交了画的人才能投票。",
    "zh-Hant": "只有交了畫的人才能投票。",
  },
  CANNOT_VOTE_SELF: {
    ko: "내 그림에는 투표할 수 없어요.",
    en: "You can't vote for your own drawing.",
    ja: "自分の絵には投票できません。",
    "zh-Hans": "不能投给自己的画。",
    "zh-Hant": "不能投給自己的畫。",
  },
  GAME_NOT_FINISHED: {
    ko: "아직 게임이 끝나지 않았어요.",
    en: "This game isn't finished yet.",
    ja: "ゲームはまだ終わっていません。",
    "zh-Hans": "游戏还没有结束。",
    "zh-Hant": "遊戲還沒結束。",
  },
} satisfies Record<string, Texts>;
