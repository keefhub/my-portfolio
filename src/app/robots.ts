import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

// When NEXT_PUBLIC_STAGING is "true" (set only on the non-public SIT/staging
// deploy), disallow all crawling so staging is never indexed. Production leaves
// the var unset and stays fully crawlable.
const IS_STAGING = process.env.NEXT_PUBLIC_STAGING === "true";

export default function robots(): MetadataRoute.Robots {
  if (IS_STAGING) {
    return {
      rules: { userAgent: "*", disallow: "/" },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
