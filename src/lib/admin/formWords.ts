export type FormThing =
  | "task"
  | "column"
  | "tag"
  | "note"
  | "entry"
  | "post"
  | "subscription"
  | "income"
  | "amount"
  | "repayment"
  | "card"
  | "profile"
  | "sprint";

export const FORM_THINGS: Record<FormThing, string> = {
  task: "task",
  column: "column",
  tag: "tag",
  note: "note",
  entry: "entry",
  post: "post",
  subscription: "subscription",
  income: "income",
  amount: "amount",
  repayment: "repayment",
  card: "card",
  profile: "profile",
  sprint: "sprint",
};

export function saveLabel(thing: FormThing): string {
  return `Save ${FORM_THINGS[thing]}`;
}

export function addLabel(thing: FormThing): string {
  return `Add ${FORM_THINGS[thing]}`;
}

export const CANCEL_LABEL = "Cancel";
