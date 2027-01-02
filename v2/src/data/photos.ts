import { isPresetPath, presetSrc } from "../lib/avatars.art";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Atom } from "./observable";
import { AppError, getSupabase } from "./supabase";

/** Private Storage bucket for profile and people photos (see migration 20261220180000_avatars.sql). */
export const AVATAR_BUCKET = "avatars";
export const PHOTO_SIZE = 256;
const MAX_INPUT_BYTES = 15 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Paths match the Storage policies: users/<user>/<file>.jpg and <org>/people/<file>.jpg. */
export function userPhotoPath(userId: string, nonce: string = crypto.randomUUID()) {
  if (!uuid.test(userId)) throw new AppError("photo", "Sign in again to change your photo");
  return `users/${userId}/${nonce.slice(0, 8)}.jpg`;
}
export function personPhotoPath(orgId: string, personId: string, nonce: string = crypto.randomUUID()) {
  if (!uuid.test(orgId) || !uuid.test(personId)) throw new AppError("photo", "Choose a business first");
  return `${orgId}/people/${personId}-${nonce.slice(0, 8)}.jpg`;
}
/** Only paths written by this app are ever downloaded or removed. */
export function isPhotoPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length <= 300 &&
    (/^users\/[0-9a-f-]{36}\/[0-9a-f]{8}\.jpg$/i.test(path) ||
      /^[0-9a-f-]{36}\/people\/[0-9a-f-]{36}-[0-9a-f]{8}\.jpg$/i.test(path))
  );
}
/** Checks the chosen file before decoding it, with messages a shop owner understands. */
export function checkPhotoFile(file: { type: string; size: number }) {
  if (!/^image\//.test(file.type)) throw new AppError("photo", "Choose an image file, such as JPG or PNG");
  if (file.size > MAX_INPUT_BYTES)
    throw new AppError("photo", "That image is too large. Choose one under 15 MB");
}
/** Centre square crop, resized to 256 px JPEG, so every photo is small and shown as a circle. */
export async function squarePhoto(
  file: Blob & { type: string; size: number },
  size = PHOTO_SIZE,
): Promise<Blob> {
  checkPhotoFile(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new AppError("photo", "That image could not be read. Try a JPG or PNG");
  }
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new AppError("photo", "This browser cannot prepare photos");
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new AppError("photo", "That image could not be prepared. Try another one");
    return blob;
  } finally {
    bitmap.close();
  }
}

function online() {
  return typeof navigator === "undefined" || navigator.onLine;
}
export async function uploadPhoto(path: string, blob: Blob, client?: SupabaseClient) {
  if (!isPhotoPath(path)) throw new AppError("photo", "The photo could not be saved. Try again");
  if (!online()) throw new AppError("network", "Connect to the internet to change a photo", true);
  const r = await (client ?? getSupabase()).storage
    .from(AVATAR_BUCKET)
    .upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
  if (r.error) throw new AppError("photo", "The photo could not be uploaded. Try again", true);
  urls.delete(path);
}
/** Best effort: a stale file costs only storage, never correctness. */
export async function removePhoto(path: string | null | undefined, client?: SupabaseClient) {
  if (!isPhotoPath(path)) return;
  urls.delete(path);
  try {
    await (client ?? getSupabase()).storage.from(AVATAR_BUCKET).remove([path]);
  } catch {
    /* Left for later cleanup. */
  }
}

// Downloads become blob: URLs (the CSP allows img-src blob:, never the Storage host).
const urls = new Map<string, Promise<string | null>>();
export function photoUrl(path: string | null | undefined, client?: SupabaseClient): Promise<string | null> {
  if (!isPhotoPath(path)) return Promise.resolve(null);
  let pending = urls.get(path);
  if (!pending) {
    pending = Promise.resolve()
      .then(() => (client ?? getSupabase()).storage.from(AVATAR_BUCKET).download(path))
      .then(r => (r.error || !r.data ? null : URL.createObjectURL(r.data)))
      .catch(() => null);
    pending.then(url => {
      if (!url) urls.delete(path);
    });
    urls.set(path, pending);
  }
  return pending;
}
/** The photo for a stored path, or undefined while loading, offline or missing (initials show instead). */
export function usePhotoUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | undefined>(() => presetSrc(path ?? ""));
  useEffect(() => {
    let active = true;
    // A ready-made avatar is drawn locally: no download, works offline.
    setUrl(presetSrc(path ?? ""));
    if (isPhotoPath(path))
      void photoUrl(path).then(u => {
        if (active) setUrl(u ?? undefined);
      });
    return () => {
      active = false;
    };
  }, [path]);
  return url;
}

// The signed-in user's own photo path, cached per user so the sidebar shows it on the next open.
const profilePhoto$ = new Atom<{ user: string; path: string | null } | null>(null);
const key = (user: string) => `v2-profile-photo:${user}`;
export function setProfilePhoto(user: string, path: string | null) {
  try {
    if (path) localStorage.setItem(key(user), path);
    else localStorage.removeItem(key(user));
  } catch {
    /* Memory copy still works. */
  }
  profilePhoto$.set({ user, path });
}
export function useProfilePhotoPath(user: string | undefined) {
  const [path, setPath] = useState<string | null>(() => {
    if (!user) return null;
    try {
      const p = localStorage.getItem(key(user));
      return isPhotoPath(p) || isPresetPath(p) ? p : null;
    } catch {
      return null;
    }
  });
  useEffect(
    () =>
      profilePhoto$.subscribe(() => {
        const v = profilePhoto$.getSnapshot();
        if (v && v.user === user) setPath(v.path);
      }),
    [user],
  );
  useEffect(() => {
    if (!user || !online()) return;
    let active = true;
    void (async () => {
      try {
        const r = await getSupabase().from("profiles").select("photo_path").eq("user_id", user).maybeSingle();
        if (active && !r.error)
          setProfilePhoto(
            user,
            isPhotoPath(r.data?.photo_path) || isPresetPath(r.data?.photo_path)
              ? (r.data!.photo_path as string)
              : null,
          );
      } catch {
        /* Offline or blocked: keep the cached path. */
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);
  return path;
}
/** The signed-in account's photo path as last loaded, for keeping its avatar away from people. */
export function useAccountPhotoPath() {
  return useSyncExternalStore(
    fn => profilePhoto$.subscribe(fn),
    () => profilePhoto$.getSnapshot()?.path ?? null,
    () => null,
  );
}
