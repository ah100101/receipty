export const todoSortOrders = ["created", "alphabetical", "category"] as const;
export type TodoSortOrder = (typeof todoSortOrders)[number];

export function isTodoSortOrder(value: unknown): value is TodoSortOrder {
  return typeof value === "string" && (todoSortOrders as readonly string[]).includes(value);
}

export type OrderableTodoTask = {
  text: string;
  tag: string;
};

export type TodoCategoryGroup<T extends OrderableTodoTask> = {
  tag: string;
  label: string;
  tasks: T[];
};

export function compareTodoTags(first: string, second: string): number {
  return (
    first.localeCompare(second, "en", { sensitivity: "base", numeric: true }) ||
    first.localeCompare(second, "en") ||
    (first < second ? -1 : first > second ? 1 : 0)
  );
}

/** Sorts tasks already in created order; JS stable sort keeps created order for ties. */
export function sortTodoTasks<T extends OrderableTodoTask>(
  tasks: readonly T[],
  sortOrder: TodoSortOrder,
): T[] {
  const sorted = [...tasks];
  if (sortOrder === "alphabetical") {
    return sorted.sort((first, second) =>
      first.text.localeCompare(second.text, "en", { sensitivity: "base", numeric: true }),
    );
  }
  if (sortOrder === "category") {
    return sorted.sort((first, second) => {
      if (!first.tag && second.tag) return 1;
      if (first.tag && !second.tag) return -1;
      if (first.tag !== second.tag) return compareTodoTags(first.tag, second.tag);
      return 0;
    });
  }
  return sorted;
}

export function shouldGroupTodoTasks(
  tasks: readonly { tag: string }[],
  sortOrder: TodoSortOrder,
  filterTag: string,
): boolean {
  return sortOrder === "category" && !filterTag && tasks.some((task) => task.tag !== "");
}

/** Groups consecutive tasks from a category-sorted slice into labelled category sections. */
export function groupTodoTasksByCategory<T extends OrderableTodoTask>(
  sortedCategoryTasks: readonly T[],
): TodoCategoryGroup<T>[] {
  const groups: TodoCategoryGroup<T>[] = [];
  for (const task of sortedCategoryTasks) {
    const previous = groups.at(-1);
    if (previous && previous.tag === task.tag) {
      previous.tasks.push(task);
    } else {
      groups.push({
        tag: task.tag,
        label: task.tag ? `#${task.tag}` : "Uncategorized",
        tasks: [task],
      });
    }
  }
  return groups;
}
