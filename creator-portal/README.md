# X3STAR Creator Portal — Interactive Prototype

**Visual Direction**: 3 — Electric Violet Modern  
**Status**: Working interactive prototype. Not production.

## How to run
```bash
node server.js
```
Then open `index.html` (or serve the directory). Demo accounts are on the login screen (password: demo).

## Latest increments
- Demo passwords hashed with scrypt (login still "demo")
- Instructors and admins have a Content Editor view that posts to the RBAC-protected lesson endpoint

## What is implemented
- Full layout and navigation (Electric Violet)
- Server-enforced auth, roles, content, progress, earnings (read-only)
- Durable file stores, instructor content writes (RBAC), audit log
- Clear disclaimers

## What is simulated
- Earnings numbers, assessments, certificates

## What requires integration
- Real auth, live settlement, CMS, notifications

See `PLAN.md` for full details.
