# X3STAR Creator Portal — Product Brief & Prototype

**Status:** Interactive prototype (first milestone). Blended visual direction: Cyberpunk Luxury (A) + High-Contrast Gamified (C).

## Product Brief
The X3STAR Creator Portal is a premium, dark-themed education, monetization, and business management platform for adult creators on the x3STAR live-cam ecosystem. Inspired by structured academy models but fully original in branding, content, and flows.

**Core goals:**
- Educate creators on compliance, streaming tech, monetization, and safety.
- Provide real-time business tools (earnings, analytics, planning).
- Certify skills and track progress.
- Support roles: Creator, Instructor, Admin.
- Integrate with existing x3STAR backend (SQLite, auth, studio, economy).

**Modules:** Dashboard, Creator Academy, Income Diversification, Workshops, Business Center, Growth & Marketing, Safety & Protection, Certification, Administration.

**Design:** Sophisticated dark UI, neon pink (#ff0066), gold (#ffd700), neon green (#00ff99) accents, glowing effects, progress rings, achievement badges, clean data visualizations, strong typography.

## Visual Direction (Selected: A + C)
Blended cyberpunk luxury with gamified high-contrast elements. Sidebar navigation, glowing cards, circular progress, neon badges.

## Implementation Plan
1. **Prototype (this milestone):** Self-contained HTML/CSS/JS in `public/creator-portal.html` + assets. Uses localStorage for progress. Simulated data for analytics/earnings.
2. **Next:** Wire to existing server (`server/db.js`, `auth.js`, studio routes). Add new tables for courses, progress, certificates.
3. **Roles:** Extend existing role system.
4. **API boundaries:** New `/api/portal/*` endpoints (progress, lessons, analytics). Reuse existing auth and economy services.
5. **Test strategy:** Unit tests for progress logic, integration tests against SQLite, E2E for lesson completion and certificate issuance.

## Data Model (Proposed)
```sql
-- Courses & Lessons
CREATE TABLE courses (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE,
  title TEXT,
  description TEXT,
  category TEXT, -- academy, diversification, etc.
  order_idx INTEGER
);

CREATE TABLE lessons (
  id INTEGER PRIMARY KEY,
  course_id INTEGER,
  title TEXT,
  content TEXT, -- markdown or HTML
  duration_min INTEGER,
  order_idx INTEGER
);

CREATE TABLE user_progress (
  user_id INTEGER,
  lesson_id INTEGER,
  completed_at TEXT,
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE certificates (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  course_id INTEGER,
  issued_at TEXT,
  skill_level TEXT
);

-- Business
CREATE TABLE expenses (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  amount_cents INTEGER,
  category TEXT,
  note TEXT,
  date TEXT
);
```
(Progress and certificates link to existing `users` table.)

## API Boundaries
- `GET /api/portal/dashboard` — progress %, earnings summary (from existing gifts/payouts), recommendations.
- `POST /api/portal/progress` — mark lesson complete.
- `GET /api/portal/academy` — courses + user progress.
- `GET /api/portal/analytics` — audience/engagement (from existing WS/chat data).
- Auth via existing session cookies. Admin/instructor endpoints for content management.

## Test Strategy
- Unit: progress calculation, certificate eligibility.
- Integration: SQLite migrations, auth guards.
- E2E: complete lesson → progress update → certificate unlock.
- Compliance: no real financial advice; disclaimers present.

## Current Status (Prototype)
**Implemented:** Interactive dashboard, academy lesson list with completion tracking (localStorage), progress rings, simulated earnings chart, badges, navigation.
**Simulated:** Earnings numbers, audience stats, real content (placeholders).
**Requires integration:** Real auth, DB persistence, live analytics from existing economy, content CMS, payments.

See `public/creator-portal.html` for the live prototype.