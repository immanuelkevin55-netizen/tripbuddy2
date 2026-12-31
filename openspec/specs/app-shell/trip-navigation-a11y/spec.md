# app-shell/trip-navigation-a11y Specification

## Purpose

Ensures smooth, keyboard-accessible navigation across the trip workspace's 14-section bar and mobile menu without unintended vertical scroll jumps.

## Requirements

### Requirement: Skip to main content link
The trip workspace layout MUST provide a keyboard-focusable skip link that moves focus directly to the main content region past the header and navigation rail.

#### Scenario: Keyboard user tabs into a trip page
- **WHEN** a user navigates into a trip page using keyboard `Tab`
- **THEN** the first focusable element is a "Skip to content" link pointing to `#main-content` and the `<main>` element carries `id="main-content"`

### Requirement: Mobile trip menu Escape dismissal
The mobile "More" trip sections dialog MUST close when the user presses the `Escape` key.

#### Scenario: User presses Escape while mobile menu is open
- **WHEN** the mobile "More" dialog is open and the user presses `Escape`
- **THEN** the dialog closes cleanly without changing the current route

### Requirement: Horizontal-only active tab centering
Scrolling the desktop trip navigation rail to reveal the active tab MUST only scroll horizontally within the rail container and MUST NOT scroll the outer document vertically.

#### Scenario: Switching tabs on a scrolled page
- **WHEN** the active tab updates on desktop width
- **THEN** only the navigation rail's `scrollLeft` adjusts to keep the tab visible, with no vertical viewport jump
