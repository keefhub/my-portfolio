// What the client stores' errors mean, in a form that needs none of the store classes. A browser-safe module with no
// imports, so the approve core (loaded by plain Node in the specs) can read it by a relative path.
//   gone: the record is not there any more (the route answered 404); conflict: the new record collides with a stored one (409).

export type StoreErrorCode = "gone" | "conflict";

const CODES = {
  NoteGoneError: "gone",
  SubscriptionGone: "gone",
  ListNotFoundError: "gone",
  ListConflictError: "conflict",
} satisfies Record<string, StoreErrorCode>;

// The names of the store errors; the constructor takes exactly these.
type StoreErrorName = keyof typeof CODES;

function isStoreErrorName(name: string): name is StoreErrorName {
  return Object.hasOwn(CODES, name);
}

// The base of the store error classes: it sets the name and the code together, so a class cannot have one without the other.
export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(name: StoreErrorName, message: string) {
    super(message);
    this.name = name;
    this.code = CODES[name];
  }
}

// The code of an error: its own `code`, else (for an error built without the class, as the specs' stand-ins are) the code of
// the store error name it carries (the by-name fallback stays: the locked specs build their stand-in errors by name only).
// Null for any other error.
export function storeErrorCode(error: unknown): StoreErrorCode | null {
  if (!(error instanceof Error)) return null;
  const own: unknown = Reflect.get(error, "code");
  if (own === "gone" || own === "conflict") return own;
  return isStoreErrorName(error.name) ? CODES[error.name] : null;
}
