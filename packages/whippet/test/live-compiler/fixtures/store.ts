/** An in-memory todo store for the compiled live component tests. */
export interface Todo {
  readonly id: number;
  readonly text: string;
  /** Never sent to the browser: only `todo.id` is captured by `remove(todo.id)`. */
  readonly secret: string;
}

export const todos: Todo[] = [];
export const notes: string[] = [];

export function listTodos(page: number, limit: number): Todo[] {
  return todos.slice((page - 1) * limit, page * limit);
}

export function addTodo(text: string): void {
  todos.push({ id: todos.length + 1, text, secret: `secret-${String(todos.length + 1)}` });
}

export function removeTodo(id: number): void {
  const index = todos.findIndex((todo) => todo.id === id);
  if (index !== -1) todos.splice(index, 1);
}

export function secretNote(note: string): void {
  notes.push(note);
}
