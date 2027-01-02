import { describe, expect, it } from "vitest";
import { checkPhotoFile, isPhotoPath, personPhotoPath, photoUrl, userPhotoPath } from "../src/data/photos";
const user = "11111111-1111-4111-8111-111111111111",
  org = "22222222-2222-4222-8222-222222222222",
  person = "33333333-3333-4333-8333-333333333333";
describe("photo paths", () => {
  it("match the Storage policy folders", () => {
    expect(userPhotoPath(user, "abcdef12-0000")).toBe(`users/${user}/abcdef12.jpg`);
    expect(personPhotoPath(org, person, "abcdef12-0000")).toBe(`${org}/people/${person}-abcdef12.jpg`);
    expect(isPhotoPath(userPhotoPath(user))).toBe(true);
    expect(isPhotoPath(personPhotoPath(org, person))).toBe(true);
  });
  it("refuse anything else, so only app paths are fetched or removed", () => {
    for (const bad of [
      null,
      "",
      "../x.jpg",
      `users/${user}/../../x.jpg`,
      `${org}/other/x.jpg`,
      "https://evil.example/a.jpg",
      `users/${user}/abcdef12.png`,
    ])
      expect(isPhotoPath(bad)).toBe(false);
    expect(() => userPhotoPath("not-a-uuid")).toThrow();
    expect(() => personPhotoPath(org, "x")).toThrow();
  });
  it("check the chosen file with plain messages", () => {
    expect(() => checkPhotoFile({ type: "application/pdf", size: 10 })).toThrow(
      "Choose an image file, such as JPG or PNG",
    );
    expect(() => checkPhotoFile({ type: "image/jpeg", size: 16 * 1024 * 1024 })).toThrow(
      "That image is too large. Choose one under 15 MB",
    );
    expect(() => checkPhotoFile({ type: "image/png", size: 5000 })).not.toThrow();
  });
  it("never downloads an unknown path", async () => {
    await expect(photoUrl("https://evil.example/a.jpg")).resolves.toBeNull();
    await expect(photoUrl(null)).resolves.toBeNull();
  });
});
