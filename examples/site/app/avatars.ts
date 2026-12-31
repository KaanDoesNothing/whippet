/** Each user's avatar: the storage key `ReceivedFile.save()` returned. In memory, like the users themselves. */
const avatars = new Map<string, string>();

/** The avatar's key, such as `avatars/4f1c….png`, or `null`. */
export function avatarOf(userId: string): string | null {
  return avatars.get(userId) ?? null;
}

/** Records a new avatar and returns the key it replaced, which the caller deletes. */
export function setAvatar(userId: string, key: string): string | null {
  const old = avatarOf(userId);
  avatars.set(userId, key);
  return old;
}
