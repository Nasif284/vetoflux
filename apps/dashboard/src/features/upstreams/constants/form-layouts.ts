export const FormLayouts = {
  /** Numbered cards, on the page of its own. */
  CARDS: "cards",
  /** Plain sections, inside a card of another page. */
  FLAT: "flat",
} as const;

export type FormLayout = (typeof FormLayouts)[keyof typeof FormLayouts];
