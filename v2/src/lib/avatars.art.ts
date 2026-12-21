// Ready-made avatars, drawn here as small SVGs (original artwork, no network, work offline).
// A person or profile stores one as photo_path "avatar:NN"; nothing is uploaded.
type Hair = "short" | "side" | "crop" | "receding" | "topi" | "hijab" | "long";
type Look = { bg: string; skin: string; hair: Hair; hairColor: string; shirt: string; beard?: "full" | "short" | "stubble"; glasses?: boolean };
// Calm, flat portraits with no facial features: they read as people, never as cartoons.
// 13 men and 3 women, in muted tints that sit well beside the app's neutrals.
const skin = ["#f0d2b6", "#dcb08b", "#c08a62", "#8d5b3e"] as const;
const hair = { black: "#1f1b18", brown: "#3b2a20", grey: "#8f8f8f", silver: "#c4c4c4" } as const;
const bg = ["#dde8e2", "#e1e5ec", "#ebe5dc", "#e5e3df", "#dce6eb"] as const;
const shirt = ["#1d6b4e", "#34495e", "#5b4636", "#2f3e46", "#5f6650", "#3c4f76"] as const;

const looks: Look[] = [
  { bg: bg[0], skin: skin[1], hair: "short", hairColor: hair.black, shirt: shirt[0] },
  { bg: bg[1], skin: skin[2], hair: "side", hairColor: hair.black, shirt: shirt[1], beard: "short" },
  { bg: bg[2], skin: skin[0], hair: "crop", hairColor: hair.brown, shirt: shirt[3], glasses: true },
  { bg: bg[3], skin: skin[2], hair: "topi", hairColor: hair.grey, shirt: shirt[2], beard: "full" },
  { bg: bg[4], skin: skin[1], hair: "short", hairColor: hair.black, shirt: shirt[5], beard: "stubble" },
  { bg: bg[1], skin: skin[1], hair: "hijab", hairColor: "#3c4f76", shirt: "#3c4f76" },
  { bg: bg[0], skin: skin[3], hair: "crop", hairColor: hair.black, shirt: shirt[4], beard: "short" },
  { bg: bg[2], skin: skin[1], hair: "receding", hairColor: hair.silver, shirt: shirt[1], beard: "full", glasses: true },
  { bg: bg[3], skin: skin[0], hair: "side", hairColor: hair.brown, shirt: shirt[0], glasses: true },
  { bg: bg[4], skin: skin[2], hair: "topi", hairColor: hair.black, shirt: shirt[3], beard: "full" },
  { bg: bg[0], skin: skin[0], hair: "long", hairColor: hair.brown, shirt: "#7a5a6b" },
  { bg: bg[1], skin: skin[3], hair: "short", hairColor: hair.black, shirt: shirt[2], beard: "stubble", glasses: true },
  { bg: bg[2], skin: skin[1], hair: "receding", hairColor: hair.grey, shirt: shirt[5] },
  { bg: bg[3], skin: skin[2], hair: "side", hairColor: hair.black, shirt: shirt[4], beard: "full" },
  { bg: bg[4], skin: skin[1], hair: "hijab", hairColor: "#5f6650", shirt: "#5f6650" },
  { bg: bg[0], skin: skin[2], hair: "crop", hairColor: hair.brown, shirt: shirt[1] },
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
  const p: string[] = [];
  if (l.hair === "long") p.push(`<path d="M19 30C18 17.5 24.5 13 32 13S46 17.5 45 30L46.5 48H17.5Z" fill="${l.hairColor}"/>`);
  if (l.hair === "hijab") p.push(`<path d="M16 37C15 19.5 23 12 32 12S49 19.5 48 37C48 45 44 50 32 50 20 50 16 45 16 37Z" fill="${l.hairColor}"/>`);
  // Shoulders, then the neck with a soft shadow under the chin.
  p.push(`<path d="M9 64C10.5 52.5 19.5 46.5 32 46.5S53.5 52.5 55 64Z" fill="${l.shirt}"/>`);
  if (l.hair !== "hijab") p.push(`<path d="M27 36H37V45.5C37 48 34.8 49.5 32 49.5S27 48 27 45.5Z" fill="${l.skin}"/><path d="M27 36H37V40.5C34 42 30 42 27 40.5Z" fill="#000" opacity=".1"/>`);
  if (l.hair === "hijab") p.push(`<path d="M24 46.5C26 50 29 51.5 32 51.5S38 50 40 46.5" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="1.2"/>`);
  if (l.hair !== "hijab") p.push(`<ellipse cx="20.8" cy="29.5" rx="2.2" ry="3" fill="${l.skin}"/><ellipse cx="43.2" cy="29.5" rx="2.2" ry="3" fill="${l.skin}"/>`);
  p.push(l.hair === "hijab" ? `<ellipse cx="32" cy="30" rx="9.6" ry="11.2" fill="${l.skin}"/>` : `<ellipse cx="32" cy="28.5" rx="11" ry="12.6" fill="${l.skin}"/>`);
  if (l.hair === "short") p.push(`<path d="M20.8 27C20.2 17.5 25.8 14.2 32 14.2S43.8 17.5 43.2 27C42.2 22.8 38.6 20.8 32 20.8S21.8 22.8 20.8 27Z" fill="${l.hairColor}"/>`);
  if (l.hair === "side") p.push(`<path d="M20.8 27.5C19.6 16.5 27 13 33.5 13.6S44.6 18.6 43.2 27.5C42.4 23 40 21 35 21.2 30 21.4 25.5 20.6 22.6 23.4Z" fill="${l.hairColor}"/>`);
  if (l.hair === "crop") p.push(`<path d="M21 25C21 17.6 26 15 32 15S43 17.6 43 25C40.5 21.8 36.5 21 32 21S23.5 21.8 21 25Z" fill="${l.hairColor}"/>`);
  if (l.hair === "receding") p.push(`<path d="M20.9 28.5C20.4 23.5 21.2 20.5 23.6 19.2 23 22.4 22.8 25.4 23.2 28.5Z" fill="${l.hairColor}"/><path d="M43.1 28.5C43.6 23.5 42.8 20.5 40.4 19.2 41 22.4 41.2 25.4 40.8 28.5Z" fill="${l.hairColor}"/>`);
  if (l.hair === "topi") p.push(`<path d="M21.2 22.6C21.2 16.4 26 14 32 14S42.8 16.4 42.8 22.6Z" fill="#f4f3ef"/><path d="M21.2 22.6H42.8" stroke="#000" stroke-opacity=".12"/><path d="M21 23.2C20.8 25.5 21 27.5 21.4 29M43 23.2C43.2 25.5 43 27.5 42.6 29" stroke="${l.hairColor}" stroke-width="1.6" fill="none"/>`);
  if (l.hair === "long") p.push(`<path d="M21 26.5C21.5 18.8 27 16 32.5 16.4S42.5 19.5 43 26.5C39 21.6 29 20.6 21 26.5Z" fill="${l.hairColor}"/>`);
  if (l.hair === "hijab") p.push(`<path d="M22.2 27C23.4 20.2 27.6 18.2 32 18.2S40.6 20.2 41.8 27C38 23.2 26 23.2 22.2 27Z" fill="${l.hairColor}"/><path d="M22.2 27C26 23.6 38 23.6 41.8 27" stroke="#fff" stroke-opacity=".18" fill="none"/>`);
  const jaw = "M21.2 29.5C21.6 39.6 26 44.2 32 44.2S42.4 39.6 42.8 29.5C40.8 35 37.4 36.6 32 36.6S23.2 35 21.2 29.5Z";
  if (l.beard === "full") p.push(`<path d="${jaw}" fill="${l.hairColor}"/>`);
  if (l.beard === "short") p.push(`<path d="M22.4 32C23.6 39 27 41.6 32 41.6S40.4 39 41.6 32C39.4 35.6 36.6 36.8 32 36.8S24.6 35.6 22.4 32Z" fill="${l.hairColor}"/>`);
  if (l.beard === "stubble") p.push(`<path d="${jaw}" fill="${l.hairColor}" opacity=".28"/>`);
  if (l.glasses) p.push(`<g fill="none" stroke="#2a2a2a" stroke-opacity=".85" stroke-width="1.2"><rect x="23.4" y="26.6" width="7.4" height="5.2" rx="2"/><rect x="33.2" y="26.6" width="7.4" height="5.2" rx="2"/><path d="M30.8 28.6H33.2"/></g>`);
  // The figure is drawn on a 64 grid, then scaled up a little so the head fills the circle.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${l.bg}"/><g transform="translate(-5.12 -4.8) scale(1.16)">${p.join("")}</g></svg>`;
}
const cache = new Map<string, string>();
/** The avatar as a data URL (allowed by the CSP's img-src data:). */
export function presetSrc(path: string): string | undefined {
  if (!isPresetPath(path)) return undefined;
  let url = cache.get(path);
  if (!url) { url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(looks[Number(path.slice(7)) - 1]!))}`; cache.set(path, url); }
  return url;
}
