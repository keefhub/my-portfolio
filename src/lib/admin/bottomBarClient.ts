import { usableBar, type BarProblem } from "@/lib/admin/bottomBar";
import type { SectionId } from "@/lib/admin/sections";
import { readEnvelope, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { requestFailure } from "@/lib/admin/wire";

export class BottomBarRejected extends Rejected<BarProblem> {
  constructor(problem: BarProblem) {
    super(problem, "BottomBarRejected");
  }
}

export type BottomBarStore = {
  read(): Promise<SectionId[] | null>;
  save(sections: readonly SectionId[]): Promise<SectionId[]>;
};

const DEFAULT_URL = "/api/admin/bottom-bar/";

const PROBLEMS: readonly BarProblem[] = ["bar-empty", "bar-too-many", "invalid"];

function readList(value: unknown): SectionId[] {
  const list = usableBar(value);
  if (list === null) throw requestFailure();
  return list;
}

export function createHttpBottomBarStore(url: string = DEFAULT_URL): BottomBarStore {
  return {
    async read() {
      const reply = await request(url, "GET");
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "sections", (value) => (value === null ? null : readList(value)));
    },
    async save(sections) {
      const reply = await request(url, "PUT", { sections });
      if (reply.status === 400) {
        rejectIfRefused(reply, { 400: PROBLEMS }, (problem) => new BottomBarRejected(problem));
        throw requestFailure();
      }
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "sections", readList);
    },
  };
}
