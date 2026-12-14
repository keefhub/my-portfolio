// Client-safe checks shared by the browser stores of the owner-only routes: the study notes, the task board and the reminders.

import type { StudySource } from "@/lib/admin/study";
import { LIST_ID_PATTERN } from "./list";

const REQUEST_FAILED = "The request failed.";

export function requestFailure(): Error {
  return new Error(REQUEST_FAILED);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

export function readNoteSource(value: unknown): StudySource {
  if (
    !isObject(value) ||
    !hasOnlyKeys(value, ["id", "title", "course"]) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.course !== "string"
  ) {
    throw requestFailure();
  }
  return { id: value.id, title: value.title, course: value.course };
}

export function isNotSetUpReply(body: unknown): boolean {
  return isObject(body) && hasOnlyKeys(body, ["error"]) && body.error === "not-set-up";
}

// Shape checks for a JSON reply: each one is a type guard, so a value that passes is typed without a cast.
// A reply keeps the exact keys its shape names; a missing or extra key refuses it.

export type Guard<T> = (value: unknown) => value is T;
type GuardType<G> = G extends Guard<infer T> ? T : never;

export const isString: Guard<string> = (value): value is string => typeof value === "string";
export const isBoolean: Guard<boolean> = (value): value is boolean => typeof value === "boolean";
export const isNumber: Guard<number> = (value): value is number => typeof value === "number";

export function nullable<T>(guard: Guard<T>): Guard<T | null> {
  return (value): value is T | null => value === null || guard(value);
}

export function listOf<T>(guard: Guard<T>): Guard<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every(guard);
}

export function literal<T extends string>(expected: T): Guard<T> {
  return (value): value is T => value === expected;
}

export function oneOf<const T extends readonly string[]>(allowed: T): Guard<T[number]> {
  return (value): value is T[number] => typeof value === "string" && allowed.includes(value);
}

// An object with exactly these keys, each passing its own guard.
export function shape<S extends Record<string, Guard<unknown>>>(guards: S): Guard<{ [K in keyof S]: GuardType<S[K]> }> {
  const keys = Object.keys(guards);
  return (value): value is { [K in keyof S]: GuardType<S[K]> } =>
    isObject(value) && hasOnlyKeys(value, keys) && keys.every((key) => guards[key](value[key]));
}

// An object with exactly the required keys and, besides them, any of the optional keys (each passing its own guard).
export function shapeWith<S extends Record<string, Guard<unknown>>, O extends Record<string, Guard<unknown>>>(
  required: S,
  optionalKeys: O,
): Guard<{ [K in keyof S]: GuardType<S[K]> } & { [K in keyof O]?: GuardType<O[K]> }> {
  const needed = Object.keys(required);
  return (value): value is { [K in keyof S]: GuardType<S[K]> } & { [K in keyof O]?: GuardType<O[K]> } =>
    isObject(value) &&
    needed.every((key) => Object.hasOwn(value, key) && required[key](value[key])) &&
    Object.keys(value).every(
      (key) => Object.hasOwn(required, key) || (Object.hasOwn(optionalKeys, key) && optionalKeys[key](value[key])),
    );
}

// An object that may hold any of these keys, each a string, and no other key.
export function optionalStrings<const K extends readonly string[]>(keys: K): Guard<{ [P in K[number]]?: string }> {
  return (value): value is { [P in K[number]]?: string } =>
    isObject(value) && Object.keys(value).every((key) => keys.includes(key)) && Object.values(value).every(isString);
}

// An object of any keys whose values are all strings.
export const isStringRecord: Guard<Record<string, string>> = (value): value is Record<string, string> =>
  isObject(value) && Object.values(value).every(isString);

// A guard that also needs an extra test.
export function where<T>(guard: Guard<T>, test: (value: T) => boolean): Guard<T> {
  return (value): value is T => guard(value) && test(value);
}

// An entry id as the list routes hold it.
export const listEntryId: Guard<string> = where(isString, (id) => LIST_ID_PATTERN.test(id));

// A guard whose next check depends on a field of the value itself.
export function withField<F extends string, T>(field: string, fieldGuard: Guard<F>, build: (fieldValue: F) => Guard<T>): Guard<T> {
  return (value): value is T => {
    if (!isObject(value)) return false;
    const fieldValue = value[field];
    return fieldGuard(fieldValue) && build(fieldValue)(value);
  };
}

// A guard for a key that may be missing.
export function optional<T>(guard: Guard<T>): Guard<T | undefined> {
  return (value): value is T | undefined => value === undefined || guard(value);
}

// An object that keeps these keys, each passing its own guard (use optional() for one that may be missing), and ignores
// every other key.
export function pick<S extends Record<string, Guard<unknown>>>(guards: S): Guard<{ [K in keyof S]: GuardType<S[K]> }> {
  const keys = Object.keys(guards);
  return (value): value is { [K in keyof S]: GuardType<S[K]> } => isObject(value) && keys.every((key) => guards[key](value[key]));
}

// An object that may hold any of these keys, each passing its own guard, and no other key.
export function partial<S extends Record<string, Guard<unknown>>>(guards: S): Guard<{ [K in keyof S]?: GuardType<S[K]> }> {
  return (value): value is { [K in keyof S]?: GuardType<S[K]> } =>
    isObject(value) && Object.keys(value).every((key) => Object.hasOwn(guards, key) && guards[key](value[key]));
}
