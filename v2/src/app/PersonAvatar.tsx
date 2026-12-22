import { usePhotoUrl } from "../data/photos";
import { Avatar } from "../ui/Avatar";
/** A person's photo or chosen avatar, or their initials when they have neither. */
export function PersonAvatar({ name, path, size = 24 }: { name: string; path: string | null | undefined; size?: 24 | 32 | 40 | 64 }) {
  return <Avatar name={name} src={usePhotoUrl(path)} size={size} />;
}
