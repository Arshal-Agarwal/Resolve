# Resolve dashboards

Extract this folder beside resolve-web/ in your Resolve checkout. Open the whole repository in VS Code. In GitHub Copilot Agent mode paste the following single prompt.

> Read resolve-dashboards/COPILOT.md and execute the complete integration in this repository. Use the supplied frontend code and installer, preserve my existing changes, test all three dashboards, fix integration issues and report the results.

The kit targets commit 0f35289. It uses the existing React, TanStack, Tailwind, Lucide and Radix dependencies. The source folder here is a template. After installation edit the copies under resolve-web/src. Keep the kit outside resolve-web/src. The installed app does not import the kit.

## What ships

- /admin shows loaded organization, user, team and role records, case distribution, review counts, search, filters, pagination and details. Management links open the existing Resolve screens. Counts reflect loaded data, which may be paginated or scoped.
- /soc queries the authenticated audit API. Search by text, actor, resource and relative time. Sort and page through results. Inspect event metadata and open authorized cases. Raw details are excluded. Auto-refresh is optional for the first page and pauses during inspection. An analyst can see only events tied to accessible cases. Existing server authorization remains essential.
- /health reads downstream readiness from API Composition. It supports filtering, grid and list views, refresh intervals and the last 24 successful snapshots in page memory. The aggregator does not report itself in the downstream list. No durable history, latency, infrastructure metrics or alerts are generated.

## Installer

From the repo root run node resolve-dashboards/install.mjs --check for a dry run. Without --check it copies the feature and route files and inserts sidebar navigation into Shell.tsx. It stops on conflicting template targets or an unfamiliar sidebar anchor. Review the diff before committing. Run the frontend build to generate route registrations. No backend policy, secrets or dependency files are modified by the installer.

The health page uses a platform-admin UI guard. The existing API checks DASHBOARD_READ independently. Hiding a page does not restrict API access. Review server policy before deployment. Live access depends on your running services, assigned roles and organization data.
