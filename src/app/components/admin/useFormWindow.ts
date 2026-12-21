"use client";

import { useState } from "react";

/**
 * The two things a form window and its form share: the form's id (the window's Save button submits it) and
 * whether a field differs from its value when the window opened (the leave guard asks only then).
 *
 * A form that reports its own dirty state passes `onDirtyChange` to the form; a host that works the value out
 * from its own fields hands it in as `options.dirty`. The reported flag goes back to false whenever `open`
 * changes or `formId` changes (a new open, a close, another thing edited).
 */
export function useFormWindow(
  formId: string,
  options: { open?: boolean; dirty?: boolean } = {},
): { formId: string; dirty: boolean; onDirtyChange: (dirty: boolean) => void } {
  const open = options.open ?? true;
  const [reported, setReported] = useState(false);
  const [seen, setSeen] = useState({ formId, open });
  if (seen.formId !== formId || seen.open !== open) {
    setSeen({ formId, open });
    setReported(false);
  }
  return { formId, dirty: options.dirty ?? reported, onDirtyChange: setReported };
}
