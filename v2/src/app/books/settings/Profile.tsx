import { useEffect, useRef, useState } from "react";
import { useRuntime, useSaveProfile, useSession, useWorkspace } from "../../../data/hooks";
import {
  removePhoto,
  setProfilePhoto,
  uploadPhoto,
  useProfilePhotoPath,
  userPhotoPath,
} from "../../../data/photos";
import { refused } from "../../../data/outbox";
import { Button } from "../../../ui/Button";
import { Field } from "../../../ui/Field";
import { Input } from "../../../ui/Input";
import { toast } from "../../../ui/Toast";
import { useUsedPresets } from "../../PersonAvatar";
import { PhotoButton, PhotoPicker } from "../../PhotoPicker";
import { useAction } from "./useAction";

/** The signed-in person's name and photo. */
export function Profile() {
  const session = useSession(),
    { store } = useWorkspace(),
    { auth } = useRuntime(),
    save = useSaveProfile(),
    a = useAction();
  const edited = useRef(false);
  const [photoOpen, setPhotoOpen] = useState(false),
    photoPath = useProfilePhotoPath(session?.user.id),
    used = useUsedPresets(photoPath);
  const [name, setName] = useState(() => {
    const pending = store
      ?.getSnapshot()
      .outbox.filter(i => i.fn === "save_profile" && !refused(i))
      .at(-1)?.args.p as { name?: string } | undefined;
    return pending?.name ?? String(session?.user.user_metadata.name ?? "");
  });
  useEffect(() => {
    let active = true;
    if (navigator.onLine && !store?.getSnapshot().outbox.some(i => i.fn === "save_profile")) {
      void (async () => {
        try {
          const r = await auth.client
            .from("profiles")
            .select("name")
            .eq("user_id", session!.user.id)
            .maybeSingle();
          if (active && !edited.current && r.data?.name) setName(r.data.name);
        } catch {
          /* Cached or queued profile remains available offline. */
        }
      })();
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the saved name is asked for once, when the section opens
  }, []);
  return (
    <form
      className="stack"
      onSubmit={e => {
        e.preventDefault();
        void a.run(async () => {
          if (!name.trim()) throw new Error("Enter your name");
          await save({ name: name.trim() });
          toast("Profile saved");
        });
      }}
    >
      {a.error && (
        <p className="error" role="alert">
          {a.error}
        </p>
      )}
      <div className="row">
        <PhotoButton
          name={name || "You"}
          path={photoPath}
          label="Change your photo"
          onClick={() => setPhotoOpen(true)}
        />
        <div>
          <strong>Your photo</strong>
          <p className="meta">Shown next to your name in Shop Pro.</p>
        </div>
      </div>
      <PhotoPicker
        open={photoOpen}
        onOpenChange={setPhotoOpen}
        title="Your photo"
        name={name || "You"}
        path={photoPath}
        used={used}
        onSave={async photo => {
          const user = session!.user.id,
            previous = photoPath,
            path = typeof photo === "string" ? photo : photo ? userPhotoPath(user) : null;
          if (photo instanceof Blob && path) await uploadPhoto(path, photo);
          await save({
            name: name.trim() || String(session?.user.user_metadata.name ?? "") || "Owner",
            photo_path: path,
          });
          setProfilePhoto(user, path);
          void removePhoto(previous);
          toast(typeof photo === "string" ? "Avatar saved" : photo ? "Photo saved" : "Photo removed");
        }}
      />
      <Field label="Your name">
        <Input
          value={name}
          maxLength={60}
          onChange={e => {
            edited.current = true;
            setName(e.target.value);
          }}
        />
      </Field>
      <Field label="Email">
        <Input value={session?.user.email ?? ""} readOnly type="email" />
      </Field>
      <Button type="submit" variant="primary" loading={a.busy}>
        Save profile
      </Button>
    </form>
  );
}
