# Portfolio and blog

Keith Lim's portfolio and blog, at https://thegoldenpothos.xyz. It is built with Next.js (App Router), React, TypeScript, Tailwind CSS and Framer Motion. The public pages are static pages that read the published content from Supabase on the server and keep the last good copy. Sign-in with Auth.js and Google and the owner's admin panel run on the server, with the content stored in Supabase PostgreSQL and the uploaded images in Supabase Storage. The site is hosted on Vercel.

Content lives only in the database and is refreshed when the owner presses Publish: the profile, experience, tech stack, projects, certifications and blog posts are saved in the admin panel, and the repository holds no copy of them.

## Commands

- `npm run dev` starts the dev server.
- `npm run build` makes the production build.
- `npm run typecheck` checks the types.
- `npm run lint:new` runs the linter without the one known error.
- `npx playwright test e2e/<slug>.spec.ts` runs one feature's end-to-end spec against the built site (build first).

## Settings

The site reads twelve settings by name. The owner sets each in Vercel for Production and for SIT; none is in the repository.

- `AUTH_SECRET`
- `AUTH_GOOGLE_ID`
- `AUTH_GOOGLE_SECRET`
- `ADMIN_EMAIL`
- `POSTGRES_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DEEPINFRA_API_KEY`
- `ANTHROPIC_API_KEY`
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `CRON_SECRET`

One build flag sits beside them: `NEXT_PUBLIC_STAGING`, set to `true` in Vercel for SIT only, tells search engines not to index that site (`src/app/robots.ts` and `src/app/layout.tsx`). It is not a secret, it is read when the site is built, and it is never set for Production, which would then disappear from search results.

## Branches

`develop` is served at the SIT address and `master` is production. A pull request always targets `develop`.

## More

See [CLAUDE.md](CLAUDE.md) for the rules and conventions and [Reference.md](Reference.md) for the architecture.
