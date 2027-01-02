import { expect, it } from "vitest";
import {
  MEN_PRESETS,
  PRESETS,
  PRESET_COUNT,
  WOMEN_PRESETS,
  canonicalPreset,
  isPresetPath,
  presetLook,
  presetPath,
  presetSrc,
  randomPreset,
} from "../src/lib/avatars.art";
import { avatarAssignments, nextPreset, usedPresets } from "../src/lib/avatar-assign";
import { violations } from "../scripts/check-tokens.mjs";

it("has 160 ready-made avatars, 150 men then 10 women, with stable 3-digit paths", () => {
  expect(PRESET_COUNT).toBe(160);
  expect(PRESETS[0]).toBe("avatar:001");
  expect(PRESETS.at(-1)).toBe("avatar:160");
  expect(presetPath(7)).toBe("avatar:007");
  expect(MEN_PRESETS).toHaveLength(150);
  expect(WOMEN_PRESETS).toHaveLength(10);
  expect(MEN_PRESETS.every(p => presetLook(p)!.gender === "man")).toBe(true);
  expect(WOMEN_PRESETS.every(p => presetLook(p)!.gender === "woman")).toBe(true);
  for (const p of PRESETS) expect(isPresetPath(p)).toBe(true);
  for (const p of [
    "avatar:000",
    "avatar:161",
    "avatar:7",
    "avatar:007x",
    "avatar:17",
    "users/x/1.jpg",
    null,
    7,
  ])
    expect(isPresetPath(p)).toBe(false);
});
it("every avatar is drawn differently, as a data URL with no network", () => {
  for (const p of PRESETS) {
    const src = presetSrc(p)!;
    expect(src.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(decodeURIComponent(src).replace(`xmlns="http://www.w3.org/2000/svg"`, "")).not.toMatch(
      /https?:|<script|href=/,
    );
  }
  expect(presetSrc("avatar:999")).toBeUndefined();
  expect(new Set(PRESETS.map(presetSrc)).size).toBe(160);
  // The list is generated from a fixed seed: the same avatar on every device and every build.
  expect(presetSrc("avatar:001")).toBe(presetSrc("avatar:001"));
});
it("old avatars (avatar:01–16) keep working and keep being a man or a woman", () => {
  for (let n = 1; n <= 16; n++) {
    const old = `avatar:${String(n).padStart(2, "0")}`,
      now = canonicalPreset(old)!;
    expect(isPresetPath(old)).toBe(true);
    expect(presetSrc(old)).toBe(presetSrc(now));
    expect(presetLook(now)!.gender).toBe([6, 11, 15].includes(n) ? "woman" : "man");
  }
  expect(
    new Set(Array.from({ length: 16 }, (_, i) => canonicalPreset(`avatar:${String(i + 1).padStart(2, "0")}`)))
      .size,
  ).toBe(16);
});
it("Shuffle never repeats the current avatar or one in use, and stays a man or a woman", () => {
  for (let i = 0; i < 200; i++) expect(randomPreset("avatar:005")).not.toBe("avatar:005");
  const used = new Set(MEN_PRESETS.slice(0, 149));
  expect(randomPreset(null, Math.random, used)).toBe(MEN_PRESETS[149]);
  for (let i = 0; i < 50; i++) expect(WOMEN_PRESETS).toContain(randomPreset("avatar:151"));
  expect(isPresetPath(randomPreset(null))).toBe(true);
});
it("token check allows literal colours only in *.art.ts drawings", () => {
  expect(violations("const c = '#1d6b4e';")).toContain("raw colour");
  expect(violations("const c = '#1d6b4e';", { art: true })).toEqual([]);
  expect(violations("fontSize: 40px", { art: true })).toContain("font size");
});

const person = (id: string, photo_path: string | null, created_at = "2026-12-01T00:00:00Z") => ({
  id,
  photo_path,
  created_at,
});
it("an avatar belongs to one person: new people get a free man, and the account's avatar is never given out", () => {
  const people = [person("a", "avatar:001"), person("b", "avatar:05"), person("c", "users/x/1.jpg")];
  const used = usedPresets(people, "avatar:002");
  expect([...used].sort()).toEqual(["avatar:001", "avatar:002", "avatar:005"]);
  for (let i = 0; i < 300; i++) {
    const p = nextPreset(used);
    expect(used.has(p)).toBe(false);
    expect(MEN_PRESETS).toContain(p);
  }
  // When every man is taken, a woman is next; when all 160 are taken, one is still returned.
  expect(WOMEN_PRESETS).toContain(nextPreset(new Set(MEN_PRESETS)));
  expect(PRESETS).toContain(nextPreset(new Set(PRESETS)));
});
it("people added before automatic avatars get one each: unique, stable, and never a chosen one", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `p${i}`);
  const people = [
    person("chosen", "avatar:010"),
    person("photo", "users/x/1.jpg"),
    ...ids.map((id, i) => person(id, null, `2026-12-${String(1 + (i % 20)).padStart(2, "0")}T00:00:00Z`)),
  ];
  const map = avatarAssignments(people, "avatar:003");
  expect(map.get("chosen")).toBe("avatar:010");
  expect(map.get("photo")).toBe("users/x/1.jpg");
  const auto = ids.map(id => map.get(id)!);
  expect(new Set(auto).size).toBe(40);
  expect(auto).not.toContain("avatar:010");
  expect(auto).not.toContain("avatar:003");
  expect(auto.every(p => MEN_PRESETS.includes(p))).toBe(true);
  // The same people give the same avatars, in any order they are listed.
  expect(avatarAssignments([...people].reverse(), "avatar:003")).toEqual(map);
});
