import {
  CARD_PROBLEMS,
  SPENDING_ENTRY_PROBLEMS,
  type CardProblem,
  type SpendingAmount,
  type SpendingCard,
  type SpendingEntryProblem,
} from "@/lib/admin/spending";
import { OFFSET_PROBLEMS, type OffsetInput, type OffsetProblem, type SpendingOffset } from "@/lib/admin/spendingOffsets";
import { SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { readDeleteReply, readEnvelope, readList, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class SpendingCardRejected extends Rejected<CardProblem> {
  constructor(problem: CardProblem) {
    super(problem, "SpendingCardRejected");
  }
}

class Gone extends Error {
  constructor(name: string) {
    super(name);
    this.name = name;
  }
}

export class SpendingCardGone extends Gone {
  constructor() {
    super("SpendingCardGone");
  }
}

export class SpendingAmountRejected extends Rejected<SpendingEntryProblem | "invalid"> {
  constructor(problem: SpendingEntryProblem | "invalid") {
    super(problem, "SpendingAmountRejected");
  }
}

export class SpendingAmountCardGone extends Gone {
  constructor() {
    super("SpendingAmountCardGone");
  }
}

export class SpendingOffsetRejected extends Rejected<OffsetProblem | "invalid"> {
  constructor(problem: OffsetProblem | "invalid") {
    super(problem, "SpendingOffsetRejected");
  }
}

export class SpendingOffsetGone extends Gone {
  constructor() {
    super("SpendingOffsetGone");
  }
}

export class SpendingOffsetCardGone extends Gone {
  constructor() {
    super("SpendingOffsetCardGone");
  }
}

export type SpendingStore = {
  listOffsets(): Promise<SpendingOffset[]>;
  addOffset(input: OffsetInput): Promise<SpendingOffset>;
  changeOffset(id: string, input: OffsetInput): Promise<SpendingOffset>;
  removeOffset(id: string): Promise<void>;
  listAmounts(year: number): Promise<SpendingAmount[]>;
  saveAmount(entry: SpendingAmount): Promise<SpendingAmount>;
  list(): Promise<SpendingCard[]>;
  addCard(name: string, currency: string): Promise<SpendingCard>;
  renameCard(id: string, name: string): Promise<SpendingCard>;
  removeCard(id: string): Promise<void>;
};

export const SPENDING_OFFSETS_URL = "/api/admin/subscriptions/spending-offsets/";

export const SPENDING_AMOUNTS_URL = "/api/admin/subscriptions/spending/";

const DEFAULT_URL = "/api/admin/subscriptions/cards/";

function isNotFound(reply: { status: number; body: unknown }, code: string): boolean {
  return reply.status === 404 && isObject(reply.body) && hasOnlyKeys(reply.body, ["error"]) && reply.body.error === code;
}

function isGone(reply: { status: number; body: unknown }): boolean {
  return isNotFound(reply, "not-found");
}

function readCard(value: unknown): SpendingCard {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name", "currency"])) throw requestFailure();
  const { id, name, currency } = value;
  if (typeof id !== "string" || typeof name !== "string") throw requestFailure();
  const code = SUBSCRIPTION_CURRENCIES.find((c) => c === currency);
  if (code === undefined) throw requestFailure();
  return { id, name, currency: code };
}

function readAmount(value: unknown): SpendingAmount {
  if (!isObject(value) || !hasOnlyKeys(value, ["source", "month", "amount"])) throw requestFailure();
  const { source, month, amount } = value;
  if (typeof source !== "string" || typeof month !== "string") throw requestFailure();
  if (typeof amount !== "number" || !Number.isFinite(amount)) throw requestFailure();
  return { source, month, amount };
}

function readOffset(value: unknown): SpendingOffset {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "note", "amount", "source", "month"])) throw requestFailure();
  const { id, note, amount, source, month } = value;
  if (typeof id !== "string" || typeof note !== "string" || typeof source !== "string" || typeof month !== "string") {
    throw requestFailure();
  }
  if (typeof amount !== "number" || !Number.isFinite(amount)) throw requestFailure();
  return { id, note, amount, source, month };
}

const OFFSET_REFUSALS = {
  400: [...OFFSET_PROBLEMS, "invalid"] as readonly (OffsetProblem | "invalid")[],
};

const AMOUNT_REFUSALS = {
  400: [...SPENDING_ENTRY_PROBLEMS, "invalid"] as readonly (SpendingEntryProblem | "invalid")[],
};

const REFUSALS = {
  400: CARD_PROBLEMS,
  409: ["duplicate"] as const,
};

export function createHttpSpendingStore(
  url: string = DEFAULT_URL,
  amountsUrl: string = SPENDING_AMOUNTS_URL,
  offsetsUrl: string = SPENDING_OFFSETS_URL,
): SpendingStore {
  async function writeOffset(target: string, method: string, input: OffsetInput): Promise<SpendingOffset> {
    const reply = await request(target, method, {
      note: input.note,
      amount: input.amount,
      source: input.source,
      month: input.month,
    });
    rejectIfRefused<OffsetProblem | "invalid">(reply, OFFSET_REFUSALS, (p) => new SpendingOffsetRejected(p));
    if (isNotFound(reply, "card-not-found")) throw new SpendingOffsetCardGone();
    if (isGone(reply)) throw new SpendingOffsetGone();
    if (reply.status !== 200) throw requestFailure();
    return readEnvelope(reply.body, "offset", readOffset);
  }
  const refuse = (p: CardProblem): Error => new SpendingCardRejected(p);
  return {
    async listOffsets() {
      const { status, body } = await request(offsetsUrl, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["offsets"])) throw requestFailure();
      return readList(body.offsets, readOffset);
    },
    addOffset: (input) => writeOffset(offsetsUrl, "POST", input),
    changeOffset: (id, input) => writeOffset(`${offsetsUrl}?id=${encodeURIComponent(id)}`, "PUT", input),
    async removeOffset(id) {
      const reply = await request(`${offsetsUrl}?id=${encodeURIComponent(id)}`, "DELETE");
      if (isGone(reply)) throw new SpendingOffsetGone();
      readDeleteReply(reply.status, reply.body);
    },
    async listAmounts(year) {
      const { status, body } = await request(`${amountsUrl}?year=${encodeURIComponent(String(year))}`, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["amounts"])) throw requestFailure();
      return readList(body.amounts, readAmount);
    },
    async saveAmount(entry) {
      const reply = await request(amountsUrl, "PUT", {
        source: entry.source,
        month: entry.month,
        amount: entry.amount,
      });
      rejectIfRefused<SpendingEntryProblem | "invalid">(reply, AMOUNT_REFUSALS, (p) => new SpendingAmountRejected(p));
      if (isNotFound(reply, "card-not-found")) throw new SpendingAmountCardGone();
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "amount", readAmount);
    },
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
