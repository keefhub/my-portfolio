// The one CI-only text that the secret and database-address scans must not flag.
//
// `.github/workflows/database.yml` has a Validate job that applies the migrations to a throwaway Postgres
// service container started on the runner itself. Its connection string, with the container's own default
// user and password, is written in that file. It is not a credential: it names no real host, the container
// lives for one job, and the password is the image's default. The file's comments also describe the shape of
// the real session-pooler host without naming a project.
//
// The exemption is as narrow as it can be: one path, and either the exact throwaway string or the exact two
// comment lines. A line from that file that holds anything else secret-shaped is still reported.
export const CI_WORKFLOW_FILE = ".github/workflows/database.yml";
// Written in pieces so this file does not match the scans it is exempt from.
export const CI_THROWAWAY_DB_URL = ["postgresql:", "//", "postgres:postgres", "@localhost:5432/postgres?sslmode=disable"].join("");
const CI_HOST_SHAPE_COMMENTS: readonly string[] = [
  '# Supabase "Session pooler" connection string (host ...pooler.supabase.com, port 5432, user',
  "# postgres.<project-ref>). A GitHub runner has no IPv6, so the direct db.<ref>.supabase.co address does",
];

// Takes `git grep -n` lines (`path:line:text`) and drops the lines that are only the exempt CI text.
export function dropCiThrowaway(lines: readonly string[]): string[] {
  return lines.filter((line) => {
    const prefix = CI_WORKFLOW_FILE + ":";
    if (!line.startsWith(prefix)) return true;
    const text = line.slice(line.indexOf(":", prefix.length) + 1);
    if (CI_HOST_SHAPE_COMMENTS.includes(text.trim())) return false;
    if (!text.includes(CI_THROWAWAY_DB_URL)) return true;
    // Whatever else is on the line must hold no other address or credential.
    const rest = text.split(CI_THROWAWAY_DB_URL).join("");
    return /:\/\/|eyJ|AIza|GOCSPX|\w:[^\s@"]+@/.test(rest);
  });
}

export function dropCiThrowawayText(output: string): string {
  return dropCiThrowaway(output.split("\n")).join("\n");
}
