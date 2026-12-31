# app-shell/loading-and-error-boundaries Specification

## Purpose

Provides calm, layout-matched loading states during route transitions and recoverable error screens at both the application root and trip workspace levels.

## Requirements

### Requirement: Root loading and error boundaries
The application MUST render a subtle loading skeleton while root-level routes stream, and MUST render a recoverable error screen with a retry action and home link if an unexpected runtime error occurs.

#### Scenario: Root route is loading
- **WHEN** a root-level Server Component takes time to stream
- **THEN** the user sees a layout-matched loading skeleton instead of a blank screen

#### Scenario: Unhandled error at root level
- **WHEN** a route throws an unhandled error during rendering
- **THEN** the user sees a friendly error message with a "Try again" button that invokes reset and a link back to `/` without exposing raw stack traces

### Requirement: Trip workspace loading and error boundaries
The trip workspace under `/t/[id]` MUST render a workspace-matched loading skeleton during navigation across the 15 trip sections and MUST render a recoverable error screen keeping the user inside the trip context on failure.

#### Scenario: Switching between trip tabs
- **WHEN** a user navigates from one trip section to another (for example, from Overview to Expenses)
- **THEN** the main content area displays a calm pulsing skeleton matching the card grid without unmounting the trip navigation shell

#### Scenario: Error inside a trip section
- **WHEN** a trip section fails to render unexpectedly
- **THEN** the user sees an error card with a "Try again" retry action and a link back to `/trips`
