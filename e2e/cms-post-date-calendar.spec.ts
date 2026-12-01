import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "default" });
test.setTimeout(150000);

const CALENDAR_FILE = path.join(process.cwd(), "src/lib/admin/calendar.ts");

// Loaded at run time so a missing module fails the test, not the whole file.
async function loadCalendar() {
  return await import("../src/lib/admin/calendar");
}
async function loadBlogPosts() {
  return await import("../src/lib/admin/blogposts");
}

const PROBES = ["2026-05-15", "2024-02-29", "2026-02-29", "2026-02-30", "2026-13-01", "0999-01-01", "2026-5-15", " 2026-05-15", "15 May 2026", ""];

test("E2E-01: the calendar works in UTC whatever the machine zone, with the stated day, month and grid rules", async () => {
  const oldTz = process.env.TZ;
  try {
    const cal = await loadCalendar();
    for (const tz of ["Pacific/Tongatapu", "Pacific/Pago_Pago", "UTC"]) {
      process.env.TZ = tz;
      expect([
        cal.todayUtc(new Date("2026-11-30T22:00:00Z")),
        cal.todayUtc(new Date("2026-12-01T00:30:00Z")),
        cal.todayUtc(new Date("2026-02-28T23:59:59.999Z")),
      ], tz).toEqual(["2026-11-30", "2026-12-01", "2026-02-28"]);
    }

    expect(cal.formatDay("2026-06-20")).toBe("20 Jun 2026");
    expect(cal.formatDay("2026-05-05")).toBe("5 May 2026");
    expect(cal.formatDay("2026-12-01")).toBe("1 Dec 2026");
    expect(cal.formatDay("2026-02-30")).toBe("");
    expect(cal.formatDay("not-a-date")).toBe("");
    expect(cal.formatDay("")).toBe("");
    expect(cal.monthTitle("2026-11-30")).toBe("Nov 2026");
    expect(cal.monthTitle("2027-12-31")).toBe("Dec 2027");
    expect(cal.monthTitle("x")).toBe("");

    for (const text of ["2026-05-15", "2024-02-29"]) expect(cal.isDayText(text), text).toBe(true);
    for (const text of ["2026-02-29", "2026-02-30", "2026-13-01", "0999-01-01", "2026-5-15", " 2026-05-15", "15 May 2026", ""]) {
      expect(cal.isDayText(text), JSON.stringify(text)).toBe(false);
    }

    expect(cal.shiftDay("2026-05-15", 7)).toBe("2026-05-22");
    expect(cal.shiftDay("2026-05-31", 1)).toBe("2026-06-01");
    expect(cal.shiftDay("2026-01-01", -1)).toBe("2025-12-31");
    expect(cal.shiftDay("2024-02-28", 1)).toBe("2024-02-29");
    expect(cal.shiftDay("2023-02-28", 1)).toBe("2023-03-01");
    expect(cal.shiftDay("9999-12-31", 1)).toBe("9999-12-31");
    expect(cal.shiftDay("1000-01-01", -1)).toBe("1000-01-01");
    expect(cal.shiftDay("bad", 1)).toBe("bad");

    expect(cal.shiftMonth("2027-12-31", -1)).toBe("2027-11-30");
    expect(cal.shiftMonth("2026-01-31", 1)).toBe("2026-02-28");
    expect(cal.shiftMonth("2024-01-31", 1)).toBe("2024-02-29");
    expect(cal.shiftMonth("2026-12-15", 1)).toBe("2027-01-15");
    expect(cal.shiftMonth("2026-01-15", -1)).toBe("2025-12-15");
    expect(cal.shiftMonth("2027-12-31", -13)).toBe("2026-11-30");
    expect(cal.shiftMonth("9999-12-15", 1)).toBe("9999-12-15");

    expect(cal.shiftYear("2024-02-29", 1)).toBe("2025-02-28");
    expect(cal.shiftYear("2027-11-30", -1)).toBe("2026-11-30");

    const nov = cal.monthCells("2026-11-15");
    expect(nov).toHaveLength(42);
    expect(nov[0]).toBe("2026-10-26");
    expect(nov[35]).toBe("2026-11-30");
    expect(nov[36]).toBe("2026-12-01");
    expect(nov[41]).toBe("2026-12-06");
    const jun = cal.monthCells("2026-06-10");
    expect(jun[0]).toBe("2026-06-01");
    expect(jun[41]).toBe("2026-07-12");
    const feb = cal.monthCells("2026-02-10");
    expect(feb[0]).toBe("2026-01-26");
    expect(feb[41]).toBe("2026-03-08");
    const leap = cal.monthCells("2024-02-10");
    expect(leap[0]).toBe("2024-01-29");
    expect(leap[41]).toBe("2024-03-10");

    expect(cal.WEEKDAYS_MONDAY_FIRST).toEqual(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]);
    expect(cal.MONTH_NAMES_SHORT).toHaveLength(12);
    expect(cal.MONTH_NAMES_SHORT[0]).toBe("Jan");
    expect(cal.MONTH_NAMES_SHORT[11]).toBe("Dec");

    const source = fs.readFileSync(CALENDAR_FILE, "utf8");
    expect(source.split("\n").filter((line) => line.startsWith("import"))).toEqual([]);
    expect(source).not.toContain("Date.now(");
    expect(source).not.toContain("toLocale");
    expect(source).not.toMatch(/\.get(FullYear|Month|Date|Day|Hours|Minutes)\(/);
  } finally {
    if (oldTz === undefined) delete process.env.TZ;
    else process.env.TZ = oldTz;
  }
});

test("E2E-02: a new post starts on today in UTC and one date rule serves the calendar and the editor", async () => {
  const oldTz = process.env.TZ;
  try {
    process.env.TZ = "Pacific/Tongatapu";
    const posts = await loadBlogPosts();
    const cal = await loadCalendar();

    expect(posts.newBlogPost(new Date("2026-11-30T22:00:00Z"))).toEqual({
      title: "",
      excerpt: "",
      date: "2026-11-30",
      slug: "",
      tags: "",
      coverImage: "",
      coverAlt: "",
      body: "",
      featured: false,
      status: "Draft",
    });
    expect(posts.emptyBlogPost().date).toBe("");
    expect(posts.newBlogPost().date).toBe(cal.todayUtc());
    expect(posts.newBlogPost().date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const fallback = posts.blogPostFromData("x", "some-slug");
    expect(fallback.date).toBe("");
    expect(fallback.slug).toBe("some-slug");

    for (const text of PROBES.slice(0, 9)) {
      expect(posts.isRealDate(text), JSON.stringify(text)).toBe(cal.isDayText(text));
    }

    const good = posts.checkBlogPost({ ...posts.newBlogPost(), title: "T", excerpt: "E", slug: "s", body: "B" });
    expect(good.ok).toBe(true);
    const bad = posts.checkBlogPost({ ...posts.newBlogPost(), title: "T", excerpt: "E", slug: "s", body: "B", date: "2026-02-30" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.date).toBe("Enter a date as YYYY-MM-DD that is a real day");
      expect(bad.errors.date).toBe(posts.BLOG_MESSAGES.dateInvalid);
    }
  } finally {
    if (oldTz === undefined) delete process.env.TZ;
    else process.env.TZ = oldTz;
  }
});
