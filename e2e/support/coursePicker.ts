import { expect, type Locator, type Page } from "@playwright/test";

// The Ask area's course dropdown (src/app/components/admin/CoursePicker.tsx), driven the way the owner drives it.
// `scope` is the Ask screen (section "Ask your notes").

export const courseGroup = (scope: Page | Locator): Locator => scope.getByRole("group", { name: "Courses", exact: true });

// The button that opens the list; its name is "Courses: All courses" or "Courses: Courses (N)".
export const courseTrigger = (scope: Page | Locator): Locator => courseGroup(scope).getByRole("button", { name: /^Courses: / });

export const courseFilter = (scope: Page | Locator): Locator =>
  courseGroup(scope).getByRole("combobox", { name: "Filter courses", exact: true });

export const courseOptions = (scope: Page | Locator): Locator => courseGroup(scope).getByRole("listbox", { name: "Course options", exact: true });

export const courseOption = (scope: Page | Locator, name: string): Locator => courseOptions(scope).getByRole("option", { name, exact: true });

export const pickedList = (scope: Page | Locator): Locator => courseGroup(scope).getByRole("list", { name: "Picked courses", exact: true });

export async function openCourses(scope: Page | Locator): Promise<void> {
  const trigger = courseTrigger(scope);
  await expect(trigger).toBeEnabled();
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
  await expect(courseOptions(scope)).toBeVisible();
}

export async function closeCourses(scope: Page | Locator): Promise<void> {
  if ((await courseTrigger(scope).getAttribute("aria-expanded")) === "true") {
    await courseGroup(scope).getByRole("button", { name: "Done", exact: true }).click();
  }
  await expect(courseOptions(scope)).toHaveCount(0);
}

// Picks each course (a no-op for one already picked) and closes the list.
export async function pickCourses(scope: Page | Locator, ...names: string[]): Promise<void> {
  await openCourses(scope);
  for (const name of names) {
    const option = courseOption(scope, name);
    await expect(option).toBeVisible();
    if ((await option.getAttribute("aria-selected")) !== "true") await option.click();
    await expect(option).toHaveAttribute("aria-selected", "true");
  }
  await closeCourses(scope);
}

// Removes one picked course with its chip's remove button.
export async function unpickCourse(scope: Page | Locator, name: string): Promise<void> {
  await pickedList(scope).getByRole("button", { name: "Remove " + name, exact: true }).click();
}

// The labels of the picked chips, in order.
export async function pickedNames(scope: Page | Locator): Promise<string[]> {
  if ((await pickedList(scope).count()) === 0) return [];
  return pickedList(scope).getByRole("listitem").allInnerTexts().then((texts) => texts.map((text) => text.replace(/\s*×\s*$/, "").trim()));
}
