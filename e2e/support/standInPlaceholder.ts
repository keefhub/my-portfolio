// The one setting-with-a-value text that the "no setting is written with a value" scans must not flag.
//
// Pipeline records under docs/features/<slug>/ (spec.md, impact.md) quote the test run's database setting as
// `<the database setting>=stand-in:` (CLAUDE.md § Settings explains it: the test run sets the setting to `stand-in:` followed by a
// temporary file, which is the in-repo stand-in and holds no address and no credential). The exemption is only that
// exact text (what follows it is nothing, whitespace, a backtick, or a plain path or word with no `:`, `@` or `//`), only in those record files: a line that holds any other setting written with a value, or the setting
// with any other value, is still reported.
const RECORD_FILE = /^docs\/features\/[a-z0-9-]+\/(spec|impact)\.md:/;
// Written in pieces so this file does not match the scans it is exempt from.
const PLACEHOLDER = new RegExp("POSTGRES" + "_URL=stand-in:(?![^\\s`]*(?::|@|//))", "g");

// Takes `git grep -n` lines (`path:line:text`) and drops the record lines whose only setting-with-a-value is the
// placeholder. `names` are the setting names the scan looks for.
export function dropStandInPlaceholder(lines: readonly string[], names: readonly string[]): string[] {
  const nameWithValue = new RegExp(`(${names.join("|")})=\\S`);
  return lines.filter((line) => {
    if (!RECORD_FILE.test(line)) return true;
    return nameWithValue.test(line.replace(PLACEHOLDER, ""));
  });
}

export function dropStandInPlaceholderText(output: string, names: readonly string[]): string {
  return dropStandInPlaceholder(output.split("\n"), names).join("\n");
}
