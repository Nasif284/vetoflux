// Each pair is a character and the ASCII one it looks like.
function twinMap(pairs: string): ReadonlyMap<string, string> {
  return new Map(pairs.split(" ").map((pair) => [pair.charAt(0), pair.charAt(1)]));
}

const ASCII_TWINS = twinMap(
  [
    "аa еe оo рp сc хx уy үy іi јj ѕs ԁd һh ԛq ԝw ӏl",
    "АA ВB ЕE КK МM НH ОO РP СC ТT ХX УY ҮY ІI ЈJ ЅS ӀI",
    "αa οo νv ρp ιi κk υu ΑA ΒB ΕE ΖZ ΗH ΙI ΚK ΜM ΝN ΟO ΡP ΤT ΥY ΧX",
    "ɡg ɑa ıi ℮e ⍺a ∕/ ⁄/ ⧸/ ╱/ ∶: ꞉: ‐- ‑-",
  ].join(" "),
);
// Only for comparing lines: ordinary in their own scripts, so not suspicious by themselves.
const COMPARED_TWINS = twinMap(
  [
    "০0 ०0 ੦0 ૦0 ୦0 ௦0 ౦0 ೦0 ൦0 ๐0 ໐0 ၀0 ០0 ߀0 ٥0 ۵0 〇0",
    "١1 ۱1 ߁1 ৪8 ੪8 ৭9 १9 ૩3 ੩3 ㅇo ㅣl 丨l ー- 一- ノ/",
  ].join(" "),
);
const ASCII_LETTER = /[a-z]/i;
const ASCII_LETTER_OR_DIGIT = /[a-z0-9]/i;
const ACCENTED_LATIN = /^[a-z]\p{M}+$/iu;
const PLAIN_LATIN = "ßẞæÆøØœŒđĐłŁþÞðÐħĦŋŊəƏƙƘɗƊɓƁɛƐɔƆƴƳ";
const LATIN = /\p{Script=Latin}/u;
const GREEK_WORD = /^[\p{Script=Greek}\p{M}]+$/u;
// Many letters of these look like Latin ones, so inside a Latin word each is suspicious.
const TWIN_ALPHABET =
  /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Coptic}\u00b5]/u;
// Alphabets that are often joined to Latin words, with few letters like Latin ones.
const DISTINCT_ALPHABET =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Devanagari}\p{scx=Bengali}]/u;
// The few that do look like a Latin letter, a digit, a dash or a slash.
const DISTINCT_TWIN = /^[ㅇㅣㅡ丨〇ー一二ニノソンん丶丿ロ口エ工]$/u;
// Hardly ever used, and full of letters that look like Latin capitals.
const LATIN_LIKE_ALPHABET =
  /[\p{Script=Lisu}\p{Script=Cherokee}\p{Script=Deseret}\p{Script=Osage}]/u;
// A JSON escape such as \n is matched first, so its letter does not count as a Latin one.
const ESCAPE_OR_WORD = /\\[nrtbf]|[\p{L}\p{M}\p{N}\p{Cf}\p{Default_Ignorable_Code_Point}._@]+/gu;
const UNIT = /^[\d.]*[\u00b5\u03bc](?:sec|[smglLAVWFHTM])?\.?$/u;
const LETTER = /\p{L}/gu;
// Joined to Latin letters on both sides; ʻ and ʼ are ordinary apostrophes there.
const FOREIGN_RUN = /[^\p{Script=Latin}\p{M}\p{N}._@\u02bb\u02bc]+/gu;
const NON_ASCII = /\P{ASCII}/gu;
const NON_ASCII_RUN = /\P{ASCII}+/gu;
const DIGIT_RUN = /\p{Nd}+/gu;
const SYMBOL_TWIN = /[\u2010\u2011\u2044\u212e\u2215\u2236\u237a\u2571\u29f8\ua789]/u;
// Compatibility forms that people do write: superscripts, symbols, ª, º and the ellipsis.
const USUAL_FORM = /[\p{No}\p{So}\p{Z}ªºℹ…]/u;
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;
// Usual in Chinese, Armenian or Hebrew text, so only suspicious between ASCII characters.
const FOREIGN_PUNCTUATION =
  /^[\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\u3002\u0589\u05c3]$/u;
const ASCII_NOT_QUOTE = /[\x21\x23-\x26\x28-\x7e]/;
const TOKEN = /[^\s"'<>()]+/gu;
const ADDRESS = /@|:\/\/|\.[a-z]{2}/i;
const FILE_NAME = /^[^@/]+\.(?:pdf|docx?|xlsx?|pptx?|txt|csv|json|xml|png|jpe?g|gif)[.,;:!?]*$/iu;
// Nobody takes these for a part of an address.
const CLEARLY_APART = /[—…‘’“”«»→←⇒•\u{1f300}-\u{1faff}]/u;
const PUNCTUATION = /\p{P}/u;
// Two patterns, both linear: a single one for either kind of key was slow on many quotes.
const JSON_KEYS = [/^ *"(?:[^"\\\n]|\\.)*"(?=\s*:)/gmu, /"[^"\n]*"(?=\s*:)/gu];

export interface IFoundCharacter {
  readonly index: number;
  readonly character: string;
}

function charactersOf(part: string, start: number): IFoundCharacter[] {
  return [...part.matchAll(NON_ASCII)].map(({ 0: character, index }) => ({
    index: start + index,
    character,
  }));
}

/** Whether the characters right before and after a part of the text both match. */
function isBetween(text: string, start: number, part: string, neighbour: RegExp): boolean {
  return neighbour.test(text.charAt(start - 1)) && neighbour.test(text.charAt(start + part.length));
}

function isUnusualLatin(letter: string): boolean {
  return (
    LATIN.test(letter) &&
    !ASCII_LETTER.test(letter) &&
    !PLAIN_LATIN.includes(letter) &&
    !ACCENTED_LATIN.test(letter.normalize("NFD")) &&
    !USUAL_FORM.test(letter)
  );
}

/** A lower-case Greek word is left alone: "και" is an ordinary word that has only such letters. */
function isTwinWord(letters: readonly string[], isAlone: boolean): boolean {
  const word = letters.join("");
  return (
    !isAlone &&
    letters.every((letter) => ASCII_TWINS.has(letter)) &&
    !(GREEK_WORD.test(word) && word === word.toLowerCase())
  );
}

/** A single letter between spaces, as the Russian "а" or "с", is a word of its own. */
function standsAlone(text: string, start: number, word: string): boolean {
  const isAtEdge = (character: string) => character === "" || /\s/.test(character);
  return (
    word.length === 1 &&
    (isAtEdge(text.charAt(start - 1)) || isAtEdge(text.charAt(start + word.length)))
  );
}

function findInWords(text: string): IFoundCharacter[] {
  return [...text.matchAll(ESCAPE_OR_WORD)].flatMap(({ 0: word, index: start }) => {
    if (word.startsWith("\\") || UNIT.test(word)) {
      return [];
    }
    const letters = [...word.matchAll(LETTER)];
    const isMixed = LATIN.test(word);
    const isTwin = isTwinWord(
      letters.map(([letter]) => letter),
      standsAlone(text, start, word),
    );
    const suspicious = letters
      .filter(
        ([letter]) =>
          isTwin ||
          isUnusualLatin(letter) ||
          LATIN_LIKE_ALPHABET.test(letter) ||
          (isMixed && TWIN_ALPHABET.test(letter)),
      )
      .map(({ 0: character, index }) => ({ index: start + index, character }));
    return isMixed ? [...suspicious, ...findForeignRuns(word, start)] : suspicious;
  });
}

/** Letters of any other script in the middle of a Latin word, as in "gסogle". */
function findForeignRuns(word: string, start: number): IFoundCharacter[] {
  return [...word.matchAll(FOREIGN_RUN)]
    .filter(({ 0: run, index }) => isBetween(word, index, run, LATIN) && !isProse(run))
    .flatMap(({ 0: run, index }) => charactersOf(run, start + index));
}

/** Text of a script that is often written right next to Latin words, and looks like none. */
function isProse(run: string): boolean {
  return Array.from(run).some(
    (character) => DISTINCT_ALPHABET.test(character) && !DISTINCT_TWIN.test(character),
  );
}

/** A symbol that is always suspicious, or a form that turns into ASCII when it is normalised. */
function isAsciiForm(character: string): boolean {
  return (
    SYMBOL_TWIN.test(character) ||
    (!FOREIGN_PUNCTUATION.test(character) &&
      !USUAL_FORM.test(character) &&
      PRINTABLE_ASCII.test(character.normalize("NFKC")))
  );
}

/** Characters that are ordinary in their own text, but not between ASCII ones. */
function findBetweenAscii(text: string): IFoundCharacter[] {
  return [...text.matchAll(NON_ASCII_RUN)]
    .filter(({ 0: run, index }) => {
      const characters = Array.from(run);
      return (
        (characters.every((character) => FOREIGN_PUNCTUATION.test(character)) &&
          isBetween(text, index, run, ASCII_NOT_QUOTE)) ||
        (characters.every((character) => DISTINCT_TWIN.test(character)) &&
          isBetween(text, index, run, ASCII_LETTER_OR_DIGIT))
      );
    })
    .flatMap(({ 0: run, index }) => charactersOf(run, index));
}

/** Digits of another script next to a Latin word: the Bengali 4, for example, looks like an 8. */
function findDigits(text: string): IFoundCharacter[] {
  return [...text.matchAll(DIGIT_RUN)]
    .filter(({ 0: run, index }) => {
      const before = text
        .slice(Math.max(0, index - 2), index)
        .replace(/ $/, "")
        .slice(-1);
      const after = text.slice(index + run.length, index + run.length + 2).replace(/^ /, "");
      return ASCII_LETTER_OR_DIGIT.test(before) || /^[a-z0-9]/i.test(after);
    })
    .flatMap(({ 0: run, index }) => charactersOf(run, index));
}

/** Security: nobody reads a host or an e-mail address closely, so hardly anything passes there. */
function findInAddresses(text: string): IFoundCharacter[] {
  return [...text.matchAll(TOKEN)]
    .filter(([token]) => ADDRESS.test(token) && !FILE_NAME.test(token))
    .flatMap(({ 0: token, index: start }) =>
      [...token.matchAll(NON_ASCII_RUN)].flatMap(({ 0: run, index }) => {
        const isInside = isBetween(token, index, run, ASCII_LETTER_OR_DIGIT) && !isProse(run);
        return charactersOf(run, start + index).filter(
          ({ character }) =>
            !CLEARLY_APART.test(character) &&
            (isInside || !(PUNCTUATION.test(character) || DISTINCT_ALPHABET.test(character))),
        );
      }),
    );
}

/** Security: the name of a field is not read closely either. */
function findInKeys(text: string): IFoundCharacter[] {
  return JSON_KEYS.flatMap((pattern) =>
    [...text.matchAll(pattern)].flatMap(({ 0: key, index }) => charactersOf(key, index)),
  );
}

/** Security: characters that a person would take for others, as in the name of a fake host. */
export function findLookAlikes(text: string): IFoundCharacter[] {
  const found = new Map(
    [
      ...charactersOf(text, 0).filter(({ character }) => isAsciiForm(character)),
      ...findInWords(text),
      ...findBetweenAscii(text),
      ...findDigits(text),
      ...findInAddresses(text),
      ...findInKeys(text),
    ].map(({ index, character }) => [index, character]),
  );
  return [...found].map(([index, character]) => ({ index, character }));
}

export function toAsciiTwins(text: string): string {
  return text.replace(
    NON_ASCII,
    (character) => ASCII_TWINS.get(character) ?? COMPARED_TWINS.get(character) ?? character,
  );
}
