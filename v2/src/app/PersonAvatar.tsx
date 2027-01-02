import { useBook } from "../data/hooks";
import { useAccountPhotoPath, usePhotoUrl } from "../data/photos";
import type { Book } from "../engine/book";
import type { Person } from "../engine/types";
import { avatarAssignments, nextPreset, usedPresets } from "../lib/avatar-assign";
import { Avatar } from "../ui/Avatar";

// One assignment per book and account photo, shared by every avatar on screen.
let last: { book: Book; account: string | null; map: Map<string, string> } | null = null;
function assignments(book: Book, account: string | null) {
  if (last?.book !== book || last.account !== account)
    last = { book, account, map: avatarAssignments([...book.people.values()], account) };
  return last.map;
}
/** The photo or avatar a person shows everywhere: their own choice, or the one picked for them. */
export function usePersonPhotoPath(person: Pick<Person, "id" | "photo_path"> | null | undefined) {
  const book = useBook(b => b),
    account = useAccountPhotoPath();
  if (!person) return null;
  return person.photo_path ?? (book ? (assignments(book, account).get(person.id) ?? null) : null);
}
/** Avatars nobody in this business (or the account) uses yet; the current person's own is allowed. */
export function useUsedPresets(except?: string | null) {
  const book = useBook(b => b),
    account = useAccountPhotoPath();
  const used = book ? new Set(assignments(book, account).values()) : usedPresets([], account);
  if (account) used.add(account);
  if (except) used.delete(except);
  return used;
}
/** A free avatar for a person about to be added. */
export function pickNewPreset(book: Book | null | undefined, account: string | null) {
  return nextPreset(book ? new Set(assignments(book, account).values()) : usedPresets([], account));
}
export function PersonAvatar({
  person,
  size = 24,
}: {
  person: Pick<Person, "id" | "name" | "photo_path">;
  size?: 24 | 32 | 40 | 64;
}) {
  return <Avatar name={person.name} src={usePhotoUrl(usePersonPhotoPath(person))} size={size} />;
}
/** A person's avatar and name side by side, for table cells. */
export function PersonName({ id, name }: { id: string; name: string }) {
  const person = useBook(b => b?.people.get(id));
  return (
    <span className="person-name">
      <PersonAvatar person={person ?? { id, name, photo_path: null }} size={24} />
      <span>{name}</span>
    </span>
  );
}
