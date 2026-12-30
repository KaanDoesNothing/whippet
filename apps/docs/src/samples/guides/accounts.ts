// Accounts for the forms guide. A real app would use a database with a unique index on the email.
const emails = new Set<string>(["ada@example.com"]);

export function emailTaken(email: string): boolean {
  return emails.has(email);
}

export function createAccount(name: string, email: string): void {
  emails.add(email);
  void name;
}
