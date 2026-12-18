import { expect, test } from "@playwright/test";

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const sub = (id: string, name: string, day: number) => ({ id, name, price: 9.9, currency: "SGD", period: "monthly", day, month: null });

test("E2E-01: tagOf and subscriptionsOfTag read the loaded snapshot", async () => {
  const mod = (await load("assistantMoneyData")) as unknown as {
    tagOf(id: string, data: unknown): { id: string; name: string } | null;
    subscriptionsOfTag(id: string, data: unknown): { id: string; name: string }[];
  };
  const netflix = sub("s1", "Netflix", 14);
  const spotify = sub("s2", "Spotify", 3);
  const hulu = sub("s3", "Hulu", 8);
  const streaming = { id: "t1", name: "Streaming" };
  const entertainment = { id: "t2", name: "Entertainment" };
  const data = {
    subscriptions: [netflix, spotify, hulu],
    tags: [streaming, entertainment],
    tagLinks: [
      { subscriptionId: "s1", tagId: "t1" },
      { subscriptionId: "s2", tagId: "t1" },
      { subscriptionId: "s3", tagId: "t2" },
    ],
  };
  expect(mod.tagOf("s1", data)).toEqual(streaming);
  expect(mod.tagOf("s3", data)).toEqual(entertainment);
  expect(mod.tagOf("nope", data)).toBeNull();
  expect(mod.subscriptionsOfTag("t1", data)).toEqual([netflix, spotify]);
  expect(mod.subscriptionsOfTag("t2", data)).toEqual([hulu]);
  expect(mod.subscriptionsOfTag("nope", data)).toEqual([]);
});

test("E2E-02: chainResolvers runs in order and stops at the first message", async () => {
  const mod = (await load("assistantSectionKit")) as unknown as {
    chainResolvers(...r: unknown[]): (values: unknown, ctx: unknown) => Promise<unknown>;
  };
  const values = { kind: "values", values: { a: 1 } };
  const message = { kind: "message", message: { kind: "message", reason: "ask", text: "Which one?" } };
  const ctx = { stored: null, loaders: {} };
  const calls: string[] = [];
  const make = (name: string, answer: unknown) => async () => {
    calls.push(name);
    return answer;
  };

  const second = await mod.chainResolvers(make("a", values), make("b", message))({}, ctx);
  expect(second).toEqual(message);
  expect(calls).toEqual(["a", "b"]);

  calls.length = 0;
  const first = await mod.chainResolvers(make("c", message), make("d", values))({}, ctx);
  expect(first).toEqual(message);
  expect(calls).toEqual(["c"]);

  const single = await mod.chainResolvers(make("e", values))({}, ctx);
  expect(single).toEqual(values);
});
