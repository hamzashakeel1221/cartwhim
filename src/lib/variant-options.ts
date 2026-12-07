// Product options (size, colour...) shared by the server and the browser. No database code here.

/** One option of a product, as the shopper sees it. Cost and supplier code stay on the server (see lib/variants.ts). */
export type Variant = {
  id: string;
  name: string; // the supplier's name for the option, e.g. "Black / XL"
  size?: string;
  color?: string;
  price: number;
  compareAt?: number;
  stock: number;
  image?: string;
};

const COLOURS = [
  "black",
  "white",
  "red",
  "blue",
  "navy",
  "green",
  "olive",
  "yellow",
  "orange",
  "pink",
  "purple",
  "violet",
  "maroon",
  "brown",
  "grey",
  "gray",
  "silver",
  "gold",
  "golden",
  "beige",
  "cream",
  "skin",
  "nude",
  "peach",
  "mustard",
  "teal",
  "turquoise",
  "cyan",
  "sky",
  "magenta",
  "rose",
  "lavender",
  "lilac",
  "mint",
  "khaki",
  "camel",
  "coffee",
  "chocolate",
  "tan",
  "copper",
  "bronze",
  "rainbow",
  "multi",
  "multicolor",
  "multicolour",
  "transparent",
  "clear",
  "mehroon",
  "mahroon",
  "ferozi",
  "mehndi",
  "plum",
  "skin",
  "fair",
  "ivory",
  "dark",
  "light",
  "charcoal",
  "wine",
  "burgundy",
  "aqua",
  "coral",
  "ivory",
  "off-white",
  "offwhite",
  "fawn",
  "zinc",
  "pearl",
  "random",
];
const COLOUR_RE = new RegExp(String.raw`\b(${COLOURS.join("|")})\b`, "i");

const SIZE_RE = new RegExp(
  "^(" +
    [
      String.raw`xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]\s?xl|s\s?/\s?m|m\s?/\s?l|l\s?/\s?xl`,
      String.raw`free\s?size|one\s?size|standard|small|medium|large|extra\s?large|x-?large|mini|big|jumbo|king|queen|single|double`,
      String.raw`(eu|uk|us)?\s?\d{1,3}(\.\d+)?\s?(cm|mm|inch|inches|in|"|ft|feet|ml|ltr|litre|liter|l|kg|g|gm|gb|tb|mah|w|pcs|pieces|pc)?`,
      String.raw`\d{1,3}\s?(x|\*)\s?\d{1,3}\s?(cm|mm|inch|in|ft)?`,
      String.raw`\d{1,2}\s?-\s?\d{1,2}\s?(y|yr|yrs|years?|m|months?)`,
      String.raw`(size|waist|chest|shoe)\s?\d{1,3}`,
      String.raw`pack\s?of\s?\d+|\d+\s?pack|set\s?of\s?\d+`,
    ].join("|") +
    ")$",
  "i",
);

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const tidy = (s: string) => clean(s).replace(/^./, (c) => c.toUpperCase());

/**
 * HHC names each option "<full product title> - <option>", e.g. "Abaya With Adjustable Belt - Black". The title
 * itself can hold "/", "|" or "(...)", which would be mistaken for options. This drops the part all options share
 * (cut back to a separator, so "34" and "36" keep their "3"), leaving just "Black", "Blue"...
 * A product with one option keeps what follows its last " - ".
 */
export function shortOptionNames(names: string[]): string[] {
  const clean1 = names.map(clean);
  if (!clean1.length) return clean1;
  if (clean1.length === 1) {
    const at = clean1[0].lastIndexOf(" - ");
    return [at > 0 ? clean1[0].slice(at + 3).trim() || clean1[0] : clean1[0]];
  }
  let n = 0;
  const first = clean1[0];
  while (n < first.length && clean1.every((x) => x[n] === first[n])) n++;
  // Cut back to just after the last separator inside the shared part.
  const shared = first.slice(0, n);
  const seps = [" - ", " – ", " / ", " | ", ", ", ": "];
  let cut = 0;
  for (const sep of seps) {
    const at = shared.lastIndexOf(sep);
    if (at >= 0) cut = Math.max(cut, at + sep.length);
  }
  const out = clean1.map((x) => clean(x.slice(cut)) || x);
  return new Set(out.map((x) => x.toLowerCase())).size === out.length ? out : clean1;
}

/** Short sizes in capitals ("XL", "36"), longer ones tidied ("Free size"). */
const sizeText = (s: string) => (s.length <= 4 ? s.toUpperCase() : tidy(s));

// "Black-XL": split on a bare hyphen only when one side is a size (so "7-8Y" and "Off-White" stay whole).
function splitSizeHyphen(x: string): string[] {
  if (SIZE_RE.test(x)) return [x];
  const bits = x.split("-").map(clean);
  const sizeAndOther =
    bits.length === 2 && bits.every(Boolean) && bits.some((b) => SIZE_RE.test(b));
  return sizeAndOther ? bits : [x];
}

/** "Size: M" → ["size", "M"], "Colour = Red" → ["color", "Red"]; null when the part has no label. */
function labelledPart(raw: string): ["size" | "color", string] | null {
  const labelled = /^(colou?rs?|shade|size|sizes)\s*[:=-](.+)$/i.exec(raw);
  if (!labelled) return null;
  const isSize = /^sizes?$/i.test(labelled[1]);
  return [isSize ? "size" : "color", tidy(labelled[2].trim())];
}

/** Reads the size and colour out of an option name like "Black / XL", "Color: Red, Size: M" or "Large". */
export function parseOptionName(name: string): { size?: string; color?: string } {
  const out: { size?: string; color?: string } = {};
  const whole = clean(name);
  if (!whole) return out;
  if (SIZE_RE.test(whole)) return { size: sizeText(whole) };
  const parts = whole
    .split(/[/,|;+]|\s-\s/)
    .map(clean)
    .filter(Boolean)
    .flatMap(splitSizeHyphen);
  const leftovers: string[] = [];
  for (const raw of parts) {
    const labelled = labelledPart(raw);
    if (labelled) out[labelled[0]] ??= labelled[1];
    else if (!out.size && SIZE_RE.test(raw)) out.size = sizeText(raw);
    else if (!out.color && COLOUR_RE.test(raw)) out.color = tidy(raw);
    else leftovers.push(raw);
  }
  // "Leopard / XL": a size and one word we don't know is a style or pattern, which works like a colour.
  if (out.size && !out.color && leftovers.length === 1) out.color = tidy(leftovers[0]);
  return out;
}

export type OptionAxes = { mode: "axes"; colors: string[]; sizes: string[] } | { mode: "list" };

/**
 * How to show a product's options: as a colour row and/or a size row when every option has them and each
 * colour + size pair is a single option; otherwise as one list of option names.
 */
export function optionAxes(variants: Variant[]): OptionAxes {
  if (variants.length < 2) return { mode: "list" };
  const allColor = variants.every((v) => v.color);
  const allSize = variants.every((v) => v.size);
  if (!allColor && !allSize) return { mode: "list" };
  const key = (v: Variant) =>
    `${allColor ? v.color!.toLowerCase() : ""}|${allSize ? v.size!.toLowerCase() : ""}`;
  if (new Set(variants.map(key)).size !== variants.length) return { mode: "list" };
  const uniq = (xs: string[]) =>
    xs.filter((x, i) => xs.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  return {
    mode: "axes",
    colors: allColor ? uniq(variants.map((v) => v.color!)) : [],
    sizes: allSize ? uniq(variants.map((v) => v.size!)) : [],
  };
}

/** "Black / XL" style label for the cart and the order, from whatever the option has. */
export const variantLabel = (v: Pick<Variant, "name" | "size" | "color">) =>
  v.color && v.size ? `${v.color} / ${v.size}` : v.name;

/** Strips the option name the old import added: "Hoodie (Black / XL)" → "Hoodie". */
export function stripOptionName(name: string, optionName: string | undefined) {
  if (!optionName) return name;
  const suffix = ` (${optionName})`;
  if (name.endsWith(suffix)) return name.slice(0, -suffix.length).trim() || name;
  // The old import cut names at 120 characters, which can cut the option name too.
  const at = name.lastIndexOf(" (");
  if (at > 0 && name.length >= 119 && suffix.startsWith(name.slice(at)))
    return name.slice(0, at).trim();
  return name;
}
