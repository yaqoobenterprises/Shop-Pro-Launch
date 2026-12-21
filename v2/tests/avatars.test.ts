import { expect, it } from "vitest";
import { PRESETS, PRESET_COUNT, isPresetPath, presetPath, presetSrc, randomPreset } from "../src/lib/avatars.art";
import { violations } from "../scripts/check-tokens.mjs";

it("has 16 ready-made avatars with stable paths", () => {
  expect(PRESET_COUNT).toBe(16);
  expect(PRESETS[0]).toBe("avatar:01"); expect(PRESETS.at(-1)).toBe("avatar:16");
  expect(presetPath(7)).toBe("avatar:07");
});
it("accepts only real avatar paths", () => {
  for (const p of PRESETS) expect(isPresetPath(p)).toBe(true);
  for (const p of ["avatar:00", "avatar:17", "avatar:7", "avatar:07x", "users/x/1.jpg", null, 7]) expect(isPresetPath(p)).toBe(false);
});
it("draws each avatar locally as an SVG data URL (offline, allowed by img-src data:)", () => {
  for (const p of PRESETS) {
    const src = presetSrc(p)!;
    expect(src.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(decodeURIComponent(src)).toContain('viewBox="0 0 64 64"');
  }
  expect(presetSrc("avatar:99")).toBeUndefined();
  expect(new Set(PRESETS.map(presetSrc)).size).toBe(16);
});
it("Surprise me never repeats the current avatar", () => {
  for (let i = 0; i < 200; i++) expect(randomPreset("avatar:05")).not.toBe("avatar:05");
  expect(randomPreset("avatar:05", () => 0)).toBe("avatar:01");
  expect(isPresetPath(randomPreset(null))).toBe(true);
});
it("token check allows literal colours only in *.art.ts drawings", () => {
  expect(violations("const c = '#1d6b4e';")).toContain("raw colour");
  expect(violations("const c = '#1d6b4e';", { art: true })).toEqual([]);
  expect(violations("fontSize: 40px", { art: true })).toContain("font size");
});
