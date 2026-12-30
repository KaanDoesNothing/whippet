// People for the "Coming from" samples. A real app would query a database.
const names = ["Ada Lovelace", "Grace Hopper", "Alan Turing", "Barbara Liskov"];

export function searchPeople(q: string): string[] {
  const query = q.trim().toLowerCase();
  return names.filter((name) => query === "" || name.toLowerCase().includes(query));
}
