// Ready-made avatars, drawn here as small SVGs (original artwork, no network, work offline).
// A person or profile stores one as photo_path "avatar:NN"; nothing is uploaded.
type Hair = "short" | "side" | "long" | "hijab" | "cap" | "none";
type Look = { bg: string; skin: string; hair: Hair; hairColor: string; shirt: string; beard?: boolean; glasses?: boolean };

const skin = ["#f2d3b5", "#e3b893", "#c98f63", "#8f5b3c"] as const;
const hair = { black: "#211a15", brown: "#4a2f1d", grey: "#8a8a8a", dark: "#2e2a27" } as const;
const bg = ["#dcefe6", "#e4e7f4", "#f4e7da", "#eee2ec", "#e1edf4", "#f1efdb"] as const;
const shirt = ["#1d6b4e", "#3d5a80", "#8a5a44", "#5b5f97", "#5f6f37", "#94504f"] as const;

const looks: Look[] = [
  { bg: bg[0], skin: skin[1], hair: "short", hairColor: hair.black, shirt: shirt[0] },
  { bg: bg[1], skin: skin[2], hair: "side", hairColor: hair.black, shirt: shirt[1], beard: true },
  { bg: bg[2], skin: skin[0], hair: "long", hairColor: hair.brown, shirt: shirt[5] },
  { bg: bg[3], skin: skin[1], hair: "hijab", hairColor: "#3d5a80", shirt: "#3d5a80" },
  { bg: bg[4], skin: skin[3], hair: "short", hairColor: hair.dark, shirt: shirt[4], beard: true },
  { bg: bg[5], skin: skin[2], hair: "cap", hairColor: hair.black, shirt: shirt[2], beard: true },
  { bg: bg[0], skin: skin[0], hair: "side", hairColor: hair.brown, shirt: shirt[3], glasses: true },
  { bg: bg[1], skin: skin[2], hair: "long", hairColor: hair.black, shirt: shirt[0] },
  { bg: bg[2], skin: skin[1], hair: "none", hairColor: hair.grey, shirt: shirt[1], beard: true, glasses: true },
  { bg: bg[3], skin: skin[3], hair: "hijab", hairColor: "#5f6f37", shirt: "#5f6f37" },
  { bg: bg[4], skin: skin[1], hair: "short", hairColor: hair.grey, shirt: shirt[5], glasses: true },
  { bg: bg[5], skin: skin[0], hair: "hijab", hairColor: "#94504f", shirt: "#94504f" },
  { bg: bg[0], skin: skin[2], hair: "side", hairColor: hair.dark, shirt: shirt[2] },
  { bg: bg[1], skin: skin[3], hair: "long", hairColor: hair.dark, shirt: shirt[4], glasses: true },
  { bg: bg[2], skin: skin[2], hair: "cap", hairColor: hair.grey, shirt: shirt[3], beard: true },
  { bg: bg[3], skin: skin[1], hair: "short", hairColor: hair.brown, shirt: shirt[1] },
];

export const PRESET_COUNT = looks.length;
export const presetPath = (n: number) => `avatar:${String(n).padStart(2, "0")}`;
export const PRESETS = looks.map((_, i) => presetPath(i + 1));
export function isPresetPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  const m = /^avatar:(\d{2})$/.exec(path);
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= looks.length;
}
/** A random avatar, never the one already chosen. */
export function randomPreset(current?: string | null, random = Math.random): string {
  const options = PRESETS.filter(p => p !== current);
  return options[Math.floor(random() * options.length)] ?? PRESETS[0]!;
}

function svg(l: Look): string {
  const face = l.hair === "hijab" ? { rx: 9.5, ry: 11, cy: 29 } : { rx: 11, ry: 12.5, cy: 28 };
  const parts: string[] = [`<rect width="64" height="64" fill="${l.bg}"/>`];
  if (l.hair === "long") parts.push(`<path d="M18 31C17 16 25 12.5 32 12.5S47 16 46 31L47 45C43 47 40.5 45 40.5 45V31C38 22 26 22 23.5 31V45S21 47 17 45Z" fill="${l.hairColor}"/>`);
  if (l.hair === "hijab") parts.push(`<path d="M15.5 35C14.5 18 23 11.5 32 11.5S49.5 18 48.5 35C48.5 43 44 48 32 49 20 48 15.5 43 15.5 35Z" fill="${l.hairColor}"/>`);
  parts.push(`<path d="M7 64C9 51 19 45.5 32 45.5S55 51 57 64Z" fill="${l.shirt}"/>`);
  if (l.hair !== "hijab") parts.push(`<rect x="27" y="35" width="10" height="11" rx="3" fill="${l.skin}"/><rect x="27" y="35" width="10" height="4" fill="#000" opacity=".08"/>`);
  if (l.hair !== "hijab") parts.push(`<circle cx="21" cy="29" r="2.6" fill="${l.skin}"/><circle cx="43" cy="29" r="2.6" fill="${l.skin}"/>`);
  parts.push(`<ellipse cx="32" cy="${face.cy}" rx="${face.rx}" ry="${face.ry}" fill="${l.skin}"/>`);
  if (l.hair === "short") parts.push(`<path d="M20.5 27C20 16 26 13.5 32 13.5S44.5 16.5 43.5 27C42 21 38 19 32 19.5S22 21.5 20.5 27Z" fill="${l.hairColor}"/>`);
  if (l.hair === "side") parts.push(`<path d="M20.5 28C19 15 30 11 36 13S45 19 43.5 28C42 22 39 20 34 20.5S25 20 22 24Z" fill="${l.hairColor}"/>`);
  if (l.hair === "long") parts.push(`<path d="M21 26C22 18 28 15.5 33 16S42 19 43 26C38 21 28 20.5 21 26Z" fill="${l.hairColor}"/>`);
  if (l.hair === "hijab") parts.push(`<path d="M22 25.5C23.5 19 28 17 32 17S40.5 19 42 25.5C38 22 26 22 22 25.5Z" fill="${l.hairColor}"/><path d="M22 25.5C26 22.5 38 22.5 42 25.5" stroke="#000" stroke-opacity=".12" fill="none"/>`);
  if (l.hair === "cap") parts.push(`<path d="M21 23.5C21 16 26 13.5 32 13.5S43 16 43 23.5Z" fill="#f4f4f0"/><path d="M21 23.5H43" stroke="#000" stroke-opacity=".15"/><path d="M20.8 24C20.6 27 21 29 21.4 30M43.2 24C43.4 27 43 29 42.6 30" stroke="${l.hairColor}" stroke-width="1.6" stroke-linecap="round"/>`);
  if (l.beard) parts.push(`<path d="M21.5 30C22 40 26 44 32 44S42 40 42.5 30C40.5 36 37 37.6 32 37.6S23.5 36 21.5 30Z" fill="${l.hairColor}"/><path d="M28 33.4Q32 31.6 36 33.4Q32 34.9 28 33.4Z" fill="${l.hairColor}"/>`);
  parts.push(`<circle cx="27.5" cy="${face.cy + 1}" r="1.35" fill="#262626"/><circle cx="36.5" cy="${face.cy + 1}" r="1.35" fill="#262626"/>`);
  parts.push(`<path d="M28.6 ${face.cy + 6}Q32 ${face.cy + 8.4} 35.4 ${face.cy + 6}" stroke="${l.beard ? "#f3e9e0" : "#7a4330"}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`);
  if (l.glasses) parts.push(`<g fill="none" stroke="#2b2b2b" stroke-width="1.1"><rect x="23.6" y="${face.cy - 1.8}" width="7.6" height="5.6" rx="2.2"/><rect x="32.8" y="${face.cy - 1.8}" width="7.6" height="5.6" rx="2.2"/><path d="M31.2 ${face.cy + 0.6}H32.8"/></g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${parts.join("")}</svg>`;
}
const cache = new Map<string, string>();
/** The avatar as a data URL (allowed by the CSP's img-src data:). */
export function presetSrc(path: string): string | undefined {
  if (!isPresetPath(path)) return undefined;
  let url = cache.get(path);
  if (!url) { url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(looks[Number(path.slice(7)) - 1]!))}`; cache.set(path, url); }
  return url;
}
