import "server-only";
import { checkBarChoice, usableBar, type BarProblem } from "@/lib/admin/bottomBar";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import { BOTTOM_BAR_READ_SQL, BOTTOM_BAR_REPLACE_SQL, BOTTOM_BAR_SCHEMA_STATEMENTS } from "@/lib/server/bottomBarSql";

// The owner's phone bottom bar choice. Talks only to the database.

type SectionId = NonNullable<ReturnType<typeof usableBar>>[number];

export type BottomBarService = {
  read(): Promise<SectionId[] | null>;
  replace(body: unknown): Promise<{ sections: SectionId[] } | { problem: BarProblem }>;
};

const BAR_KEY = "admin_bottom_bar";

const runBar = ownSchemaRunner({
  step: "adminBottomBar",
  statements: BOTTOM_BAR_SCHEMA_STATEMENTS,
  marker: "adminBottomBarUnreachable",
  message: "The bottom bar storage is unavailable.",
  code: "ADMIN_BOTTOM_BAR",
});

function firstUsable(list: readonly unknown[]): SectionId[] | null {
  const first = list.find(isObject);
  return first === undefined ? null : usableBar(first.sections);
}

export function createBottomBarService(): BottomBarService {
  const serialise = standInWriteQueue();

  return {
    async read() {
      return runBar("read", async (setting, path) => {
        if (path !== null) return firstUsable(await readStandInList(path, BAR_KEY));
        const rows = await clientFor(setting).unsafe<unknown[]>(BOTTOM_BAR_READ_SQL);
        return firstUsable([...rows]);
      });
    },

    async replace(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["sections"])) return { problem: "invalid" };
      const checked = checkBarChoice(body.sections);
      if (!checked.ok) return { problem: checked.problem };
      const { sections } = checked;
      return runBar("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            await writeStandInList(path, BAR_KEY, [{ sections }]);
            return { sections };
          });
        }
        const rows = await clientFor(setting).unsafe<unknown[]>(BOTTOM_BAR_REPLACE_SQL, [sections]);
        const stored = firstUsable([...rows]);
        if (stored === null) throw new Error("The bottom bar was not stored.");
        return { sections: stored };
      });
    },
  };
}
