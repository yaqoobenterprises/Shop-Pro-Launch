// Who wears which avatar. Each ready-made avatar belongs to one person (or the signed-in
// account) in a business, so no two people look the same anywhere in the app.
import { MEN_PRESETS, PRESETS, canonicalPreset } from "./avatars.art";

type HasPhoto = { id: string; photo_path: string | null; created_at?: string };

/** Every avatar already chosen: by people (archived too, they may come back) and by the account. */
export function usedPresets(
  people: Iterable<{ photo_path: string | null }>,
  account?: string | null,
): Set<string> {
  const used = new Set<string>();
  for (const p of people) {
    const c = canonicalPreset(p.photo_path);
    if (c) used.add(c);
  }
  const a = canonicalPreset(account);
  if (a) used.add(a);
  return used;
}

/** A free avatar for someone new: a man, as most of a shop's customers and suppliers are, unless all are taken. */
export function nextPreset(used: ReadonlySet<string>, random = Math.random): string {
  const free = MEN_PRESETS.filter(p => !used.has(p)),
    any = PRESETS.filter(p => !used.has(p));
  const from = free.length ? free : any.length ? any : PRESETS;
  return from[Math.floor(random() * from.length)]!;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The avatar to show for each person. A saved photo or avatar is used as it is. Someone added
 *  before avatars were automatic gets a free one picked from their id, in the order people were
 *  added, so it is the same on every screen and every device and never repeats a chosen one. */
export function avatarAssignments(people: readonly HasPhoto[], account?: string | null): Map<string, string> {
  const used = usedPresets(people, account),
    out = new Map<string, string>();
  const missing = [...people].sort(
    (a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id),
  );
  for (const p of missing) {
    if (p.photo_path) {
      out.set(p.id, canonicalPreset(p.photo_path) ?? p.photo_path);
      continue;
    }
    const pool = MEN_PRESETS.some(x => !used.has(x)) ? MEN_PRESETS : PRESETS;
    let i = hash(p.id) % pool.length;
    for (let n = 0; n < pool.length && used.has(pool[i]!); n++) i = (i + 1) % pool.length;
    const chosen = pool[i]!;
    used.add(chosen);
    out.set(p.id, chosen);
  }
  return out;
}
