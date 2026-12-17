// `factory config <key>`: prints one setting (a list one item per line); the lint scripts read settings only through it.

import { say, refuse } from "./lib";
import { factoryConfig } from "./config";

export function cmdConfig(args: string[]): string {
  const key = args.length === 1 ? args[0] : "";
  let value: unknown = factoryConfig();
  if (key === "") value = undefined;
  else for (const k of key.split(".")) value = value !== null && typeof value === "object" ? (value as Record<string, unknown>)[k] : undefined;
  if (value === undefined || value === null) return refuse(`unknown-key ${args.length === 1 ? key : ""}`.trimEnd());
  say(Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : JSON.stringify(value));
  return `config ${key}`;
}
