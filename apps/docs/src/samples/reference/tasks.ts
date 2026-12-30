// A tiny in-memory task list for the reference samples. A real app would read a database here.
export interface Task {
  readonly id: number;
  readonly title: string;
  readonly done: boolean;
}

const tasks: Task[] = [];

export function listTasks(page: number): Task[] {
  return tasks.slice((page - 1) * 10, page * 10);
}

export function addTask(title: string): void {
  tasks.push({ id: tasks.length + 1, title, done: false });
}
