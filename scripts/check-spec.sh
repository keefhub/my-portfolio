#!/usr/bin/env bash
# Spec lint: the mechanical part of the /spec-this review, run before the packet is frozen.
#
# usage:
#   npm run check:spec -- <slug>        (or: bash scripts/check-spec.sh <slug>)
#
# Reads docs/features/<slug>/spec.md and checks, with no model involved:
#   S8-SHAPE  Section 8 exists and holds at least one "### Step N" block
#   TS        every TS- id of Section 2.2 is in exactly one Step's Satisfies; no Step cites an unknown TS-
#   E2E       every e2e E2E- row of Section 4 is written by exactly one Step (the id appears on a test
#             file's line under Files, or in a Change bullet that starts with a test file path); every
#             row that is not removed is run by some Verify: cited by id (ranges and "E2E-0[1-7]" are
#             expanded), or run as a whole test file, or covered by npm run test:e2e
#   PHASE     every Step sits in a "## Phase" with a **Delivers:** line; every TS- id and e2e E2E- id is
#             delivered by exactly one phase. A spec with no phase headings and no Risk line is a legacy
#             spec (one implicit phase): reported as a warning, not a failure
#   FILES     a warning for a Step of more than six non-test files (tests/**, *.test.*, *.spec.* do not count)
#   WORDS     none of "choose / decide / or similar / as appropriate / TBD" in Section 8 (fails);
#             "either" is a warning (fenced code and `inline code` are not read)
#   PATHS     every `change` path exists (git ls-files, or was added by an earlier Step) and every `add`
#             path is free. Skipped once the feature has implementation commits (feat|fix|refactor|chore
#             (<slug>), or "docs(<slug>): mark implementation complete"): its paths are history.
#             CHECK_SPEC_FORCE_PATHS=1 runs it anyway
#   MANIFEST  every bullet under a Step's Files is "- add|change|delete|remove `<one path>`": the gate reads only the first path
#             of a line, so a second path, a missing verb or a "a.ts, b.ts" list fails. Once Steps are committed
#             (feat(<slug>): step N) only the Steps still to be built are read
#   IMPACT    every path impact.md classes `add`, `change`, `delete` or `remove` is in some Step's Files. Thin spec, before
#             the build only; docs/ paths are not read
#   OLDER-TESTS the older tests the change can break are found once, here (impact.md "## Older tests"). Thin spec, before the
#             build only. Fails when a Step changes a screen (src/app/**/*.tsx) and the section is missing or empty, and
#             when an older e2e file still holds a text the section says is replaced (- replaces "<text>") and is neither in a
#             Step's Files nor named there as unaffected (- unaffected `e2e/<file>` — <reason>). Warns, per source file a Step
#             changes, with the older e2e files that name it and are in neither place
#   VERIFY-SERIAL a Verify command that runs several e2e spec files passes --workers=1
#   DESIGN    when a goal's design (docs/requirements/*-design.md) names the slice under `## Slices`, every non-test
#             `add` path of the spec's Steps is listed under that slice's `Adds:`; SKIP when no design names the slice
#   NARROWS   `factory decisions <slug> --check` (docs/factory/decisions.md): PASS with the count of tagged narrowing decisions; FAIL per
#             malformed `[auto: narrows ...]` tag; WARN per tag that narrows the definition of done (§6; the build then stops for the owner)
#   STEP      every Step has a Risk line (high or low), a Verify and a Stop-if (and, in a thin spec, a Tests line)
#
# A thin spec (docs/factory/overhaul.md, Phase 1; .claude/skills/spec-this/references/output-template.md) has five
# parts: "## 1. Scenarios", "## 2. Decisions", "## 3. Contract", "## 4. Test rows", "## 8. Steps". It is told apart
# by any of the first four headings. For it TS and PHASE are not run (it has no TS- ids and no phases), a Step writes
# the rows its Tests line names, and these run instead:
#   SHAPE     all five parts are there
#   BUDGET    the spec's words: a warning above 5,000, a failure above 7,500
#   SCENARIOS every row of the Scenarios table names at least one E2E- id, and every id it names is a test row
#   COPIED    no Step copies a test row: no "| E2E-NN |" table line in a Step, and no Start, Action or Expected cell of
#             25 characters or more repeated word for word in a Step (the Steps name rows; the rows are the one copy)
#   DECISIONS every Decision bullet carries a tag ([auto...] or [human...]); a warning
#
# Output: one "PASS|FAIL|WARN|SKIP <id> <detail>" line per finding, then a last line
#   SPEC-LINT: PASS|FAIL (<n> failure(s), <m> warning(s))
# Exit status: 0 on PASS, 1 on FAIL, 2 on a usage error.
#
# env:
#   CHECK_SPEC_FORCE_PATHS=1   run the PATHS check even for a feature that has feat(<slug>) commits

set -uo pipefail

slug="${1:-}"
if [[ ! "$slug" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "usage: check-spec.sh <feature-slug>" >&2
  exit 2
fi

# The conveyor's CLI, found next to this script (the DESIGN rule asks it; it works on the repository it is run in).
factory_here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
factory_tsx="$factory_here/../node_modules/tsx/dist/cli.mjs"
factory_cli="$factory_here/factory/cli.ts"

cd "$(git rev-parse --show-toplevel)" || exit 2
spec="docs/features/$slug/spec.md"
[ -f "$spec" ] || { echo "no $spec" >&2; exit 2; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fails=0
warns=0
pass() { echo "PASS $1 $2"; }
fail() { echo "FAIL $1 $2"; fails=$((fails + 1)); }
warn() { echo "WARN $1 $2"; warns=$((warns + 1)); }
skip() { echo "SKIP $1 $2"; }

# ---- split the spec ---------------------------------------------------------------------------
# Section 8 runs from "## 8." to the next "## " heading that is not a "## Phase" heading.
awk '
  /^## 8[. ]/ { on = 1; next }
  on && /^## / && !/^## Phase/ { exit }
  on { print }
' "$spec" > "$tmp/s8.md"
# Everything before Section 8 (definitions of TS- and E2E- ids).
awk '/^## 8[. ]/ { exit } { print }' "$spec" > "$tmp/pre8.md"

if ! grep -q '^### Step [0-9]' "$tmp/s8.md"; then
  if grep -q -i 'implementation order' "$spec" && ! grep -q '^## 8[. ]' "$spec"; then
    skip S8-SHAPE "thin-feature note: no Section 8 to lint"
    echo "SPEC-LINT: PASS (0 failure(s), 0 warning(s))"
    exit 0
  fi
  fail S8-SHAPE "no '### Step N' block found in Section 8"
  echo "SPEC-LINT: FAIL ($fails failure(s), $warns warning(s))"
  exit 1
fi

# ---- the thin spec: five parts ------------------------------------------------------------------
thin=0
grep -qE '^## (1\. Scenarios|2\. Decisions|3\. Contract|4\. Test rows)' "$spec" && thin=1
section_of() { awk -v h="$1" 'index($0, h) == 1 { on = 1; next } on && /^## / { exit } on { print }' "$spec"; }
if [ "$thin" -eq 1 ]; then
  missing=""
  for h in "## 1. Scenarios" "## 2. Decisions" "## 3. Contract" "## 4. Test rows" "## 8. Steps"; do
    grep -qF -x -- "$h" "$spec" || missing="$missing, '$h'"
  done
  if [ -n "$missing" ]; then fail SHAPE "thin spec lacks ${missing#, }"; else pass SHAPE "thin spec: Scenarios, Decisions, Contract, Test rows, Steps"; fi
  words="$(wc -w < "$spec" | tr -d ' ')"
  if [ "$words" -gt 7500 ]; then fail BUDGET "$words words (fails above 7,500; a slice's spec is about 5,000)"
  elif [ "$words" -gt 5000 ]; then warn BUDGET "$words words (warns above 5,000)"
  else pass BUDGET "$words words (warns above 5,000, fails above 7,500)"; fi
fi

# Annotate every Section 8 line: step <TAB> phase <TAB> field <TAB> text.
# step 0 = before the first Step of a phase; field is the lower-cased bullet label ("satisfies",
# "depends-on", "files", "reuse", "change", "verify", "stop-if", "risk") or "delivers".
awk '
  BEGIN { step = 0; phase = ""; field = "" }
  /^## Phase/ {
    split($0, a, " "); phase = a[3]; step = 0; field = ""
    printf "%s\t%s\t%s\t%s\n", step, phase, field, $0; next
  }
  /^### Step [0-9]+/ {
    match($0, /[0-9]+/); step = substr($0, RSTART, RLENGTH) + 0; field = "head"
    printf "%s\t%s\t%s\t%s\n", step, phase, field, $0; next
  }
  /^- \*\*[^*:]+:\*\*/ {
    f = $0; sub(/^- \*\*/, "", f); sub(/:\*\*.*/, "", f); f = tolower(f); gsub(/ /, "-", f); field = f
  }
  /^\*\*Delivers:\*\*/ { field = "delivers" }
  { printf "%s\t%s\t%s\t%s\n", step, phase, field, $0 }
' "$tmp/s8.md" > "$tmp/ann.tsv"

steps="$(awk -F'\t' '$1 > 0 && !seen[$1]++ { print $1 }' "$tmp/ann.tsv")"
nsteps="$(echo "$steps" | grep -c .)"
pass S8-SHAPE "$nsteps Step block(s) in Section 8"

# text of one field of one step (with its continuation lines)
field_of() { awk -F'\t' -v s="$1" -v f="$2" '$1 == s && $3 == f { sub(/^[^\t]*\t[^\t]*\t[^\t]*\t/, ""); print }' "$tmp/ann.tsv"; }
has_field() { awk -F'\t' -v s="$1" -v f="$2" '$1 == s && $3 == f { found = 1 } END { exit !found }' "$tmp/ann.tsv"; }
phase_of() { awk -F'\t' -v s="$1" '$1 == s { print $2; exit }' "$tmp/ann.tsv"; }

is_test() { [[ "$1" =~ (^|/)tests/ ]] || [[ "$1" =~ \.(test|spec)\.[cm]?[jt]sx?$ ]]; }

# Expand every E2E- id in the text on stdin, one per line: plain ids, ranges ("E2E-01 to E2E-06",
# "E2E-01–E2E-06") and a bracket class inside a -t/-g regex ("E2E-0[1-7]").
expand_ids() {
  awk '
    function emit(a, b,    w, i, t) {
      w = length(a); a += 0; b += 0
      for (i = a; i <= b; i++) { t = i ""; while (length(t) < w) t = "0" t; print "E2E-" t }
    }
    {
      s = $0
      while (match(s, /E2E-[0-9]+[^A-Za-z0-9]*(to|–|—)[^A-Za-z0-9]*E2E-[0-9]+/)) {
        r = substr(s, RSTART, RLENGTH); s = substr(s, 1, RSTART - 1) " " substr(s, RSTART + RLENGTH)
        first = r; sub(/^E2E-/, "", first); sub(/[^0-9].*/, "", first)
        last = r; sub(/.*E2E-/, "", last)
        emit(first, last)
      }
      while (match(s, /E2E-[0-9]*\[[0-9]-[0-9]\]/)) {
        r = substr(s, RSTART, RLENGTH); s = substr(s, 1, RSTART - 1) " " substr(s, RSTART + RLENGTH)
        pre = r; sub(/\[.*/, "", pre); sub(/^E2E-/, "", pre)
        lo = r; sub(/^[^\[]*\[/, "", lo); hi = lo; sub(/-.*/, "", lo); sub(/^[0-9]-/, "", hi); sub(/\].*/, "", hi)
        for (d = lo + 0; d <= hi + 0; d++) print "E2E-" pre d
      }
      while (match(s, /E2E-[0-9]+/)) {
        print substr(s, RSTART, RLENGTH); s = substr(s, 1, RSTART - 1) " " substr(s, RSTART + RLENGTH)
      }
    }
  ' | sort -u
}

# The text through which a Step writes tests: its test-file lines under Files, and the Change bullets
# that start with a test-file path. (A non-test bullet that mentions an id only refers to it.)
writer_text() {
  if [ "$thin" -eq 1 ]; then field_of "$1" tests; return; fi
  field_of "$1" files | grep -E '^[[:space:]]+-[[:space:]]+(add|change)[[:space:]]+`[^`]*(tests/|\.(test|spec)\.[cm]?[jt]sx?`)'
  field_of "$1" change | awk '
    function flush() { if (grp != "" && ok) print grp; grp = ""; ok = 0 }
    /^  - / {
      flush(); grp = $0
      p = $0; if (match(p, /`[^`]+`/)) { p = substr(p, RSTART + 1, RLENGTH - 2)
        if (p ~ /(^|\/)tests\// || p ~ /\.(test|spec)\.[cm]?[jt]sx?$/) ok = 1 }
      next
    }
    { grp = grp "\n" $0 }
    END { flush() }
  '
}

# Files of a step as "verb<TAB>path" lines
files_of() {
  field_of "$1" files | grep -E '^[[:space:]]+-[[:space:]]+(add|change|delete|remove)[[:space:]]' \
    | sed -E 's/^[[:space:]]+-[[:space:]]+(add|change|delete|remove)[[:space:]]+`?([^` ]+)`?.*/\1\t\2/'
}

# ---- TS ---------------------------------------------------------------------------------------
ts_defined=""
if [ "$thin" -eq 0 ]; then
ts_defined="$(grep -oE '^\| TS-[0-9]+ ' "$tmp/pre8.md" | grep -oE 'TS-[0-9]+' | sort -u)"
ts_bad=0
for ts in $ts_defined; do
  n=0
  for s in $steps; do
    field_of "$s" satisfies | grep -qE "\b$ts\b" && n=$((n + 1))
  done
  if [ "$n" -ne 1 ]; then fail TS "$ts is in $n Step(s)' Satisfies (want exactly 1)"; ts_bad=1; fi
done
for s in $steps; do
  for cited in $(field_of "$s" satisfies | grep -oE 'TS-[0-9]+' | sort -u); do
    echo "$ts_defined" | grep -qx "$cited" || { fail TS "Step $s cites $cited, which Section 2.2 does not define"; ts_bad=1; }
  done
done
[ -n "$ts_defined" ] || { warn TS "no '| TS-NN |' rows found before Section 8"; ts_bad=1; }
[ "$ts_bad" -eq 0 ] && pass TS "$(echo "$ts_defined" | grep -c .) TS- id(s), each in exactly one Step"
fi

# ---- E2E --------------------------------------------------------------------------------------
# Section 4 rows: | E2E-NN | AC | method | ...  (method e2e, e2e (P), compiler, manual, or — when removed)
awk '/^## 4[. ]/ { on = 1; next } on && /^## / { exit } on { print }' "$spec" > "$tmp/s4.md"
awk -F'|' '/^\| E2E-[0-9]+ / {
  id = $2; m = $4; gsub(/ /, "", id); gsub(/^ +| +$/, "", m); print id "\t" m
}' "$tmp/s4.md" > "$tmp/e2e-rows.tsv"
e2e_bad=0
if [ ! -s "$tmp/e2e-rows.tsv" ]; then
  warn E2E "no E2E- rows found in Section 4"
  e2e_bad=1
fi
e2e_ids_all="$(cut -f1 "$tmp/e2e-rows.tsv")"
e2e_ids_e2e="$(awk -F'\t' '$2 ~ /^e2e/ { print $1 }' "$tmp/e2e-rows.tsv")"

# Per Step: ids it writes (writer_text), ids its Verify cites, and what its Verify runs wholesale.
for s in $steps; do
  writer_text "$s" | expand_ids > "$tmp/writes-$s.txt"
  field_of "$s" verify | expand_ids > "$tmp/cites-$s.txt"
  # a Verify command that names one of the Step's own test files with no -t / -g filter runs every
  # row in that file; "npm run test:e2e" runs every row written so far
  : > "$tmp/runs-$s.txt"
  while IFS=$'\t' read -r verb path; do
    [ -n "$path" ] && is_test "$path" || continue
    if field_of "$s" verify | grep -F -- "$path" | grep -vE -- '(^|[[:space:]])-[tg][[:space:]]' | grep -qE 'playwright'; then
      cp "$tmp/writes-$s.txt" "$tmp/runs-$s.txt.new"; cat "$tmp/runs-$s.txt.new" >> "$tmp/runs-$s.txt"
    fi
  done < <(files_of "$s")
done
while IFS=$'\t' read -r id method; do
  [ -n "$id" ] || continue
  # removed rows ("—" or empty method) are neither written nor run
  case "$method" in ""|"—"|"-") continue ;; esac
  writers=""
  for s in $steps; do
    grep -qx "$id" "$tmp/writes-$s.txt" && writers="$writers $s"
  done
  nw="$(echo $writers | wc -w)"
  runs=0
  for s in $steps; do
    grep -qx "$id" "$tmp/cites-$s.txt" && runs=1
    grep -qx "$id" "$tmp/runs-$s.txt" && runs=1
    # full-suite command in a Step at or after the writer
    if field_of "$s" verify | grep -qE '`npm run (test|e2e)`'; then
      for w in $writers; do [ "$s" -ge "$w" ] && runs=1; done
    fi
  done
  case "$method" in
    e2e*)
      if [ "$nw" -ne 1 ]; then fail E2E "$id (e2e) is written by $nw Step(s)${writers:+ [$writers ]} (want exactly 1)"; e2e_bad=1; fi ;;
  esac
  if [ "$runs" -lt 1 ]; then fail E2E "$id ($method) is run by no Step's Verify"; e2e_bad=1; fi
done < "$tmp/e2e-rows.tsv"
for s in $steps; do
  for cited in $(cat "$tmp/cites-$s.txt"); do
    echo "$e2e_ids_all" | grep -qx "$cited" || warn E2E "Step $s Verify cites $cited, which Section 4 does not define (another feature's row?)"
  done
done
[ "$e2e_bad" -eq 0 ] && pass E2E "$(echo "$e2e_ids_all" | grep -c .) row(s): every e2e row written by one Step, every row run by a Verify"

# ---- VERIFY-SERIAL: several spec files in one Verify command run one worker at a time -----------------------------
# The e2e specs share one stand-in database and answer folder per run, so two files run in parallel overwrite each
# other's seeded data and fail at random (assistant-edits-profile, Decision 20).
serial_bad=0
for s in $steps; do
  while IFS= read -r line; do
    echo "$line" | grep -q 'playwright test' || continue
    n="$(echo "$line" | grep -oE 'e2e/[A-Za-z0-9._-]+\.spec\.ts' | sort -u | wc -l)"
    if [ "$n" -gt 1 ] && ! echo "$line" | grep -qE -- '--workers[= ]1([^0-9]|$)'; then
      fail VERIFY-SERIAL "Step $s Verify runs $n spec files without --workers=1: $(echo "$line" | sed -E 's/^[[:space:]]*-[[:space:]]*//' | cut -c1-160)"; serial_bad=1
    fi
  done < <(field_of "$s" verify)
done
[ "$serial_bad" -eq 0 ] && pass VERIFY-SERIAL "no Verify command runs several spec files in parallel"

# ---- PHASE ------------------------------------------------------------------------------------
if [ "$thin" -eq 0 ]; then
has_phases=0
grep -q '^## Phase' "$tmp/s8.md" && has_phases=1
any_risk=0
for s in $steps; do has_field "$s" risk && any_risk=1; done
phase_bad=0
if [ "$has_phases" -eq 0 ]; then
  if [ "$any_risk" -eq 1 ]; then
    fail PHASE "Steps carry Risk lines but Section 8 has no '## Phase' heading"
  else
    warn PHASE "legacy spec: no '## Phase' headings (treated as one phase by /do-this); Delivers not checked"
  fi
  phase_bad=1
else
  for s in $steps; do
    [ -n "$(phase_of "$s")" ] || { fail PHASE "Step $s is outside every '## Phase'"; phase_bad=1; }
  done
  phases="$(awk -F'\t' '$1 == 0 && $2 != "" && !seen[$2]++ { print $2 }' "$tmp/ann.tsv")"
  for p in $phases; do
    d="$(awk -F'\t' -v p="$p" '$1 == 0 && $2 == p && $3 == "delivers"' "$tmp/ann.tsv")"
    [ -n "$d" ] || { fail PHASE "Phase $p has no **Delivers:** line"; phase_bad=1; }
  done
  for id in $ts_defined $e2e_ids_e2e; do
    n=0
    for p in $phases; do
      awk -F'\t' -v p="$p" '$1 == 0 && $2 == p && $3 == "delivers"' "$tmp/ann.tsv" | grep -qE "\b$id\b" && n=$((n + 1))
    done
    [ "$n" -eq 1 ] || { fail PHASE "$id is delivered by $n phase(s) (want exactly 1)"; phase_bad=1; }
  done
fi
[ "$phase_bad" -eq 0 ] && pass PHASE "every Step in a phase with a Delivers line; every TS-/e2e id delivered once"
fi

# ---- SCENARIOS, COPIED, DECISIONS (thin spec only) ----------------------------------------------
if [ "$thin" -eq 1 ]; then
  scen_bad=0
  while IFS= read -r row; do
    name="$(echo "$row" | awk -F'|' '{ gsub(/^ +| +$/, "", $2); print $2 }')"
    ids="$(echo "$row" | awk -F'|' '{ print $3 }' | expand_ids)"
    if [ -z "$ids" ]; then fail SCENARIOS "scenario '$name' names no test row"; scen_bad=1; continue; fi
    for id in $ids; do
      echo "$e2e_ids_all" | grep -qx "$id" || { fail SCENARIOS "scenario '$name' names $id, which is not a test row"; scen_bad=1; }
    done
  done < <(section_of "## 1. Scenarios" | grep -E '^\|' | tail -n +2 | grep -vE '^\|[[:space:]:|-]+$')
  [ "$scen_bad" -eq 0 ] && pass SCENARIOS "every scenario names a test row"

  copied_bad=0
  while IFS=$'\t' read -r s text; do
    [ "$s" -gt 0 ] || continue
    if [[ "$text" =~ ^\|[[:space:]]*(E2E-[0-9]+) ]]; then fail COPIED "Step $s copies test row ${BASH_REMATCH[1]} as a table row"; copied_bad=1; fi
  done < <(awk -F'\t' '{ print $1 "\t" $4 }' "$tmp/ann.tsv")
  awk -F'|' '/^\| E2E-[0-9]+ / { id = $2; gsub(/ /, "", id); for (i = 5; i <= 7; i++) { c = $i; gsub(/^ +| +$/, "", c); if (length(c) >= 25) print id "\t" c } }' "$tmp/s4.md" > "$tmp/cells.tsv"
  while IFS=$'\t' read -r id cell; do
    [ -n "$cell" ] || continue
    for s in $(awk -F'\t' -v c="$cell" '$1 > 0 && index($4, c) && !/^\|/ { print $1 }' "$tmp/ann.tsv" | sort -un); do
      [[ "$(awk -F'\t' -v s="$s" -v c="$cell" '$1 == s && index($4, c) { print $4; exit }' "$tmp/ann.tsv")" =~ ^\| ]] && continue
      fail COPIED "Step $s repeats the text of test row $id: \"$(echo "$cell" | cut -c1-80)\""; copied_bad=1
    done
  done < "$tmp/cells.tsv"
  [ "$copied_bad" -eq 0 ] && pass COPIED "no Step copies a test row"

  dec_bad=0
  while IFS= read -r line; do
    echo "$line" | grep -qE '\[(auto|human)' || { warn DECISIONS "untagged decision: $(echo "$line" | cut -c1-120)"; dec_bad=1; }
  done < <(section_of "## 2. Decisions" | grep -E '^- ')
  [ "$dec_bad" -eq 0 ] && pass DECISIONS "every decision is tagged"
fi

# ---- FILES (size) -----------------------------------------------------------------------------
size_bad=0
for s in $steps; do
  n=0
  while IFS=$'\t' read -r verb path; do
    [ -n "$path" ] || continue
    is_test "$path" || n=$((n + 1))
  done < <(files_of "$s")
  [ "$n" -le 6 ] || { warn FILES "Step $s lists $n non-test files (more than six: split it only where a later part needs an earlier one finished)"; size_bad=1; }
done
[ "$size_bad" -eq 0 ] && pass FILES "no Step lists more than six non-test files"

# ---- WORDS ------------------------------------------------------------------------------------
# "either" is a warning, not a failure: in the real specs every hit is "either of two named things"
# ("must not log either argument"), not an open decision. The reader still checks each one.
awk '
  /^[[:space:]]*```/ { code = !code; next }
  code { next }
  {
    line = $0
    gsub(/`[^`]*`/, "", line)
    low = tolower(line)
    if (low ~ /(^|[^a-z])(choose|decide|or similar|as appropriate|tbd)([^a-z]|$)/) printf "F %d: %s\n", NR, $0
    else if (low ~ /(^|[^a-z])either([^a-z]|$)/) printf "W %d: %s\n", NR, $0
  }
' "$tmp/s8.md" > "$tmp/words.txt"
words_bad=0
while IFS= read -r l; do
  [ -n "$l" ] || continue
  kind="${l%% *}"; rest="${l#? }"
  text="Section 8 line ${rest%%:*}: $(echo "${rest#*: }" | cut -c1-160)"
  if [ "$kind" = F ]; then fail WORDS "$text"; words_bad=1; else warn WORDS "$text (\"either\": confirm it is not an open decision)"; fi
done < "$tmp/words.txt"
[ "$words_bad" -eq 0 ] && pass WORDS "no choose/decide/or similar/as appropriate/TBD in Section 8"

# ---- PATHS ------------------------------------------------------------------------------------
built=0
subjects="$(git log --format=%s)"
grep -qE "^(feat|fix|refactor|chore)\($slug\)|^docs\($slug\): mark implementation complete" <<< "$subjects" && built=1
if [ "$built" -eq 1 ] && [ "${CHECK_SPEC_FORCE_PATHS:-0}" != 1 ]; then
  skip PATHS "implementation commits for $slug exist: add/change paths are history (CHECK_SPEC_FORCE_PATHS=1 to run anyway)"
else
  path_bad=0
  : > "$tmp/added.txt"
  tracked() {
    case "$1" in
      *\**) git ls-files -- "$1" | grep -q . ;;
      *)    git ls-files -- ":(literal)$1" | grep -q . ;;
    esac
  }
  for s in $steps; do
    while IFS=$'\t' read -r verb path; do
      [ -n "$path" ] || continue
      case "$verb" in
        add)
          if tracked "$path" || grep -qxF "$path" "$tmp/added.txt"; then
            fail PATHS "Step $s adds $path, which already exists"; path_bad=1
          fi
          echo "$path" >> "$tmp/added.txt" ;;
        change|delete|remove)
          if ! tracked "$path" && ! grep -qxF "$path" "$tmp/added.txt"; then
            fail PATHS "Step $s ${verb}s $path, which does not exist and no earlier Step adds it"; path_bad=1
          fi ;;
      esac
    done < <(files_of "$s")
  done
  [ "$path_bad" -eq 0 ] && pass PATHS "every change path exists, every add path is free"
fi

# ---- MANIFEST: the gate reads one verb and one path per Files line (files_of here and in check-task.sh) -------------------
manifest_bad=0
path_re='[A-Za-z0-9_@./*-]*[A-Za-z0-9_*-]\.(tsx?|mts|cts|jsx?|mjs|cjs|css|sql|mdx?|json|sh|ya?ml|html|svg)'
for s in $steps; do
  grep -qE "^feat\($slug\): step $s([^0-9]|$)" <<< "$subjects" && continue # committed: its Files are history
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    shown="$(sed -E 's/^[[:space:]]*-?[[:space:]]*//' <<< "$line" | cut -c1-140)"
    if [[ "$line" =~ ^[[:space:]]+-[[:space:]]+(add|change|delete|remove)[[:space:]] ]]; then
      first="$(sed -E 's/^[[:space:]]+-[[:space:]]+[a-z]+[[:space:]]+`?([^` ]+)`?.*/\1/' <<< "$line")"
      rest="$(sed -E 's/^[[:space:]]+-[[:space:]]+[a-z]+[[:space:]]+`?[^` ]+`?//' <<< "$line")"
      if [[ "$first" == *[,{}]* ]] || grep -qE "\`$path_re\`" <<< "$rest" || grep -qE "^[[:space:]]*(,|and|\+)[[:space:]]*$path_re" <<< "$rest"; then
        fail MANIFEST "Step $s Files line names more than one path and the gate reads only the first; one path per line, remarks in Notes: $shown"; manifest_bad=1
      fi
    elif grep -qE "\`$path_re\`" <<< "$line"; then
      fail MANIFEST "Step $s Files line does not start with '- add|change|delete|remove', so the gate ignores it: $shown"; manifest_bad=1
    fi
  done < <(field_of "$s" files)
done
[ "$manifest_bad" -eq 0 ] && pass MANIFEST "every Files line is one verb and one path"

# ---- IMPACT and OLDER-TESTS: read once, before the build ------------------------------------------------------------------
impact="docs/features/$slug/impact.md"
if [ "$thin" -eq 0 ] || [ ! -f "$impact" ]; then
  skip IMPACT "no impact.md of a five-part spec to read"
elif [ "$built" -eq 1 ] && [ "${CHECK_SPEC_FORCE_PATHS:-0}" != 1 ]; then
  skip IMPACT "implementation commits for $slug exist (CHECK_SPEC_FORCE_PATHS=1 to run anyway)"
  skip OLDER-TESTS "implementation commits for $slug exist (CHECK_SPEC_FORCE_PATHS=1 to run anyway)"
else
  for s in $steps; do files_of "$s"; done > "$tmp/files.tsv"
  cut -f2 "$tmp/files.tsv" | sort -u > "$tmp/files.txt"

  impact_bad=0
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    grep -qxF -- "$path" "$tmp/files.txt" && continue
    fail IMPACT "$impact says $path changes, but no Step lists it under Files: add it to the Step that needs it, or class it read-only"; impact_bad=1
  done < <(awk -F'|' '
    /^\|/ { c = $3; gsub(/[ `]/, "", c)
      if (c ~ /^(add|change|delete|remove)$/) { n = split($2, a, "`"); for (i = 2; i <= n; i += 2) print a[i] } }
  ' "$impact" | grep -E "^$path_re$" | grep / | grep -vE '^docs/|\*' | sort -u)
  [ "$impact_bad" -eq 0 ] && pass IMPACT "every path impact.md says changes is in a Step's Files"

  older_bad=0
  awk '/^## Older tests[[:space:]]*$/ { on = 1; next } on && /^## / { exit } on { print }' "$impact" > "$tmp/older.md"
  grep -E '^[[:space:]]*- unaffected ' "$tmp/older.md" | grep -oE '`e2e/[^` ]+`' | tr -d '`' | sort -u > "$tmp/unaffected.txt"
  # The older e2e files on stdin that no Step may change and the section does not call unaffected.
  unlisted_tests() { sort -u | grep -vxF -f "$tmp/files.txt" | grep -vxF -f "$tmp/unaffected.txt" | grep -vxF -- "e2e/$slug.spec.ts" || true; }
  if grep -qE '^(change|delete|remove)'$'\t''src/app/.*\.tsx$' "$tmp/files.tsv" && ! grep -qE '^[[:space:]]*- (replaces "[^"]+"|unaffected `|none )' "$tmp/older.md"; then
    fail OLDER-TESTS "the Steps change a screen, but $impact has no '## Older tests' section with a '- replaces \"<text>\"', '- unaffected \`<file>\` — <reason>' or '- none — <reason>' line"; older_bad=1
  fi
  while IFS= read -r text; do
    [ -n "$text" ] || continue
    hits="$(git grep -lF -e "\"$text\"" -e "'$text'" -e "\`$text\`" -e "/$text/" -- 'e2e/*.ts' | unlisted_tests)"
    [ -n "$hits" ] || continue
    fail OLDER-TESTS "\"$text\" is replaced, but these older tests still read it and no Step may change them: $(paste -sd' ' <<< "$hits")"; older_bad=1
  done < <(sed -nE 's/^[[:space:]]*- replaces "([^"]+)".*/\1/p' "$tmp/older.md" | sort -u)
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    bare="${path#src/}"; bare="@/${bare%.*}"
    hits="$(git grep -lF -e "$path" -e "$bare\"" -e "$bare'" -- 'e2e/*.ts' | unlisted_tests)"
    [ -n "$hits" ] || continue
    warn OLDER-TESTS "$path is named by older tests no Step may change: $(paste -sd' ' <<< "$hits")"; older_bad=1
  done < <(awk -F'\t' '$1 != "add" && $2 ~ /^src\// { print $2 }' "$tmp/files.tsv" | sort -u)
  [ "$older_bad" -eq 0 ] || echo "     OLDER-TESTS: open each test named above; one the change breaks goes in the Step's Files, the others on an '- unaffected' line of $impact"
  [ "$older_bad" -eq 0 ] && pass OLDER-TESTS "every older test the change can break is in a Step's Files or called unaffected"
fi

# ---- DESIGN: a goal's design lists, per slice, every file the slice adds (docs/factory/design-stage.md) ------------------
# `factory design-adds <slug>` (the conveyor's one reader of a design) prints the design that names this slice, then that
# slice's `Adds:` paths. Every non-test `add` path of the spec's Steps must be among them. No design names the slice: SKIP.
design_out="$(node "$factory_tsx" "$factory_cli" design-adds "$slug" 2>/dev/null)"; design_rc=$?
if [ "$design_rc" -ne 0 ] || [ -z "$design_out" ]; then
  design_detail="$(grep '^FACTORY: ' <<< "$design_out" | tail -n1)"
  fail DESIGN "${design_detail:-design-adds printed nothing (are dependencies installed?)}"
else
  design_lines="$(grep -v '^FACTORY: ' <<< "$design_out")"
  design_file="$(head -n1 <<< "$design_lines")"
  if [ -z "$design_file" ]; then
    skip DESIGN "no design names $slug"
  else
    design_adds="$(tail -n +2 <<< "$design_lines")"
    design_bad=0
    for s in $steps; do
      while IFS=$'\t' read -r verb path; do
        [ "$verb" = add ] && [ -n "$path" ] || continue
        is_test "$path" && continue
        grep -qxF -- "$path" <<< "$design_adds" || { fail DESIGN "Step $s adds $path, which $design_file does not list under $slug's Adds"; design_bad=1; }
      done < <(files_of "$s")
    done
    [ "$design_bad" -eq 0 ] && pass DESIGN "every non-test add path is listed under $slug in $design_file"
  fi
fi

# ---- NARROWS: decisions that narrow what was asked are tagged, and never the definition of done (docs/factory/decisions.md) ----
# `factory decisions <slug> --check` prints this rule's own PASS/FAIL/WARN lines (the malformed and §6 rules live there only);
# they are printed as they are and counted. A §6 tag is a warning, not a failure: the stop is the owner's question.
narrows_out="$(node "$factory_tsx" "$factory_cli" decisions "$slug" --check 2>"$tmp/narrows.err")"
narrows_lines="$(grep -E '^(PASS|FAIL|WARN) NARROWS ' <<< "$narrows_out")"
if [ -z "$narrows_lines" ]; then
  narrows_err="$(grep -v '^[[:space:]]*$' "$tmp/narrows.err" | tail -n1)"
  fail NARROWS "factory decisions printed nothing (are dependencies installed?)${narrows_err:+: $narrows_err}"
else
  echo "$narrows_lines"
  fails=$((fails + $(grep -c '^FAIL ' <<< "$narrows_lines")))
  warns=$((warns + $(grep -c '^WARN ' <<< "$narrows_lines")))
fi

# ---- STEP (Risk, Verify, Stop-if) -------------------------------------------------------------
step_bad=0
for s in $steps; do
  if ! has_field "$s" risk; then
    fail STEP "Step $s has no '- **Risk:** high|low — <reason>' line"; step_bad=1
  else
    risk="$(field_of "$s" risk | head -n1 | sed -E 's/^- \*\*Risk:\*\*[[:space:]]*//')"
    case "$risk" in
      high*|low*) ;;
      *) fail STEP "Step $s Risk must start with high or low (got: ${risk:-empty})"; step_bad=1 ;;
    esac
    reason="$(echo "$risk" | sed -E 's/^(high|low)[[:space:]]*(—|--|-|:)?[[:space:]]*//')"
    [ -n "$reason" ] || warn STEP "Step $s Risk has no reason after high|low"
  fi
  has_field "$s" verify || { fail STEP "Step $s has no Verify"; step_bad=1; }
  has_field "$s" stop-if || { fail STEP "Step $s has no Stop-if"; step_bad=1; }
  [ "$thin" -eq 0 ] || has_field "$s" tests || { fail STEP "Step $s has no '- **Tests:** <E2E ids, or none>' line"; step_bad=1; }
done
[ "$step_bad" -eq 0 ] && pass STEP "every Step has Risk, Verify and Stop-if"

if [ "$fails" -eq 0 ]; then
  echo "SPEC-LINT: PASS ($fails failure(s), $warns warning(s))"
  exit 0
fi
echo "SPEC-LINT: FAIL ($fails failure(s), $warns warning(s))"
exit 1
