# app-shell/runtime-polish Specification

## Purpose

Ensures the application shell and split-screen layouts render cleanly without Next.js runtime warnings while preserving smooth scroll behavior.

## Requirements

### Requirement: Smooth scrolling opt-in on document root
The root document element MUST declare `data-scroll-behavior="smooth"` when smooth scrolling is enabled in global styles so route transitions do not emit framework warnings.

#### Scenario: Root layout rendered
- **WHEN** a user navigates to any route in the application
- **THEN** the `<html>` element includes `data-scroll-behavior="smooth"` and no missing `data-scroll-behavior` warning is logged

### Requirement: Valid positioned parent for fill background images
Any full-bleed background image rendered with fill sizing in the split-screen layout MUST sit inside a container with `position: relative` (not `position: sticky`) at every viewport width.

#### Scenario: Desktop split-screen route rendered
- **WHEN** a user opens `/login`, `/trips/new`, or `/join/[token]` at desktop width (`>= 1024px`)
- **THEN** the sticky sidebar still pins cleanly while scrolling and Next.js does not log an invalid `position: sticky` parent warning for the background image
