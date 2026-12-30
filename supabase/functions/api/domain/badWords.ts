// 다른 사람에게 보이는 글에서 욕설, 성적인 말, 혐오 표현을 찾는다.
// 공개 목록(LDNOOBW, CC BY 4.0, github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words)을
// 참고해 골랐다. 그 목록에는 "미친", "유모", "おしり", "性"처럼 평범한 말도 많아 그대로 쓰지 않는다.
// 앞뒤 조건은 "솜씨발휘", "질병신고", "パチンコ", "路口交通"처럼 우연히 겹치는 말을 빼려는 것이다.
// "보지 마", "자지 마"처럼 평범한 말과 구별할 수 없는 낱말은 넣지 않고 신고로 받는다.

/** 이 글자 바로 앞에 한글이 없을 때만 */
const ALONE = "(?<![가-힣])";

const KOREAN = [
  `(?<![솜글날맵맘말불볍홀저가])씨+[발팔빨벌]`,
  `${ALONE}[시씌쉬]+[발팔빨벌](?![점역택표행전급생효굽목음길사령포아언송매자])`,
  `(?<![가-힣0-9])[시씨]\\s+발(?![가-힣])`,
  `${ALONE}씨바(?![가-힣])`,
  "[좆좃]",
  "좇[같까밥]",
  "개[새색쉐][끼기키]",
  "(?:씹|병신|미친)\\s?새끼",
  `${ALONE}[이저그]새끼(?![고강오돼토곰양])`,
  "^새끼야",
  "개자식",
  "[쌍썅]놈|[쌍썅]년|잡년|계집년|화냥년|미친년",
  "(?<![질발화역지])[병븅]신(?![고청])",
  "(?<!아)지랄|염병할",
  "니\\s?[애에]미|느금마|니미럴|엠창|엄창",
  "씹(?:년|놈|창|할|팔|물)|개씹",
  `${ALONE}존나`,
  `${ALONE}닥쳐`,
  "(?<![에들서])섹스(?!턴|텟)",
  "섹[파골]|야동|야애니|포르노",
  "강간(?!다)|윤간|근친상간|성폭행|성추행",
  "(?<![강])창녀|창년",
  "[보자]지털|보지년|개보지|왕자지|개자지",
  "자위[행질]|딸딸이|빠구리|사까시|후장",
  "짱깨|쪽바리|깜둥이|한남충|김치녀|된장녀",
  "뒤져라|나가\\s?뒤[져질]|자살해|(?<![가-힣])뒈져",
  // 첫소리만 적은 욕
  "(?<![ㄱ-ㅎ])(?:[ㅅㅆ]ㅂ|ㅂㅅ|ㅄ|ㅈㄹ|ㅈㄴ|ㄲㅈ)(?![ㄱ-ㅎ])",
  "(?<![ㄱ-ㅎ])(?:[ㅅㅆ]ㅂ[ㄹㄴㅅ]|ㄱㅅㄲ|ㅁㅊㄴ|ㄴㄱㅁ)(?![ㄱ-ㅎ])",
];

const ENGLISH = [
  "f+u+c+k+|\\bf[*_#.-]+c?k|\\bfck|\\bfuk(?:ing|er)?\\b|\\bphuck",
  "\\bshi+t+(?=$|[^a-z]|s\\b|ty|ting|ter|head|hole|face|show|bag)|bullshit|\\bsh[*_#-]+t\\b|horseshit|dipshit",
  "b+i+t+c+h+|\\bb[*_#-]+tch\\b",
  "\\bcunts?\\b|\\btwats?\\b|\\bwank(?:er|ers|ing)?\\b",
  "\\basse?s?holes?\\b|\\barseholes?\\b|\\bdumbass|\\bbastards?\\b",
  "\\bdickheads?\\b|\\bdick pics?\\b|\\bsuck (?:my|a|your) (?:dick|cock)\\b|\\bcocksuck",
  "\\bmotherf|\\bstfu\\b|\\bkys\\b|\\bkill (?:yourself|urself)\\b",
  "\\bnigg(?:er|a)s?\\b|\\bfag(?:got|gots)\\b|\\bretards?\\b|\\bretarded\\b",
  "\\bkikes?\\b|\\bchinks\\b|\\bgooks?\\b|\\bwetbacks?\\b|\\btrann(?:y|ies)\\b",
  "\\bsluts?\\b|\\bslutty\\b|\\bwhores?\\b",
  "\\bporn|\\bhentai\\b|\\bsex\\b|\\bnudes\\b|\\bmilfs?\\b",
  "\\bpenis(?:es)?\\b|\\bvaginas?\\b|\\bpussy\\b(?!\\s?(?:cat|willow))|\\bclit(?:oris)?\\b",
  "\\bblow\\s?jobs?\\b|\\bhand\\s?jobs?\\b|\\bcumshots?\\b|\\bcreampie",
  "\\bdildos?\\b|\\bmasturbat|\\borgasms?\\b|\\borgy\\b|\\bgang\\s?bang|\\bjerk(?:ing)? off\\b",
  "\\braped?\\b|\\brapists?\\b|\\bpa?edophiles?\\b|\\bincest",
];

/** 가타카나를 히라가나로 바꾼 글과 비교한다. */
const JAPANESE = [
  "(?<![ぱばろいちんよごくうきゅー0-9])ちん[こぽ](?!う)",
  "(?<![ろいちんよじごくうきゅーにめまー0-9])まんこ(?!め)",
  "(?<![えにゆさーっ])せっくす(?!てっと)",
  "ふぇらちお|おなにー|くんにりんぐす|ぺにす|(?<![ー])でぃるど",
  "(?<![ぐどふ])れいぷ|強姦|輪姦|獣姦|近親相姦",
  "ぽるの(?!ぐらふぃてぃ)|中出し|手こき|ぶっかけ(?!うどん|そば|ご飯|ごはん|飯)",
  "やりまん|くそ(?:野郎|やろう|がき|ばばあ|じじい|ったれ)|糞野郎|びっち(?![りょ])",
  "死ね(?![なばるま])|殺すぞ|ぶっ殺|(?<![ぁ-ん])しね(?![ぁ-んー\\p{Script=Han}])",
  "きちがい|気違い|売春|援交|まざーふぁっかー|ふぁっきゅー",
];

/** 간체와 번체를 함께 적는다. */
const CHINESE = [
  "(?<![体體做早])操[你妳他她它][妈媽娘爸祖全老大]|(?<![体體做早])操(?:逼|屄|蛋)|肏|屄",
  "[干幹][你妳您恁]娘",
  "日你[妈媽娘大]|[草艹][你妳][妈媽]|草泥[马馬]",
  "[傻煞][逼屄]|傻[比笔](?=$|\\P{L}|[的吧啊])|[妈媽][逼屄]|[骚騷]逼|[装裝]逼",
  "[他她][妈媽]的(?=$|\\P{L}|[什怎真好太滚滾是])|(?<![妈媽姨姑舅我你他她大小是])[妈媽]的(?=$|\\P{L})",
  "王八蛋|狗日的|婊子|[贱賤]人|[贱賤][货貨]|[骚騷][货貨]|[荡蕩][妇婦]",
  "[鸡雞][巴吧]|[机機][掰巴]|[鸡雞]掰|[懒懶][叫教]|屌你|[冚咸]家[铲鏟]|仆街",
  "\\b(?:w?cnm|nmsl|wqnmlgb)\\b",
  "(?<![失出过過回])去死(?![海亡神角]|的)",
  "(?<![叫当當看称稱])做[爱愛](?![情心好国國护護吃做])",
  "(?<![理个個女男特一次弹彈感异異同惰品])性交(?![流友易通往代换換付给給谈談])",
  "(?<![路出进進港窗人关關])口交(?![通易接流汇匯给給叉替代])|肛交|乳交",
  "[强強][奸姦暴]你?(?!风|風)|[轮輪][奸姦]|[迷诱誘][奸姦]",
  "(?<![角景脸臉特绿綠])色情|[阴陰][茎莖道唇]|(?<![乌烏海金])[龟龜][头頭](?![鱼魚])",
  "(?<![独獨])自慰(?![问問劳勞])|打[飞飛][机機](?![票的])|嫖娼|[卖賣]淫|[约約]炮",
  "支那|黑鬼",
];

const any = (patterns: string[]) => new RegExp(patterns.join("|"), "u");
const [KO, EN, JA, ZH] = [KOREAN, ENGLISH, JAPANESE, CHINESE].map(any);

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  "$": "s",
  "!": "i",
};
const CJK = "[\\p{Script=Hangul}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー]";
const BETWEEN = new RegExp(`(?<=${CJK})[^\\p{L}\\p{M}ー\\s]+(?=${CJK})`, "gu");

/** 전각 글자와 보이지 않는 글자를 고른다. NFKC는 한글 낱자를 다른 글자로 바꾸므로 전체에 쓰지 않는다. */
const plain = (text: string): string =>
  text.normalize("NFC").replace(/[\uff01-\uff9f]+/g, (s) => s.normalize("NFKC"))
    .replace(/[\p{Cf}\ufe0f\u3164\u115f\u1160]/gu, "").toLowerCase();

const hiragana = (text: string): string =>
  text.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** 앱의 언어와 관계없이 다섯 언어의 말을 모두 찾는다. */
export function hasBadWords(text: string): boolean {
  const written = plain(text);
  // "씨.발", "시1발"처럼 사이에 끼운 기호와 숫자를 뺀다. 띄어쓰기는 "솜씨 발휘" 때문에 남긴다.
  const joined = written.replace(BETWEEN, "");
  // "f u c k", "f.u.c.k"처럼 한 글자씩 뗀 영어를 붙인다.
  const spelled = written.replace(
    /(?<![a-z])(?:[a-z][\s.,\-_*]+){2,}[a-z](?![a-z])/g,
    (s) => s.replace(/[^a-z]/g, ""),
  );
  const leet = written.replace(/[013457@$!]/g, (c) => LEET[c]);
  return [written, joined].some((t) => KO.test(t) || ZH.test(t) || JA.test(hiragana(t))) ||
    [written, spelled, leet].some((t) => EN.test(t));
}
