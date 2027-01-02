import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { actor, call, client, id, localSettings, type LocalSettings } from "./local";
import { AVATAR_BUCKET, personPhotoPath, userPhotoPath } from "../../src/data/photos";

let settings: LocalSettings, admin: SupabaseClient;
beforeAll(() => {
  settings = localSettings();
  admin = client(settings, settings.service);
});
// A tiny valid JPEG (1x1). Content type matters: the bucket only accepts image/jpeg and image/webp.
const jpeg = () =>
  new Blob(
    [
      Uint8Array.from(
        Buffer.from(
          "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
          "base64",
        ),
      ),
    ],
    { type: "image/jpeg" },
  );
const up = (c: SupabaseClient, path: string, type = "image/jpeg", body: Blob = jpeg()) =>
  c.storage.from(AVATAR_BUCKET).upload(path, body, { contentType: type, upsert: false });

describe("photo storage", () => {
  it("is a private bucket limited to small JPEG and WebP files", async () => {
    const r = await admin.storage.getBucket(AVATAR_BUCKET);
    expect(r.error).toBeNull();
    expect(r.data!.public).toBe(false);
    expect(r.data!.file_size_limit).toBe(262144);
    expect([...(r.data!.allowed_mime_types ?? [])].sort()).toEqual(["image/jpeg", "image/webp"]);
  });

  it("lets a user manage only their own photo, and members only their business's people photos", async () => {
    const a = await actor(settings, admin),
      b = await actor(settings, admin);
    const orgA = await call<string>(a.client, "create_organization", {
      p_name: `Photos ${id()}`,
      p_owner_name: "Owner A",
    });
    const orgB = await call<string>(b.client, "create_organization", {
      p_name: `Photos ${id()}`,
      p_owner_name: "Owner B",
    });
    const mine = userPhotoPath(a.userId),
      theirs = userPhotoPath(b.userId);
    expect((await up(a.client, mine)).error).toBeNull();
    expect((await up(a.client, theirs)).error).not.toBeNull(); // cannot write into another user's folder
    expect((await up(b.client, theirs)).error).toBeNull();
    expect((await b.client.storage.from(AVATAR_BUCKET).download(mine)).error).not.toBeNull(); // cannot read A's photo
    expect((await a.client.storage.from(AVATAR_BUCKET).download(mine)).error).toBeNull();

    const personA = personPhotoPath(orgA, id());
    expect((await up(a.client, personA)).error).toBeNull();
    expect((await up(b.client, personPhotoPath(orgA, id()))).error).not.toBeNull(); // not a member of A
    expect((await b.client.storage.from(AVATAR_BUCKET).download(personA)).error).not.toBeNull();
    expect((await up(a.client, personPhotoPath(orgB, id()))).error).not.toBeNull(); // not a member of B
    expect((await up(a.client, `${orgA}/other/${id()}.jpg`)).error).not.toBeNull(); // only the people folder
    expect((await up(a.client, `${orgA}/people/nested/${id()}.jpg`)).error).not.toBeNull();

    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], {
      type: "image/png",
    });
    expect((await up(a.client, userPhotoPath(a.userId), "image/png", png)).error).not.toBeNull(); // type limited to JPEG and WebP
    const anon = client(settings);
    expect((await up(anon, personPhotoPath(orgA, id()))).error).not.toBeNull();
    expect((await anon.storage.from(AVATAR_BUCKET).download(personA)).error).not.toBeNull();

    // The path is saved through the existing RPCs and synced like any other field.
    await call(a.client, "save_profile", { p: { name: "Owner A", photo_path: mine } });
    expect(
      (await a.client.from("profiles").select("photo_path").eq("user_id", a.userId).single()).data!
        .photo_path,
    ).toBe(mine);
    expect((await a.client.storage.from(AVATAR_BUCKET).remove([mine])).error).toBeNull();
    const left = await admin.storage.from(AVATAR_BUCKET).list(`users/${a.userId}`);
    expect(left.data?.length ?? 0).toBe(0);
  });
});
