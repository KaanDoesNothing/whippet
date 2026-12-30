// A display name for the modals guide.
let displayName = "Ada";

export function getName(): string {
  return displayName;
}

export function setName(name: string): void {
  displayName = name;
}
