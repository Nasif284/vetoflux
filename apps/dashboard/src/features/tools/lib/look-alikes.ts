// Each pair is a character and the ASCII one it looks like.
const ASCII_TWINS: ReadonlyMap<string, string> = new Map(
  [
    "аa еe оo рp сc хx уy іi јj ѕs ԁd һh ԛq ԝw ӏl",
    "АA ВB ЕE КK МM НH ОO РP СC ТT ХX УY ІI ЈJ ЅS ӀI",
    "αa οo νv ρp ιi κk υu ΑA ΒB ΕE ΖZ ΗH ΙI ΚK ΜM ΝN ΟO ΡP ΤT ΥY ΧX",
    "ɡg ɑa ıi ∕/ ⁄/ ⧸/ ∶: ꞉: ‐- ‑-",
  ]
    .join(" ")
    .split(" ")
    .map((pair) => [pair.charAt(0), pair.charAt(1)]),
);
const ASCII_LETTER = /[a-z]/i;
const ACCENTED_LATIN = /^[a-z]\p{M}+$/iu;
const PLAIN_LATIN = "ßẞæÆøØœŒđĐłŁþÞðÐħĦŋŊ";
const LATIN = /\p{Script=Latin}/u;
const GREEK_WORD = /^[\p{Script=Greek}\p{M}]+$/u;
// Alphabets whose letters nobody takes for Latin ones, and that are often joined to Latin words.
const DISTINCT_ALPHABET =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Devanagari}\p{scx=Bengali}]/u;
// Hardly ever used, and full of letters that look like Latin capitals.
const LATIN_LIKE_ALPHABET =
  /[\p{Script=Lisu}\p{Script=Cherokee}\p{Script=Deseret}\p{Script=Osage}]/u;
// A JSON escape such as \n is matched first, so its letter does not count as a Latin one.
const ESCAPE_OR_WORD = /\\[nrtbf]|[\p{L}\p{M}\p{N}\p{Cf}\p{Default_Ignorable_Code_Point}._@-]+/gu;
const LETTER = /\p{L}/gu;
const NON_ASCII = /\P{ASCII}/gu;
const PUNCTUATION_TWIN = /[\u2010\u2011\u2044\u2215\u2236\u29f8\ua789]/u;
// Compatibility forms that people do write: superscripts, symbols, ª, º and the ellipsis.
const USUAL_FORM = /[\p{No}\p{So}\p{Z}ªº…]/u;
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;
// Usual in Chinese and Japanese text, so it is only suspicious between two ASCII characters.
const WIDE_PUNCTUATION = /[\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\u3002]/u;
const AFTER_SCHEME = /:\/\/\S+/gu;
const JSON_KEY = /"(?:[^"\\\n]|\\.)*"(?=\s*:)/gu;

export interface FoundCharacter {
  readonly index: number;
  readonly character: string;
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

function findInWords(text: string): FoundCharacter[] {
  return [...text.matchAll(ESCAPE_OR_WORD)].flatMap(({ 0: word, index: start }) => {
    if (word.startsWith("\\")) {
      return [];
    }
    const letters = [...word.matchAll(LETTER)];
    const isMixed = LATIN.test(word);
    const isTwin = isTwinWord(
      letters.map(([letter]) => letter),
      standsAlone(text, start, word),
    );
    return letters
      .filter(
        ([letter]) =>
          isTwin ||
          isUnusualLatin(letter) ||
          LATIN_LIKE_ALPHABET.test(letter) ||
          (isMixed && !LATIN.test(letter) && !DISTINCT_ALPHABET.test(letter)),
      )
      .map(({ 0: character, index }) => ({ index: start + index, character }));
  });
}

function isAsciiTwin(text: string, index: number, character: string): boolean {
  if (WIDE_PUNCTUATION.test(character)) {
    return (
      PRINTABLE_ASCII.test(text.charAt(index - 1)) && PRINTABLE_ASCII.test(text.charAt(index + 1))
    );
  }
  return (
    PUNCTUATION_TWIN.test(character) ||
    (!USUAL_FORM.test(character) && PRINTABLE_ASCII.test(character.normalize("NFKC")))
  );
}

/** Security: nobody reads a URL or the name of a field closely, so nothing passes there. */
function findInAddresses(text: string): FoundCharacter[] {
  return [...text.matchAll(AFTER_SCHEME), ...text.matchAll(JSON_KEY)].flatMap(
    ({ 0: part, index: start }) =>
      [...part.matchAll(NON_ASCII)].map(({ 0: character, index }) => ({
        index: start + index,
        character,
      })),
  );
}

/** Security: characters that a person would take for others, as in the name of a fake host. */
export function findLookAlikes(text: string): FoundCharacter[] {
  const found = new Map<number, string>();
  for (const { 0: character, index } of text.matchAll(NON_ASCII)) {
    if (isAsciiTwin(text, index, character)) {
      found.set(index, character);
    }
  }
  for (const { index, character } of [...findInWords(text), ...findInAddresses(text)]) {
    found.set(index, character);
  }
  return [...found].map(([index, character]) => ({ index, character }));
}

export function toAsciiTwins(text: string): string {
  return text.replace(NON_ASCII, (character) => ASCII_TWINS.get(character) ?? character);
}
