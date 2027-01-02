import { useRef, useState } from "react";
import { Camera, Shuffle, Trash2, Upload } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { squarePhoto, usePhotoUrl } from "../data/photos";
import { useOnline } from "./useOnline";
import { MEN_PRESETS, WOMEN_PRESETS, canonicalPreset, presetSrc, randomPreset } from "../lib/avatars.art";
import { Segmented } from "../ui/Segmented";

/** Round photo with a small camera badge; opens the picker. */
export function PhotoButton({
  name,
  path,
  onClick,
  label,
}: {
  name: string;
  path: string | null | undefined;
  onClick: () => void;
  label: string;
}) {
  const src = usePhotoUrl(path);
  return (
    <button type="button" className="photo-button" onClick={onClick} aria-label={label}>
      <Avatar name={name} src={src} size={64} />
      <span className="photo-edit" aria-hidden="true">
        <Camera size={14} />
      </span>
    </button>
  );
}

/** Pick a ready-made avatar, upload a photo, or remove it. onSave receives the prepared 256 px JPEG,
 *  an avatar path ("avatar:07", saved even offline), or null to remove. */
export function PhotoPicker({
  open,
  onOpenChange,
  title,
  name,
  path,
  saved = path,
  used = new Set(),
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  name: string;
  /** What is shown now (a saved choice or the automatic avatar); saved is only what was chosen. */
  path: string | null | undefined;
  saved?: string | null;
  used?: ReadonlySet<string>;
  onSave: (photo: Blob | string | null) => Promise<void>;
}) {
  const src = usePhotoUrl(path),
    online = useOnline(),
    current = canonicalPreset(path);
  const [group, setGroup] = useState<"men" | "women">(() =>
    current && WOMEN_PRESETS.includes(current) ? "women" : "men",
  );
  // Avatars someone else already has are not offered, so no two people look the same.
  const shown = (group === "men" ? MEN_PRESETS : WOMEN_PRESETS).filter(p => p === current || !used.has(p));
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | "avatar" | null>(null),
    [error, setError] = useState("");
  async function run(kind: "upload" | "remove" | "avatar", work: () => Promise<Blob | string | null>) {
    if (busy) return;
    setBusy(kind);
    setError("");
    try {
      await onSave(await work());
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The photo could not be saved. Try again");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!busy) {
          setError("");
          onOpenChange(next);
        }
      }}
      title={title}
      footer={
        <Button onClick={() => onOpenChange(false)} disabled={!!busy}>
          Close
        </Button>
      }
    >
      <section className="avatar-choices" aria-labelledby="avatar-choices-title">
        <div className="spread">
          <h3 id="avatar-choices-title" className="field-label">
            Choose an avatar
          </h3>
          <Button
            size="sm"
            variant="ghost"
            disabled={!!busy}
            onClick={() => void run("avatar", async () => randomPreset(path, Math.random, used))}
          >
            <Shuffle size={16} />
            Shuffle
          </Button>
        </div>
        <Segmented
          label="Avatars"
          value={group}
          onValueChange={setGroup}
          options={[
            { value: "men", label: "Men" },
            { value: "women", label: "Women" },
          ]}
        />
        <div className="avatar-grid" role="group" aria-labelledby="avatar-choices-title">
          {shown.map(preset => (
            <button
              key={preset}
              type="button"
              className="avatar-choice"
              aria-pressed={current === preset}
              aria-label={`Avatar ${Number(preset.slice(7))}`}
              disabled={!!busy}
              onClick={() => void run("avatar", async () => preset)}
            >
              <img src={presetSrc(preset)} alt="" width={48} height={48} />
            </button>
          ))}
        </div>
      </section>
      <div className="photo-picker">
        <Avatar name={name} src={src} size={64} />
        <div className="stack">
          <input
            ref={input}
            id="photo-file"
            aria-label="Upload photo"
            className="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            tabIndex={-1}
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) void run("upload", () => squarePhoto(file));
            }}
          />
          <div className="row">
            <Button
              variant="primary"
              loading={busy === "upload"}
              disabled={!online || !!busy}
              onClick={() => input.current?.click()}
            >
              <Upload size={16} />
              Upload photo
            </Button>
            {saved && (
              <Button
                variant="ghost"
                loading={busy === "remove"}
                disabled={(!online && !presetSrc(saved)) || !!busy}
                onClick={() => void run("remove", async () => null)}
              >
                <Trash2 size={16} />
                Remove
              </Button>
            )}
          </div>
          <p className="meta">
            {online
              ? "Or your own photo: JPG, PNG or WebP, shown as a circle."
              : "Avatars work offline. Connect to the internet to upload a photo."}
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
