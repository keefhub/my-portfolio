import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

type Tag = { id: string; name: string };
type Link = { subscriptionId: string; tagId: string };
type Loose = { [key: string]: unknown };
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const streaming: Tag = { id: "t1", name: "Streaming" };
const entertainment: Tag = { id: "t2", name: "Entertainment" };
const tags = [streaming, entertainment];
const links: Link[] = [
  { subscriptionId: "s1", tagId: "t1" },
  { subscriptionId: "s2", tagId: "t1" },
  { subscriptionId: "s3", tagId: "t2" },
];

test("E2E-25: subscriptionTags.ts loads in plain Node and tagOfSubscription reads the links", async () => {
  const mod = (await load("subscriptionTags")) as unknown as {
    tagOfSubscription(id: string, tags: Tag[], links: Link[]): Tag | null;
  };
  expect(mod.tagOfSubscription("s1", tags, links)).toEqual(streaming);
  expect(mod.tagOfSubscription("unknown", tags, links)).toBeNull();
});

test("E2E-26: tagOf goes through tagOfSubscription and gives the same answers", async () => {
  const source = readFileSync("src/lib/admin/assistantMoneyData.ts", "utf8");
  const start = source.indexOf("export function tagOf(");
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("export function", start + 10);
  const body = source.slice(start, end === -1 ? undefined : end);
  expect(body).toContain("tagOfSubscription(");
  expect(body).not.toMatch(/tagLinks\s*\.find\(/);

  const money = (await load("assistantMoneyData")) as unknown as { tagOf(id: string, data: unknown): Tag | null };
  const tagsMod = (await load("subscriptionTags")) as unknown as {
    tagOfSubscription(id: string, tags: Tag[], links: Link[]): Tag | null;
  };
  const data = { subscriptions: [], tags, tagLinks: links };
  for (const [id, expected] of [["s1", streaming], ["s3", entertainment], ["unknown", null]] as const) {
    expect(money.tagOf(id, data)).toEqual(expected);
    expect(tagsMod.tagOfSubscription(id, tags, links)).toEqual(expected);
  }
});
