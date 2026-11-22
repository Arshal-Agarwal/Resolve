# Resolve Public Landing and Demo Access

## Overview

The public root page presents Resolve and its current operational capabilities.
The existing dashboard is available at `/app`; existing module paths (including
`/cases`, `/workflows`, `/users`, and `/demo/crud`) remain unchanged and are
protected by a frontend-only demonstration access gate.

The public feature descriptions are based on the implemented Resolve frontend
and its documentation: organization context, users and teams, roles and
permissions, cases, workflows, tasks, approvals, documents, and audit activity.
This landing page does not claim that every frontend module is backed by a
connected production service.

## Public landing page

Visit `/` to view the Resolve introduction, platform overview, module
capabilities, and footer. **Access Resolve** and **Access Console** open the
login portal. **Explore platform** scrolls to the platform overview.

## Login flow and demo credentials

Visit `/login` and use:

- **Username:** `admin@resolve.demo`
- **Password:** `Resolve@2026`

The login form validates both values locally, reports invalid credentials,
offers password visibility, and returns to a requested internal route after a
successful login. Otherwise it opens the dashboard at `/app`. The credentials
are centralized in `resolve-web/src/lib/demo-auth-config.ts`.

## Frontend-only authentication

`resolve-web/src/lib/demo-auth.tsx` provides the small client-side demo session.
There are no auth API calls, tokens, OAuth, or changes to backend services.
Authentication state is stored in `sessionStorage` and therefore survives
refresh/navigation in the current tab; closing that tab ends the session.

The root route gate keeps protected route content hidden while the browser
session is being checked. Unauthenticated visits redirect to `/login` with a
safe internal return path. `/` and `/login` remain public. Authenticated visits
to `/login` return to the requested internal route or `/app`.

## Protected routes and logout

The dashboard route is `/app`. All other existing application routes remain at
their existing paths and are protected, including the SQLite CRUD demo at
`/demo/crud`. The Dashboard navigation item points to `/app`.

Open the existing profile menu in the application header and choose **Log out**.
The frontend clears its demo session and returns to `/login`; attempting to
open a protected route afterward redirects back to the portal.

## Run the application

From `resolve-web`, install dependencies if needed and run:

```powershell
npm run dev
```

Open the local Vite URL from the terminal. The `/` landing page is public, and
the console can be entered through `/login`.

## Limitations and security disclaimer

This is an examiner-facing UI demonstration, not production authentication.
The credential values are embedded in client-side code and are visible to
anyone who can inspect the application. Browser storage can be modified by the
user. This gate must not be used to protect sensitive data or substitute for
server-side authentication, authorization, tenant isolation, or API controls.
