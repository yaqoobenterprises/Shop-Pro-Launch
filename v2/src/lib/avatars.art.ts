// Ready-made avatars, drawn here as SVG from parts (original artwork: no network, work offline).
// A person or profile stores one as photo_path "avatar:NNN"; nothing is uploaded.
// Flat, friendly portraits: head and shoulders on a soft tinted circle, with a face, hair,
// facial hair, glasses and clothes. 150 men and 10 women, in calm tones that sit beside the app.

type Gender = "man" | "woman";
type HairStyle =
  | "short"
  | "side"
  | "quiff"
  | "buzz"
  | "curly"
  | "receding"
  | "bald"
  | "slick"
  | "spiky"
  | "medium"
  | "bun"
  | "topi"
  | "long"
  | "bob"
  | "ponytail"
  | "updo"
  | "waves"
  | "hijab"
  | "dupatta";
type Beard = "none" | "stubble" | "short" | "full" | "goatee" | "mustache" | "chevron";
type Glasses = "none" | "round" | "square" | "sun";
type Top =
  "tee" | "collar" | "blazer" | "suit" | "sweater" | "hoodie" | "kurta" | "turtleneck" | "waistcoat" | "polo";
type Mouth = "smile" | "grin" | "soft";
export type Look = {
  gender: Gender;
  bg: string;
  skin: string;
  hair: HairStyle;
  hairColor: string;
  beard: Beard;
  glasses: Glasses;
  top: Top;
  topColor: string;
  mouth: Mouth;
  wrap?: string;
};

const BG = [
  "#dfe7f5",
  "#e2ecdf",
  "#f3e6d8",
  "#efe1e6",
  "#e1e9ec",
  "#e9e5f3",
  "#f3ecd7",
  "#dcebe5",
  "#e8e4dc",
  "#f1e2dc",
  "#e5eef4",
  "#eae7df",
] as const;
const SKIN = ["#f6dac5", "#efc6a5", "#dcaa83", "#c48c63", "#9a6644", "#6f4630"] as const;
const HAIR = {
  black: "#1f1a17",
  dark: "#33241c",
  brown: "#5a3a28",
  auburn: "#7b4027",
  grey: "#8f8c88",
  white: "#dad7d1",
} as const;
const TOPS = [
  "#1d6b4e",
  "#34495e",
  "#5b4636",
  "#2f3e46",
  "#5f6650",
  "#3c4f76",
  "#7a5a46",
  "#8a3f3a",
  "#4c5a7a",
  "#6d6a5f",
  "#2c5d63",
  "#a2763a",
  "#556b8d",
  "#7d8b6a",
] as const;
const LIGHT_TOPS = ["#f3efe6", "#e6ecf2", "#efe7d9", "#dfe8e1", "#f2e4dc"] as const;

/** Small, seeded random so the list is the same on every device and every build. */
function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, list: readonly T[]) => list[Math.floor(r() * list.length)]!;
const weighted = <T>(r: () => number, list: readonly (readonly [T, number])[]) => {
  let n = r() * list.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of list) {
    n -= w;
    if (n < 0) return v;
  }
  return list[0]![0];
};

const MEN = 150;
function men(): Look[] {
  const r = mulberry(2026),
    out: Look[] = [],
    seen = new Set<string>();
  while (out.length < MEN) {
    const older = r() < 0.22;
    const hair = older
      ? weighted(r, [
          ["receding", 4],
          ["bald", 2],
          ["short", 3],
          ["side", 2],
          ["topi", 2],
          ["slick", 1],
        ] as const)
      : weighted(r, [
          ["short", 5],
          ["side", 5],
          ["quiff", 4],
          ["buzz", 3],
          ["curly", 3],
          ["slick", 3],
          ["spiky", 2],
          ["medium", 2],
          ["bun", 1],
          ["topi", 2],
          ["receding", 1],
        ] as const);
    const hairColor = older
      ? weighted(r, [
          [HAIR.grey, 3],
          [HAIR.white, 2],
          [HAIR.dark, 1],
        ] as const)
      : weighted(r, [
          [HAIR.black, 6],
          [HAIR.dark, 4],
          [HAIR.brown, 2],
          [HAIR.auburn, 1],
        ] as const);
    const beard =
      hair === "topi"
        ? weighted(r, [
            ["full", 4],
            ["short", 2],
            ["chevron", 1],
          ] as const)
        : weighted(r, [
            ["none", 7],
            ["stubble", 3],
            ["short", 3],
            ["full", 2],
            ["goatee", 1],
            ["mustache", 2],
            ["chevron", 1],
          ] as const);
    const glasses = weighted(r, [
      ["none", 7],
      ["round", 1.5],
      ["square", 2],
      ["sun", 0.4],
    ] as const);
    const top =
      hair === "topi"
        ? weighted(r, [
            ["kurta", 4],
            ["waistcoat", 2],
          ] as const)
        : weighted(r, [
            ["tee", 3],
            ["collar", 4],
            ["blazer", 2],
            ["suit", 1.5],
            ["sweater", 2],
            ["hoodie", 1.5],
            ["kurta", 1.5],
            ["turtleneck", 1],
            ["waistcoat", 1],
            ["polo", 2],
          ] as const);
    const look: Look = {
      gender: "man",
      bg: pick(r, BG),
      skin: weighted(r, [
        [SKIN[0], 1],
        [SKIN[1], 3],
        [SKIN[2], 4],
        [SKIN[3], 3],
        [SKIN[4], 2],
        [SKIN[5], 1],
      ] as const),
      hair,
      hairColor,
      beard,
      glasses,
      top,
      topColor: top === "kurta" ? pick(r, LIGHT_TOPS) : pick(r, TOPS),
      mouth: weighted(r, [
        ["smile", 5],
        ["grin", 3],
        ["soft", 2],
      ] as const),
    };
    const key = [look.skin, hair, hairColor, beard, glasses, top].join("|");
    if (!seen.has(key)) {
      seen.add(key);
      out.push(look);
    }
  }
  return out;
}
// Ten women, chosen by hand so each one is clearly different.
const WOMEN: Look[] = [
  {
    gender: "woman",
    bg: BG[3],
    skin: SKIN[1],
    hair: "long",
    hairColor: HAIR.dark,
    beard: "none",
    glasses: "none",
    top: "blazer",
    topColor: TOPS[1],
    mouth: "grin",
  },
  {
    gender: "woman",
    bg: BG[0],
    skin: SKIN[2],
    hair: "hijab",
    hairColor: HAIR.black,
    beard: "none",
    glasses: "none",
    top: "tee",
    topColor: TOPS[5],
    mouth: "smile",
    wrap: "#3c4f76",
  },
  {
    gender: "woman",
    bg: BG[6],
    skin: SKIN[0],
    hair: "bob",
    hairColor: HAIR.auburn,
    beard: "none",
    glasses: "round",
    top: "sweater",
    topColor: TOPS[7],
    mouth: "smile",
  },
  {
    gender: "woman",
    bg: BG[7],
    skin: SKIN[3],
    hair: "bun",
    hairColor: HAIR.black,
    beard: "none",
    glasses: "none",
    top: "collar",
    topColor: TOPS[0],
    mouth: "grin",
  },
  {
    gender: "woman",
    bg: BG[5],
    skin: SKIN[2],
    hair: "dupatta",
    hairColor: HAIR.dark,
    beard: "none",
    glasses: "none",
    top: "kurta",
    topColor: "#e9d9e3",
    mouth: "smile",
    wrap: "#b0688a",
  },
  {
    gender: "woman",
    bg: BG[2],
    skin: SKIN[4],
    hair: "waves",
    hairColor: HAIR.black,
    beard: "none",
    glasses: "none",
    top: "tee",
    topColor: TOPS[11],
    mouth: "grin",
  },
  {
    gender: "woman",
    bg: BG[4],
    skin: SKIN[1],
    hair: "ponytail",
    hairColor: HAIR.brown,
    beard: "none",
    glasses: "square",
    top: "polo",
    topColor: TOPS[10],
    mouth: "smile",
  },
  {
    gender: "woman",
    bg: BG[9],
    skin: SKIN[2],
    hair: "hijab",
    hairColor: HAIR.black,
    beard: "none",
    glasses: "none",
    top: "blazer",
    topColor: TOPS[3],
    mouth: "grin",
    wrap: "#a2763a",
  },
  {
    gender: "woman",
    bg: BG[1],
    skin: SKIN[0],
    hair: "updo",
    hairColor: HAIR.grey,
    beard: "none",
    glasses: "round",
    top: "sweater",
    topColor: TOPS[8],
    mouth: "smile",
  },
  {
    gender: "woman",
    bg: BG[10],
    skin: SKIN[3],
    hair: "long",
    hairColor: HAIR.brown,
    beard: "none",
    glasses: "none",
    top: "turtleneck",
    topColor: TOPS[6],
    mouth: "smile",
  },
];
// Men first (001–150), then women (151–160): ids never move once published.
const looks: Look[] = [...men(), ...WOMEN];

export const PRESET_COUNT = looks.length;
export const presetPath = (n: number) => `avatar:${String(n).padStart(3, "0")}`;
export const PRESETS = looks.map((_, i) => presetPath(i + 1));
export const MEN_PRESETS = PRESETS.slice(0, MEN),
  WOMEN_PRESETS = PRESETS.slice(MEN);
/** The first 16 avatars (avatar:01–16) map to a new one of the same kind, so nobody changes from man to woman. */
const LEGACY: Record<string, string> = Object.fromEntries(
  Array.from({ length: 16 }, (_, i) => {
    const old = `avatar:${String(i + 1).padStart(2, "0")}`,
      women = { 6: 0, 11: 1, 15: 2 } as Record<number, number>;
    return [old, i + 1 in women ? WOMEN_PRESETS[women[i + 1]!]! : MEN_PRESETS[i]!];
  }),
);
/** "avatar:007" stays "avatar:007"; an old "avatar:07" becomes its new match. */
export function canonicalPreset(path: unknown): string | undefined {
  if (typeof path !== "string") return undefined;
  if (LEGACY[path]) return LEGACY[path];
  const m = /^avatar:(\d{3})$/.exec(path);
  return m && Number(m[1]) >= 1 && Number(m[1]) <= looks.length ? path : undefined;
}
export function isPresetPath(path: unknown): path is string {
  return canonicalPreset(path) !== undefined;
}
export const presetLook = (path: string): Look | undefined => {
  const p = canonicalPreset(path);
  return p ? looks[Number(p.slice(7)) - 1] : undefined;
};
/** A random avatar of the same kind as the current one (men for none), never the current one or one in use. */
export function randomPreset(
  current?: string | null,
  random = Math.random,
  used: ReadonlySet<string> = new Set(),
): string {
  const now = canonicalPreset(current),
    pool = now && WOMEN_PRESETS.includes(now) ? WOMEN_PRESETS : MEN_PRESETS;
  const free = pool.filter(p => p !== now && !used.has(p)),
    any = PRESETS.filter(p => p !== now && !used.has(p));
  const options = free.length ? free : any.length ? any : PRESETS.filter(p => p !== now);
  return options[Math.floor(random() * options.length)] ?? PRESETS[0]!;
}

// ---------- Drawing (100 × 100) ----------
function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16),
    f = (c: number) =>
      Math.max(0, Math.min(255, Math.round(c + (amount < 0 ? c * amount : (255 - c) * amount))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map(c => f(c).toString(16).padStart(2, "0")).join("")}`;
}
const FACE =
  "M34.5 42C34.5 30.5 41.5 25 50 25S65.5 30.5 65.5 42C65.5 54.5 59 62.5 50 62.5S34.5 54.5 34.5 42Z";
function hairBack(l: Look) {
  const c = l.hairColor;
  switch (l.hair) {
    case "long":
      return `<path d="M31 46C29 28 38 19 50 19S71 28 69 46L71.5 76C65 79.5 58 79 55.5 74L56.5 54H43.5L44.5 74C42 79 35 79.5 28.5 76Z" fill="${c}"/>`;
    case "waves":
      return `<path d="M30 47C27 28 37 18.5 50 18.5S73 28 70 47C73 56 71 66 74 74C66 80 58 78 56 72L57 54H43L44 72C42 78 34 80 26 74C29 66 27 56 30 47Z" fill="${c}"/>`;
    case "bob":
      return `<path d="M31 50C28 28 38 20 50 20S72 28 69 50C69 56.5 66 60 61.5 60V46H38.5V60C34 60 31 56.5 31 50Z" fill="${c}"/>`;
    case "ponytail":
      return `<path d="M63 33C73 36 76 50 72 64C69 58 68 47 64 41Z" fill="${c}"/>`;
    case "updo":
    case "bun":
      return `<circle cx="50" cy="18.5" r="${l.hair === "updo" ? 7.5 : 6}" fill="${c}"/>`;
    case "curly":
      return `<path d="M33 40C31 30 37 21 46 20C54 17 64 22 66 30C68 35 67 39 66.5 41Z" fill="${c}"/>`;
    case "hijab":
      return `<path d="M29.5 47C28.5 28 38 17.5 50 17.5S71.5 28 70.5 47C70.5 59 64.5 68 57 72H43C35.5 68 29.5 59 29.5 47Z" fill="${l.wrap}"/>`;
    case "dupatta":
      return `<path d="M30 48C29 29 38 18.5 50 18.5S71 29 70 48L74 84H26Z" fill="${l.wrap}"/>`;
    default:
      return "";
  }
}
function hairFront(l: Look) {
  const c = l.hairColor,
    hi = shade(c, 0.18);
  switch (l.hair) {
    case "short":
      return `<path d="M34 41C33 28 40 22 50 22S67 28 66 41C64.2 34.5 61 31.6 56 31.1 52 30.7 46 30.2 42 31.6 38.2 33 35.6 36 34 41Z" fill="${c}"/>`;
    case "side":
      return `<path d="M34 42C32 27 40 21 51 21.5S67.5 28.5 66 42C65 35 63 32 59 30.5 53 33 44 33.5 38.5 31.6 36.4 34.5 34.8 38 34 42Z" fill="${c}"/><path d="M45 23.5C50 23 57 24.5 60.5 28" stroke="${hi}" stroke-width="1.2" fill="none" stroke-linecap="round"/>`;
    case "quiff":
      return `<path d="M34.5 40C33 28 38 21 47 19 52 16.5 60 17.5 63.5 22 67 26.5 67 33 65.8 40 64 33.5 60 30 54 29.5 48 29 40 30.5 34.5 40Z" fill="${c}"/><path d="M47 21C52 19.5 58 20.5 61 24" stroke="${hi}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
    case "buzz":
      return `<path d="M34.6 40C34.6 29 41 24 50 24S65.4 29 65.4 40C62 32 57 29.5 50 29.5S38 32 34.6 40Z" fill="${c}" opacity=".88"/>`;
    case "curly":
      return `<g fill="${c}">${[
        [36, 37, 4.6],
        [38.5, 31, 5],
        [43.5, 26.5, 5.2],
        [50, 24.5, 5.4],
        [56.5, 26.5, 5.2],
        [61.5, 31, 5],
        [64, 37, 4.6],
        [47, 30, 4],
        [54, 30, 4],
      ]
        .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`)
        .join("")}</g>`;
    case "receding":
      return `<path d="M34.5 45C34 37 35.5 31.5 39 29.5 38.2 34.5 38 39.5 38.4 45Z" fill="${c}"/><path d="M65.5 45C66 37 64.5 31.5 61 29.5 61.8 34.5 62 39.5 61.6 45Z" fill="${c}"/><path d="M44 27.5C47 26.2 53 26.2 56 27.5" stroke="${c}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".7"/>`;
    case "bald":
      return `<path d="M34.6 46C34.2 40 35 36 37 34 36.7 38 36.8 42 37.2 46Z" fill="${c}"/><path d="M65.4 46C65.8 40 65 36 63 34 63.3 38 63.2 42 62.8 46Z" fill="${c}"/><ellipse cx="44" cy="30.5" rx="4" ry="2" fill="#fff" opacity=".18"/>`;
    case "slick":
      return `<path d="M34.5 41C33.5 27.5 41 22 50.5 22S66.5 27.5 65.5 41C64.5 34 62 30 57 28.5 52 27.2 44 27.6 39.5 30 36.8 32 35.2 36 34.5 41Z" fill="${c}"/><path d="M41 27C46 25 54 25 59 27.5M43 29.5C47 28 53 28 57 29.8" stroke="${hi}" stroke-width="1" fill="none" stroke-linecap="round"/>`;
    case "spiky":
      return `<path d="M34.5 41C33.5 31 36 26 39 24L40 19.5 44 23 46.5 17.5 50 22 54 17 56.5 22.5 60.5 19 61 24C64.5 26.5 66.5 31 65.5 41 63.5 34.5 60 31.5 50 31.5S36.5 34.5 34.5 41Z" fill="${c}"/>`;
    case "medium":
      return `<path d="M34 44C32 29 40 21 50.5 21S68 29 66 44C65 38 63 34.5 60 33 56 34.6 50 34 44 32.6 39.5 34.6 36 38.6 34 44Z" fill="${c}"/><path d="M40 25.5C44 22.5 50 22 53 23M47 23.5C52 22 58 23.5 61 27" stroke="${hi}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
    case "bun":
    case "updo":
      return `<path d="M34.5 41C34 28 41 22.5 50 22.5S66 28 65.5 41C63 33 57 30 50 30S37 33 34.5 41Z" fill="${c}"/>`;
    case "topi":
      return `<path d="M35.3 34C35.3 25.5 42 21.6 50 21.6S64.7 25.5 64.7 34Z" fill="#f5f3ee"/><path d="M35.3 34H64.7" stroke="#000" stroke-opacity=".12" stroke-width="1.2"/><g fill="#000" opacity=".08">${[40, 45, 50, 55, 60].map(x => `<circle cx="${x}" cy="29" r="1.2"/>`).join("")}</g><path d="M35 35.5C34.6 38.5 34.8 41.5 35.3 44M65 35.5C65.4 38.5 65.2 41.5 64.7 44" stroke="${c}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    case "long":
    case "waves":
      return `<path d="M34 42C33 27 41 21.5 50.5 21.5S67 27.5 66 42C63 33 57 29.5 49 29 42 31 37 35 34 42Z" fill="${c}"/><path d="M47 24C53 23.5 59 25.5 62 29" stroke="${hi}" stroke-width="1.2" fill="none" stroke-linecap="round"/>`;
    case "bob":
      return `<path d="M34.5 38C35 26 42 22 50 22S65 26 65.5 38C61 33 56 31.5 50 31.5S39 33 34.5 38Z" fill="${c}"/>`;
    case "ponytail":
      return `<path d="M34.5 41C34 28 41 22.5 50 22.5S66 28 65.5 41C63 33 57 30 50 30S37 33 34.5 41Z" fill="${c}"/><circle cx="64" cy="35" r="2.4" fill="${shade(c, -0.3)}"/>`;
    case "hijab":
      return `<path d="M36 40C37 30 42.5 26 50 26S63 30 64 40C60 34 56 32.5 50 32.5S40 34 36 40Z" fill="${shade(l.wrap!, -0.18)}"/>`;
    case "dupatta":
      return `<path d="M34.5 40C35 28 41.5 24 50 24S65 28 65.5 40C61 34 56 31.5 50 31.5S39 34 34.5 40Z" fill="${c}"/><path d="M33 34C36 24 43 20.5 50 20.5S64 24 67 34" stroke="${shade(l.wrap!, 0.25)}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".6"/>`;
  }
}
function beard(l: Look) {
  const c = l.hairColor;
  const mustache = `<path d="M43.5 52.8C45.8 51 48.5 51 50 52.1 51.5 51 54.2 51 56.5 52.8 55 54.6 52.2 54.4 50 53.7 47.8 54.4 45 54.6 43.5 52.8Z" fill="${c}"/>`;
  switch (l.beard) {
    case "stubble":
      return `<path d="M35 46C35.5 56 41.5 62.5 50 62.5S64.5 56 65 46C63 52 59.5 55.5 50 55.5S37 52 35 46Z" fill="${c}" opacity=".26"/><path d="M44.5 52.8C47 51.8 53 51.8 55.5 52.8" stroke="${c}" stroke-opacity=".3" stroke-width="1.6"/>`;
    case "short":
      return `<path d="M36 47.5C37 58 43 63.5 50 63.5S63 58 64 47.5C61.5 53.5 57 56 50 56S38.5 53.5 36 47.5Z" fill="${c}"/>${mustache}`;
    case "full":
      return `<path d="M34.8 43.5C34.8 59 41 67.5 50 67.5S65.2 59 65.2 43.5C63.5 50 60 53.4 56 53 53 52.6 51.5 52 50 52S47 52.6 44 53C40 53.4 36.5 50 34.8 43.5Z" fill="${c}"/>${mustache}`;
    case "goatee":
      return `<path d="M45.5 56C45.5 61.5 47.8 64.2 50 64.2S54.5 61.5 54.5 56C52.5 57.2 47.5 57.2 45.5 56Z" fill="${c}"/>${mustache}`;
    case "mustache":
      return mustache;
    case "chevron":
      return `<path d="M42.5 53.4C45 50.6 48.6 50.8 50 52 51.4 50.8 55 50.6 57.5 53.4 55.6 55.2 52.4 54.8 50 54 47.6 54.8 44.4 55.2 42.5 53.4Z" fill="${c}"/><path d="M47 57.5C47.5 60.5 48.6 62 50 62S52.5 60.5 53 57.5Z" fill="${c}" opacity=".85"/>`;
    default:
      return "";
  }
}
function mouth(l: Look) {
  if (l.beard === "full" || l.beard === "short" || l.beard === "chevron") l = { ...l, mouth: "grin" };
  const lip = l.gender === "woman" ? "#b4524c" : "#7a3e35";
  if (l.mouth === "grin")
    return `<path d="M44.8 53.4Q50 60.4 55.2 53.4Q50 55.2 44.8 53.4Z" fill="#7a2c28"/><path d="M45.8 53.9Q50 55.4 54.2 53.9L53.8 55Q50 56.4 46.2 55Z" fill="#fff"/>`;
  if (l.mouth === "soft")
    return `<path d="M46.5 55Q50 56.8 53.5 55" stroke="${lip}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  return `<path d="M45.2 54.2Q50 58.6 54.8 54.2" stroke="${lip}" stroke-width="1.7" fill="none" stroke-linecap="round"/>`;
}
function glasses(l: Look) {
  if (l.glasses === "none") return "";
  if (l.glasses === "sun")
    return `<g fill="#23272b"><rect x="38.5" y="41.4" width="10.5" height="7.4" rx="3"/><rect x="51" y="41.4" width="10.5" height="7.4" rx="3"/></g><path d="M49 43.6H51M38.5 43.4 35 42.6M61.5 43.4 65 42.6" stroke="#23272b" stroke-width="1.3"/>`;
  const shape =
    l.glasses === "round"
      ? `<circle cx="44" cy="45" r="4.6"/><circle cx="56" cy="45" r="4.6"/>`
      : `<rect x="38.8" y="41.4" width="10.4" height="7.6" rx="2.2"/><rect x="50.8" y="41.4" width="10.4" height="7.6" rx="2.2"/>`;
  return `<g fill="#fff" fill-opacity=".16" stroke="#2b2b2b" stroke-width="1.35">${shape}</g><path d="M48.6 44.6Q50 43.6 51.4 44.6M39 43.6 35 42.8M61 43.6 65 42.8" stroke="#2b2b2b" stroke-width="1.2" fill="none"/>`;
}
function top(l: Look) {
  const c = l.topColor,
    dark = shade(c, -0.25),
    light = shade(c, 0.35);
  const body = `<path d="M9 104C10 84 26 72.5 50 72.5S90 84 91 104Z" fill="${c}"/>`;
  const shirt = "#f6f4ef";
  switch (l.top) {
    case "tee":
      return `${body}<path d="M42.5 73.4Q50 80.5 57.5 73.4" stroke="${dark}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    case "polo":
      return `${body}<path d="M42 72.6L50 79 44.5 82.5 39 76Z M58 72.6L50 79 55.5 82.5 61 76Z" fill="${light}"/><path d="M50 79V88" stroke="${dark}" stroke-width="1.2"/><circle cx="50" cy="83.5" r=".9" fill="${dark}"/>`;
    case "collar":
      return `${body}<path d="M42 72.6L50 80 44.6 83.6 38.8 76Z M58 72.6L50 80 55.4 83.6 61.2 76Z" fill="${shirt}"/><path d="M50 80V100" stroke="${dark}" stroke-width="1"/>${[85, 91, 97].map(y => `<circle cx="51.6" cy="${y}" r=".9" fill="${dark}"/>`).join("")}`;
    case "blazer":
    case "suit":
      return `${body}<path d="M42 72.6L50 94 58 72.6Z" fill="${l.top === "suit" ? shirt : light}"/>${l.top === "suit" ? `<path d="M48.4 76.5H51.6L52.6 88 50 92 47.4 88Z" fill="${l.gender === "woman" ? light : dark}"/>` : ""}<path d="M42 72.6L46.6 88 43.6 89.6 35.6 78Z M58 72.6L53.4 88 56.4 89.6 64.4 78Z" fill="${dark}"/>`;
    case "sweater":
      return `${body}<path d="M43 73L50 78.5 46 81 41 76.2Z M57 73L50 78.5 54 81 59 76.2Z" fill="${shirt}"/><path d="M41.5 74.6Q50 82 58.5 74.6" stroke="${dark}" stroke-width="2.4" fill="none"/>`;
    case "hoodie":
      return `${body}<path d="M35 77C37 70 63 70 65 77 60 75 40 75 35 77Z" fill="${dark}"/><path d="M46 77V86M54 77V86" stroke="${light}" stroke-width="1.3" stroke-linecap="round"/>`;
    case "kurta":
      return `${body}<path d="M43.6 72.6Q50 75.6 56.4 72.6V74.2Q50 77.2 43.6 74.2Z" fill="${shade(c, -0.12)}"/><path d="M50 77V95" stroke="${shade(c, -0.2)}" stroke-width="1"/>${[81, 86, 91].map(y => `<circle cx="50" cy="${y}" r="1" fill="${shade(c, -0.35)}"/>`).join("")}`;
    case "turtleneck":
      return `${body}<path d="M42.5 65.5H57.5V74C54.5 76.2 45.5 76.2 42.5 74Z" fill="${shade(c, 0.08)}"/><path d="M43 69H57M43 72H57" stroke="${dark}" stroke-width=".8" opacity=".5"/>`;
    case "waistcoat":
      return `<path d="M9 104C10 84 26 72.5 50 72.5S90 84 91 104Z" fill="${shirt}"/><path d="M43.5 72.6L50 80 56.5 72.6" fill="none" stroke="#e1ddd3" stroke-width="1.2"/><path d="M28 104C29 88 35 77 43 73.4L50 92 57 73.4C65 77 71 88 72 104Z" fill="${c}"/>${[85, 91, 97].map(y => `<circle cx="51.8" cy="${y}" r="1" fill="${light}"/>`).join("")}`;
  }
}
export function avatarSvg(l: Look): string {
  const skinShade = shade(l.skin, -0.14),
    ear = (x: number) =>
      `<ellipse cx="${x}" cy="45.5" rx="3.3" ry="4.6" fill="${l.skin}"/><ellipse cx="${x}" cy="45.5" rx="1.5" ry="2.6" fill="${skinShade}" opacity=".55"/>`;
  const brow = l.gender === "woman" ? 1.1 : 1.6,
    browColor =
      l.hair === "bald" || l.hair === "receding" || l.hairColor === HAIR.white
        ? shade(l.hairColor, -0.35)
        : l.hairColor;
  const covered = l.hair === "hijab";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${l.bg}"/><g transform="translate(50 62) scale(1.14) translate(-50 -62)">` +
    hairBack(l) +
    `<path d="M43 57H57V71C57 75 53.5 77 50 77S43 75 43 71Z" fill="${l.skin}"/><path d="M43 59H57V63.5C53 66.5 47 66.5 43 63.5Z" fill="#000" opacity=".1"/>` +
    `<g transform="translate(0 -3)">${top(l)}</g>` +
    (covered ? `<path d="M27 104C27 84 35 69 50 69S73 84 73 104Z" fill="${l.wrap}"/>` : "") +
    (l.hair === "dupatta"
      ? `<path d="M25 84C29 74 37 70 44 69L41 104H22Z M75 84C71 74 63 70 56 69L59 104H78Z" fill="${l.wrap}"/>`
      : "") +
    (covered ? "" : ear(34.8) + ear(65.2)) +
    `<path d="${FACE}" fill="${l.skin}"/>` +
    `<g fill="#e7837a" opacity=".16"><circle cx="40.6" cy="51.4" r="2.9"/><circle cx="59.4" cy="51.4" r="2.9"/></g>` +
    beard(l) +
    `<path d="M50 46.8Q48.4 50.6 50.7 51.2" stroke="${skinShade}" stroke-width="1.3" fill="none" stroke-linecap="round"/>` +
    `<g fill="#2a211d"><ellipse cx="44" cy="45.2" rx="1.75" ry="2.15"/><ellipse cx="56" cy="45.2" rx="1.75" ry="2.15"/></g><g fill="#fff" opacity=".7"><circle cx="44.6" cy="44.4" r=".5"/><circle cx="56.6" cy="44.4" r=".5"/></g>` +
    `<path d="M40.2 40.4Q44 38.4 47.2 39.9M52.8 39.9Q56 38.4 59.8 40.4" stroke="${browColor}" stroke-width="${brow}" fill="none" stroke-linecap="round"/>` +
    mouth(l) +
    hairFront(l) +
    glasses(l) +
    `</g></svg>`
  );
}
const cache = new Map<string, string>();
/** The avatar as a data URL (allowed by the CSP's img-src data:). */
export function presetSrc(path: string): string | undefined {
  const p = canonicalPreset(path),
    l = p ? looks[Number(p.slice(7)) - 1] : undefined;
  if (!p || !l) return undefined;
  let url = cache.get(p);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(avatarSvg(l))}`;
    cache.set(p, url);
  }
  return url;
}
