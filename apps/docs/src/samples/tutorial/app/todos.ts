/** One task on the list. */
export interface Todo {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
}

// Kept in memory: every visitor shares the list, and it starts empty when the server starts.
const todos: Todo[] = [];
let nextId = 1;

export function listTodos(): Todo[] {
  return [...todos];
}

export function addTodo(title: string): void {
  todos.push({ id: nextId++, title, done: false });
}

export function toggleTodo(id: number): void {
  const index = todos.findIndex((todo) => todo.id === id);
  const todo = todos[index];
  if (todo) todos[index] = { ...todo, done: !todo.done };
}

export function removeTodo(id: number): void {
  const index = todos.findIndex((todo) => todo.id === id);
  if (index !== -1) todos.splice(index, 1);
}
