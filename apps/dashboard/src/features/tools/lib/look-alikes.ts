// Each pair is a Cyrillic or Greek letter and the Latin letter it looks like.
const LATIN_TWINS: ReadonlyMap<string, string> = new Map(
  [
    "аa еe оo рp сc хx уy іi јj ѕs ԁd һh ԛq ԝw",
    "АA ВB ЕE КK МM НH ОO РP СC ТT ХX УY ІI ЈJ ЅS",
    "αa οo νv ρp ιi κk υu ΑA ΒB ΕE ΖZ ΗH ΙI ΚK ΜM ΝN ΟO ΡP ΤT ΥY ΧX",
  ]
    .join(" ")
    .split(" ")
    .map((pair) => [pair.charAt(0), pair.charAt(1)]),
);
const OTHER_ALPHABET =
  /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Coptic}]/gu;
const LATIN = /\p{Script=Latin}/u;
// A JSON escape such as \n is matched first, so its letter does not count as a Latin one.
const ESCAPE_OR_WORD = /\\[nrtbf]|[\p{L}\p{M}\p{N}\p{Cf}\p{Default_Ignorable_Code_Point}._@-]+/gu;

export interface FoundCharacter {
  readonly index: number;
  readonly character: string;
}

/** Security: letters of another alphabet in a word that also has Latin ones, as in a fake host. */
export function findLookAlikes(text: string): FoundCharacter[] {
  return [...text.matchAll(ESCAPE_OR_WORD)]
    .filter(([word]) => !word.startsWith("\\") && LATIN.test(word))
    .flatMap(({ 0: word, index: start }) =>
      [...word.matchAll(OTHER_ALPHABET)].map(({ 0: character, index }) => ({
        index: start + index,
        character,
      })),
    );
}

export function toLatinTwins(text: string): string {
  return text.replace(/\P{ASCII}/gu, (character) => LATIN_TWINS.get(character) ?? character);
}
