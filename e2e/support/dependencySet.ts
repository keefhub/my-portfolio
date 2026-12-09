// Shared by the specs that compare the dependency set with an earlier commit.
// Only the three @dnd-kit packages, recharts and web-push (with their lockfile keys) may differ.

export const DND_NAMES: readonly string[] = ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities"];

export const RECHARTS_NAME = "recharts";
export const RECHARTS_VERSION = "3.11.3";

export const RECHARTS_LOCK_KEYS: readonly string[] = [
  "@reduxjs/toolkit",
  "@standard-schema/spec",
  "@standard-schema/utils",
  "@types/d3-array",
  "@types/d3-color",
  "@types/d3-ease",
  "@types/d3-interpolate",
  "@types/d3-path",
  "@types/d3-scale",
  "@types/d3-shape",
  "@types/d3-time",
  "@types/d3-timer",
  "@types/use-sync-external-store",
  "d3-array",
  "d3-color",
  "d3-ease",
  "d3-format",
  "d3-interpolate",
  "d3-path",
  "d3-scale",
  "d3-shape",
  "d3-time",
  "d3-time-format",
  "d3-timer",
  "decimal.js-light",
  "es-toolkit",
  "eventemitter3",
  "immer",
  "internmap",
  "react-redux",
  "recharts",
  "redux",
  "redux-thunk",
  "reselect",
  "tiny-invariant",
  "use-sync-external-store",
  "victory-vendor",
].map((name) => "node_modules/" + name);

export const WEB_PUSH_NAME = "web-push";
export const WEB_PUSH_VERSION = "4.0.0";

export const WEB_PUSH_LOCK_KEYS: readonly string[] = [
  "agent-base",
  "asn1.js",
  "bn.js",
  "buffer-equal-constant-time",
  "ecdsa-sig-formatter",
  "http_ece",
  "https-proxy-agent",
  "inherits",
  "jwa",
  "jws",
  "minimalistic-assert",
  "proxy-agent-negotiate",
  "safe-buffer",
  "safer-buffer",
  "web-push",
].map((name) => "node_modules/" + name);

// Lockfile entries whose only change is a flag.
export const FLAG_ONLY_KEYS: readonly string[] = ["node_modules/@types/react", "node_modules/csstype", "node_modules/react-is"];

type LockEntry = { dependencies?: Record<string, string>; dev?: boolean; devOptional?: boolean; peer?: boolean };

export function stripAllowedDependencies(pkgText: string, lockText: string): { pkg: unknown; lock: unknown } {
  const allowedNames = [...DND_NAMES, RECHARTS_NAME, WEB_PUSH_NAME];
  const pkg = JSON.parse(pkgText) as { dependencies?: Record<string, string> };
  for (const name of allowedNames) delete pkg.dependencies?.[name];
  const lock = JSON.parse(lockText) as { packages: Record<string, LockEntry> };
  for (const key of Object.keys(lock.packages)) {
    if (key.startsWith("node_modules/@dnd-kit/") || RECHARTS_LOCK_KEYS.includes(key) || WEB_PUSH_LOCK_KEYS.includes(key)) delete lock.packages[key];
  }
  for (const name of allowedNames) delete lock.packages[""]?.dependencies?.[name];
  for (const key of FLAG_ONLY_KEYS) {
    const entry = lock.packages[key];
    if (!entry) continue;
    delete entry.dev;
    delete entry.devOptional;
    delete entry.peer;
  }
  return { pkg, lock };
}
