# DevKofi Current State

## Current checkpoint: IDE-262 private Outreach CRM in Admin

- Admin → Outreach tab with these views: active, Needs attention, reusable contacts and call shortlist. It adds a company record with notes and an exact Gmail conversation (read-only), plus upvote, remove & block (company-level suppression) and reusable CSV/JSON exports. It uses prefixed `outreach_*` collections in the existing DevKofi database. `server/services/outreach/outreachSendGate.js` is the single pre-send suppression gate for the workflow.
- Verified on a disposable local MongoDB and synthetic Gmail fixtures only: backend 133/133, client 212/212, lint, build, deploy tests 28/28, Playwright 14/14 (desktop and mobile). Not run: Docker CI stages, live data, Gmail runtime access, runner wiring, migration and deployment. See `docs/outreach/IDE-262-outreach-crm.md`.

## Current checkpoint: IDE-254 About, Mentorship and public-site styling

- Removed decorative section dividers and card outlines across shared public-site styles, About, Mentorship, Blog, booking layout, header and footer; retained interactive control borders and focus indicators. Frontend suite 203/203, ESLint and production build passed. Owner visual review pending; not merged or deployed.

- About and Mentorship now use compact, responsive editorial heroes with the existing natural portrait asset. Mentorship booking and track links, curriculum, FAQ and homepage remain unchanged.
- Mentorship regression: 17 targeted HomeShowcase/About tests passed, ESLint and Vite production build passed. Desktop/mobile visual verification remains pending owner preview. No merge or deployment authorized.

## Current checkpoint: IDE-208 full-bleed homepage video hero

- Implemented on `claude/dazzling-cray-nq3ht0` (restarted from `main` `0386152` after IDE-205/PR #79 merged and deployed): the homepage hero is now the Cloudinary film alone, at full width and `100svh` minus the sticky header (73px desktop, 65px ≤1020px). No padding, border or radius. All hero copy, CTAs, captions and panels are removed visually. The `h1`, film summary and scene list stay as visually hidden text, and an icon-only pause/play button remains (WCAG 2.2.2).
- `object-fit: contain` on the film's own dark background (`#030703`). Wide desktop screens are nearly edge to edge; portrait phones show the 16:9 film centred between dark bands, because cover would crop the film's edge text.
- Verified locally: Vitest 198/198, ESLint, Vite build; Playwright on `vite preview` at 1920/1440/1280/768/390/360 px, iPhone 13 emulation, reduced motion and blocked video. Not merged or deployed.

## Current checkpoint: IDE-205 homepage video hero

- Implemented on `claude/dazzling-cray-nq3ht0` from `main` `a9b627c`: the homepage `PageHero` portrait/points layout is replaced by `client/src/Pages/Home/HomeVideoHero.jsx`, a native muted/looping/inline Cloudinary film (`devkofi/hero/devkofi-hero-final-60s`, asset_id `dc1aebce3463a2d888bd6201bafe1864`, 1280×720, 60 s, no audio) with an external pause/play control, reduced-motion no-autoplay, blocked-autoplay and load-failure static fallback, and a text equivalent. Heading, summary and Book/Work/Calendly CTAs preserved; shared `PageHero` untouched.
- Asset uploaded from the private Drive original via a signed Cloudinary upload (no Drive sharing changes); delivered bytes match the source sha256.
- Verified locally: client Vitest 198/198 (27 files), ESLint clean, Vite build OK; Playwright against `vite preview` at 360/390/768/1024/1440 widths, reduced motion and blocked video. Only console error is the pre-existing `/api/admin/auth/me` 500 (no backend in preview, also on `main`). Not merged, deployed or released.

## Current checkpoint: deploy preflight overlay label

- Production runs `15f984f` (`devkofi-*:release-15f984f0c4eb`) from the first `scripts/deploy.sh` cutover. Its containers record `compose.yaml,.deploy-state/candidate.yaml` as their Compose files, which the preflight rejected, so `deploy:check` and every later deploy failed with "unexpected Compose configuration".
- Implemented on `fix/deploy-preflight-overlay-label`: `scripts/deploy-compose-label.sh` accepts the base `compose.yaml`, the tracked candidate/rollback overlays (only when `.deploy-state/active.yaml` exists, so the existing live-image drift check still applies) and the single-file migration path; anything else is still rejected.
- Verified locally: `npm run test:deploy` (6 Node tests) passed; the real `deploy.sh --check` run in a scratch clone with stubbed Docker/curl failed on `15f984f` for the overlay label and, with the fix, passed for base/candidate/rollback labels and failed for an unknown overlay, image drift and a missing `active.yaml`; both live production labels classify as `overlay`. No production containers, data or deploy state changed.
- Not pushed, merged or deployed. Preflight runs before `deploy.sh` fetches, so the fix cannot deploy itself: after merge, fast-forward Beast's `main` (`git pull --ff-only`), then run `npm run deploy:check` (remaining end-to-end check), then `npm run deploy`.

## Current checkpoint: deployment Vitest repair

- Implemented on `fix/deploy-vitest-suite`, based on local `eec5b2a`, preserving the earlier production env-file metadata and sudo forwarding fixes.
- Current baseline reproduced 31 failures across 11 files (132 passing). Updated stale assertions to the current admin, booking, studio and SEO behavior; replaced tests for intentionally removed mentorship/settings pages with route-retirement checks; completed service mocks; resolved public fixtures through filesystem paths; included the public project-data fixture in `Dockerfile.verify`.
- Restored the missing `/work` retry action, with a focused failing test before the fix. No production configuration, credentials, dependencies, permissions, authentication behavior or deployment safeguards changed.
- Verified: complete local Vitest suite with two workers and Docker's Node 20 client-test stage both passed all 163 tests in 26 files; local and Docker lint passed; desktop/mobile keyboard retry and recovery passed against mocked API responses; diff reviewed. No tests skipped or disabled.
- Existing footer duplicate-key warnings remain unsuppressed. Browser checks did not validate external image delivery or production connectivity.
- Local commit authorized after repeat full-suite verification and diff review. Not pushed, merged, deployed or released. Full evidence and per-file causes: `docs/verification/deployment-vitest.md`.

## Current checkpoint: server-to-server blog reads

Baseline `main` commit: `2dd71fd1ee00fc49a4b07c41bbb459c961e82061`.

- Implemented on `feat/blog-via-ideahub-api`: DevKofi keeps `GET /api/blog` and `GET /api/blog/:slug`, but `blogController.js` now reads through a server-side IdeaHub API client instead of querying the `BlogPost` Mongoose model.
- `IDEAHUB_API_URL` is now required. The existing list/detail response shapes, pagination limits, article 404 response, and Cloudinary cover-image fallback are preserved.
- IdeaHub API is expected to own direct `blogposts` reads through public `GET /api/v1/blog-posts` and `GET /api/v1/blog-posts/:slug`, with published-only filtering. Other DevKofi MongoDB features remain unchanged.
- Verified by pull-request CI on implementation head `d714d526211fac46eb7e74021f1c6366c96888b0`: `npm ci` succeeded and all 89 backend tests passed across 9 suites. Client deploy, live verification, and Heroku backend deploy jobs were skipped.
- CI also reports existing dependency audit findings and the existing Jest forced-exit/open-handle warning; this implementation changes no dependencies.
- Not merged or deployed. `IDEAHUB_API_URL` has not been configured in Heroku under this scope. IdeaHub API must be deployed first and the production service-to-service connection re-verified before a future release.

## Current checkpoint: tool-contracts blog thumbnail fallback

Baseline `main` commit: `2f69b62b7ae7f57f575ab709e657314857626e81`.

- Implemented on `fix/production-ai-agents-thumbnail`: the public blog API supplies a Cloudinary cover-image fallback for `Production AI Agents Need Tool Contracts` when the stored `coverImageUrl` is missing. Existing posts with their own cover image are unchanged.
- Cloudinary asset confirmed: `https://res.cloudinary.com/dlsiabgiw/image/upload/v1789259864/devkofi/blog/production-ai-agents-need-tool-contracts.png` (1600×900 PNG).
- Focused server tests were added for both the blog-list and single-article API responses.
- Verified from connected-service evidence: Cloudinary reports the asset as public and available; GitHub compare shows only the intended controller, test, and current-state changes on the implementation branch; pull-request CI ran `npm test` in the `Validate backend` job successfully.
- Not run: client lint/build, browser, or live API verification. Pull-request deployment jobs were skipped.
- Not merged or deployed. Production behavior remains unchanged until the implementation branch is reviewed, merged, and separately deployed through the repository's normal release path.

## Historical checkpoint: shared IdeaHub publishing

This checkpoint records the earlier direct-shared-database design. It is superseded for blog reads by the server-to-server checkpoint above.

Baseline `main` commit: `d1cfda7363c10371841d897a860389e52ff555c8`.

- Implemented on `feat/shared-blog-publishing`: a read-only public blog API over the shared MongoDB `blogposts` collection, public `/blog` and `/blog/:slug` routes, Markdown article rendering, navigation, and article metadata/structured data.
- IdeaHub was the only writer in that MVP. Its `/generate-post` workflow inserted a validated document with `status: "published"`; DevKofi read the same database and exposed it immediately without a second approval or ingestion layer.
- Duplicate slugs failed instead of overwriting an existing article. No DevKofi admin publishing UI, draft state, webhook, queue, or cross-service HTTP call was part of that earlier architecture.
- Verified locally at that time: focused server and client tests, changed-file client lint, and the production client build. The repository-wide client lint still failed on pre-existing unrelated files.
- No live MongoDB write, merge, or deployment was authorized or claimed in that checkpoint.

## Current checkpoint: issue #38 project showcase

Baseline `main` commit: `8b6fb1efe3e4b5aee738a14336ac96ea9b1c59e3` (PR #39 is merged and supplies the approved Cloudinary Agent System cover).

- Implemented on `fix/38-responsive-project-showcase`: the approved Home/Work/Engineering Systems placement, 16:9 contained card images without hover zoom, responsive Cloudinary sources, and original-image/fallback error handling.
- Verified locally: 44 focused Vitest checks, changed-file lint, and production build. Full-suite/lint baseline failures and delivery-URL results are documented in `docs/verification/038-project-showcase.md`.
- Still unverified: real mobile/desktop layout, browser-selected `currentSrc`, high-DPR behavior, keyboard focus and screenshots. The cloud browser blocks the local preview URL; do not treat component tests as browser evidence.
- No merge or deployment of this follow-up is authorized or claimed. Issue #38 remains open pending verification and review.

The sections below are historical redesign notes. Their branch/release claims do not describe current `main`; the inspected baseline already includes the studio routes/catalog and PR #39. Legacy mentorship priorities are outside this ticket.

Evidence basis: repository files and GitHub branch evidence. Runtime behavior has not been executed from this ChatGPT GitHub workflow unless explicitly listed under Verified.

## Proposed

The existing README roadmap still contains legacy mentorship-platform outcomes. Those outcomes have not been removed or re-prioritized by this redesign branch and should be reconciled separately if DevKofi fully transitions away from the mentorship product model.

## Specified

The AI Engineering Studio redesign is specified by:

- `docs/AI_ENGINEERING_STUDIO_PRD.md`
- `docs/AI_ENGINEERING_STUDIO_SPEC.md`

## Planned

The approved execution plan is:

- `docs/AI_ENGINEERING_STUDIO_PLAN.md`

## In Progress

- Full public-site repositioning on branch `feat/ai-engineering-studio-redesign`.
- Draft-PR review and executable verification remain pending.

## Implemented

On `feat/ai-engineering-studio-redesign`, repository changes now implement the public AI Engineering Studio structure:

- target routes for Home, Services, Work, Engineering Systems, Products, About, and Book a Call;
- compatibility redirects from `/projects` to `/work` and `/templates` to `/engineering-systems`;
- founder-led AI engineering homepage and supporting page copy;
- centralized service and studio content modules;
- centralized semantic design tokens while preserving existing DevKofi green/lime branding;
- shared studio layout, CTA, project-card, split-section, and page-meta components;
- accessible left-side mobile navigation drawer behavior including focus management, Escape close, backdrop close, body scroll lock, and focus restoration;
- reusable project selectors for Work, Products, Engineering Systems, and homepage featured work;
- About and Footer messaging aligned to the AI engineering studio direction;
- selector/navigation regression tests added under `client/tests/studioSelectors.test.js`.

No server, authentication, dependency, lockfile, CI workflow, deployment, migration, or production-data changes are part of this branch.

## Verified

Repository-level review evidence:

- the implementation branch is based on the approved docs branch;
- GitHub compare shows only expected public-client, test, and this current-state documentation changes;
- no dependency or lockfile changes were introduced;
- no server/auth/deployment files were changed.

Not yet verified in an executable environment:

- `npm test`
- `npm run test:client`
- `npm --prefix client run lint`
- `npm --prefix client run build`
- desktop/mobile browser behavior
- console/network behavior

The existing GitHub workflow only deploys/builds on pushes to `main`/`master` or manual workflow dispatch, so it does not provide automatic feature-branch verification evidence.

## Released

Not released. No merge or deployment is authorized or claimed for the AI Engineering Studio redesign.

## Unresolved

- Project API records need deliberate classification (`aiEngineering`, `engineeringSystem`, `product`, `featured`, `displayOrder`) for the strongest curated Work/Systems/Products presentation; selector fallbacks currently preserve existing data compatibility.
- Exact flagship project records and screenshots should be reviewed in the live project dataset before release.
- Legacy mentorship-specific backend/admin capabilities remain in the repository and are intentionally outside this public-site redesign scope.
- Executable test/lint/build/browser verification remains required before merge.
