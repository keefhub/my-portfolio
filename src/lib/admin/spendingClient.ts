import { CARD_PROBLEMS, type CardProblem, type SpendingCard } from "@/lib/admin/spending";
import { SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { readDeleteReply, readEnvelope, readList, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class SpendingCardRejected extends Rejected<CardProblem> {
  constructor(problem: CardProblem) {
    super(problem, "SpendingCardRejected");
  }
}

export class SpendingCardGone extends Error {
  constructor() {
    super("SpendingCardGone");
    this.name = "SpendingCardGone";
  }
}

export type SpendingStore = {
  list(): Promise<SpendingCard[]>;
  addCard(name: string, currency: string): Promise<SpendingCard>;
  renameCard(id: string, name: string): Promise<SpendingCard>;
  removeCard(id: string): Promise<void>;
};

export const SPENDING_AMOUNTS_URL = "/api/admin/subscriptions/spending/";

const DEFAULT_URL = "/api/admin/subscriptions/cards/";

function isGone(reply: { status: number; body: unknown }): boolean {
  return (
    reply.status === 404 && isObject(reply.body) && hasOnlyKeys(reply.body, ["error"]) && reply.body.error === "not-found"
  );
}

function readCard(value: unknown): SpendingCard {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name", "currency"])) throw requestFailure();
  const { id, name, currency } = value;
  if (typeof id !== "string" || typeof name !== "string") throw requestFailure();
  const code = SUBSCRIPTION_CURRENCIES.find((c) => c === currency);
  if (code === undefined) throw requestFailure();
  return { id, name, currency: code };
}

const REFUSALS = {
  400: CARD_PROBLEMS,
  409: ["duplicate"] as const,
};

export function createHttpSpendingStore(url: string = DEFAULT_URL): SpendingStore {
  const refuse = (p: CardProblem): Error => new SpendingCardRejected(p);
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["cards"])) throw requestFailure();
      return readList(body.cards, readCard);
    },
    async addCard(name, currency) {
      const reply = await request(url, "POST", { name, currency });
      rejectIfRefused<CardProblem>(reply, REFUSALS, refuse);
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "card", readCard);
    },
    async renameCard(id, name) {
      const reply = await request(`${url}?id=${encodeURIComponent(id)}`, "PUT", { name });
      rejectIfRefused<CardProblem>(reply, REFUSALS, refuse);
      if (isGone(reply)) throw new SpendingCardGone();
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "card", readCard);
    },
    async removeCard(id) {
      const reply = await request(`${url}?id=${encodeURIComponent(id)}`, "DELETE");
      if (isGone(reply)) throw new SpendingCardGone();
      readDeleteReply(reply.status, reply.body);
    },
  };
}
