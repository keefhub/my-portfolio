import type { TagNameProblem } from "@/lib/admin/taskTags";
import {
  SUBSCRIPTION_TAG_NAME_PROBLEMS,
  type SubscriptionTag,
  type SubscriptionTagLink,
} from "@/lib/admin/subscriptionTags";
import { readEnvelope, readList, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";
import { StoreError } from "@/lib/admin/storeErrors";

export class SubscriptionTagRejected extends Rejected<TagNameProblem> {
  constructor(problem: TagNameProblem) {
    super(problem, "SubscriptionTagRejected");
  }
}

export class SubscriptionTagGone extends StoreError {
  constructor() {
    super("SubscriptionGone", "SubscriptionTagGone");
    this.name = "SubscriptionTagGone";
  }
}

export class SubscriptionTagChoiceGone extends StoreError {
  readonly what: "subscription" | "tag";

  constructor(what: "subscription" | "tag") {
    super("SubscriptionGone", "SubscriptionTagChoiceGone");
    this.name = "SubscriptionTagChoiceGone";
    this.what = what;
  }
}

export type SubscriptionTagsStore = {
  list(): Promise<{ tags: SubscriptionTag[]; links: SubscriptionTagLink[] }>;
  add(name: string): Promise<SubscriptionTag>;
  rename(id: string, name: string): Promise<SubscriptionTag>;
  remove(id: string): Promise<void>;
  setForSubscription(subscriptionId: string, tagId: string | null): Promise<string | null>;
};

const DEFAULT_URL = "/api/admin/subscriptions/tags/";

function isGone(reply: { status: number; body: unknown }): boolean {
  return (
    reply.status === 404 && isObject(reply.body) && hasOnlyKeys(reply.body, ["error"]) && reply.body.error === "not-found"
  );
}

function readTag(value: unknown): SubscriptionTag {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name"])) throw requestFailure();
  const { id, name } = value;
  if (typeof id !== "string" || typeof name !== "string") throw requestFailure();
  return { id, name };
}

function readLink(value: unknown): SubscriptionTagLink {
  if (!isObject(value) || !hasOnlyKeys(value, ["subscriptionId", "tagId"])) throw requestFailure();
  const { subscriptionId, tagId } = value;
  if (typeof subscriptionId !== "string" || typeof tagId !== "string") throw requestFailure();
  return { subscriptionId, tagId };
}

const REFUSALS = {
  400: SUBSCRIPTION_TAG_NAME_PROBLEMS.filter((p) => p !== "duplicate"),
  409: ["duplicate"] as TagNameProblem[],
};

export function createHttpSubscriptionTagsStore(url: string = DEFAULT_URL): SubscriptionTagsStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["tags", "links"])) throw requestFailure();
      return { tags: readList(body.tags, readTag), links: readList(body.links, readLink) };
    },
    async add(name) {
      const reply = await request(url, "POST", { name });
      rejectIfRefused<TagNameProblem>(reply, REFUSALS, (p) => new SubscriptionTagRejected(p));
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "tag", readTag);
    },
    async rename(id, name) {
      const reply = await request(`${url}?id=${encodeURIComponent(id)}`, "PUT", { name });
      rejectIfRefused<TagNameProblem>(reply, REFUSALS, (p) => new SubscriptionTagRejected(p));
      if (isGone(reply)) throw new SubscriptionTagGone();
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "tag", readTag);
    },
    async remove(id) {
      const reply = await request(`${url}?id=${encodeURIComponent(id)}`, "DELETE");
      if (isGone(reply)) throw new SubscriptionTagGone();
      if (
        reply.status !== 200 ||
        !isObject(reply.body) ||
        !hasOnlyKeys(reply.body, ["deleted"]) ||
        reply.body.deleted !== true
      ) {
        throw requestFailure();
      }
    },
    async setForSubscription(subscriptionId, tagId) {
      const reply = await request(`${url}?subscriptionId=${encodeURIComponent(subscriptionId)}`, "PATCH", { tagId });
      if (reply.status === 404 && isObject(reply.body) && hasOnlyKeys(reply.body, ["error"])) {
        if (reply.body.error === "not-found") throw new SubscriptionTagChoiceGone("subscription");
        if (reply.body.error === "tag-not-found") throw new SubscriptionTagChoiceGone("tag");
      }
      if (reply.status !== 200 || !isObject(reply.body) || !hasOnlyKeys(reply.body, ["tagId"])) throw requestFailure();
      const saved = reply.body.tagId;
      if (saved !== null && typeof saved !== "string") throw requestFailure();
      return saved;
    },
  };
}
