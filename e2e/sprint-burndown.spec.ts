import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { RECHARTS_LOCK_KEYS } from "./support/dependencySet";

test.describe.configure({ mode: "default" });

const REPO = process.cwd();
const readText = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

test("E2E-01: recharts 3.11.3 is the one chart dependency, pinned exactly, with no other chart library, no react-is and no override", async () => {
  // (1) package.json
  const pkg = JSON.parse(readText("package.json")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    overrides?: unknown;
  };
  expect(pkg.dependencies?.recharts).toBe("3.11.3");
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  const otherCharts = /^(chart\.js|react-chartjs-2|victory.*|@nivo\/.*|apexcharts|react-apexcharts|@visx\/.*|echarts|highcharts.*|plotly.*)$/;
  expect(names.filter((name) => otherCharts.test(name)), "no other chart library").toEqual([]);
  expect(pkg.dependencies?.["react-is"], "react-is is not a dependency").toBeUndefined();
  expect(pkg.devDependencies?.["react-is"], "react-is is not a devDependency").toBeUndefined();
  expect("overrides" in pkg, "no overrides key").toBe(false);

  // (2) package-lock.json
  const lock = JSON.parse(readText("package-lock.json")) as { packages: Record<string, { version?: string }> };
  expect(lock.packages["node_modules/recharts"]?.version).toBe("3.11.3");
  const missing = RECHARTS_LOCK_KEYS.filter((key) => !(key in lock.packages));
  expect(missing, "the 37 recharts lockfile keys are all present").toEqual([]);
  expect(RECHARTS_LOCK_KEYS.length).toBe(37);

  // (3) the installed packages
  const installed = JSON.parse(readText("node_modules/recharts/package.json")) as { version: string; peerDependencies?: Record<string, string> };
  expect(installed.version).toBe("3.11.3");
  expect(installed.peerDependencies?.react ?? "").toContain("^19.0.0");
  const react = JSON.parse(readText("node_modules/react/package.json")) as { version: string };
  expect(react.version.startsWith("19.")).toBe(true);
});
