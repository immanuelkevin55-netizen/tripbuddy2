# notifications/live-badge Specification

## Purpose

Keeps the trip workspace unread notification badge fresh automatically without requiring manual full-page reloads.

## Requirements

### Requirement: Authenticated unread count endpoint
The unread notification count endpoint MUST require authentication and compute the unread in-app notification count strictly for the signed-in user and requested trip under RLS.

#### Scenario: Unauthenticated count request
- **WHEN** an unauthenticated caller requests `GET /api/t/[id]/notifications/count`
- **THEN** the endpoint returns HTTP `401`

#### Scenario: Signed-in member polls count
- **WHEN** a signed-in member requests `GET /api/t/[id]/notifications/count`
- **THEN** the endpoint returns `{ count: <number> }` matching their unread in-app notifications for that trip

### Requirement: Visibility-aware badge polling
The trip workspace bell MUST display the initial server-rendered count immediately and refresh automatically while the tab is visible, pausing requests when the tab is hidden.

#### Scenario: Tab stays visible
- **WHEN** a user remains on a trip page with the tab visible
- **THEN** the bell polls the count endpoint every 30 seconds and updates the unread badge if the count changes
