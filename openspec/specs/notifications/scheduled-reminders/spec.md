# notifications/scheduled-reminders Specification

## Purpose

Allows an external scheduler (such as Vercel Cron) to trigger automatic, deduplicated payment reminders for open trips without manual organiser clicks.

## Requirements

### Requirement: Cron endpoint authentication
The scheduled reminders endpoint MUST fail closed with HTTP `503` when `CRON_SECRET` is unset and MUST reject missing or invalid Bearer tokens with HTTP `401` using constant-time comparison.

#### Scenario: Secret not configured
- **WHEN** a caller posts to `/api/cron/reminders` without `CRON_SECRET` configured
- **THEN** the endpoint returns HTTP `503` and creates no notifications

#### Scenario: Invalid bearer token
- **WHEN** a caller posts with a missing or wrong `Authorization` header
- **THEN** the endpoint returns HTTP `401` and creates no notifications

### Requirement: Deduplicated payment due reminders
When authorized, the endpoint MUST send in-app payment reminder notifications only to members of open trips with overdue or soon-due (`<= 3 days`) unpaid balances, at most once per user per trip per day.

#### Scenario: Repeated cron trigger on the same day
- **WHEN** the cron endpoint runs twice on the same UTC date
- **THEN** the second run does not create duplicate payment reminder notifications for users already reminded that day
