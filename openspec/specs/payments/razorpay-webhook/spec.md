# payments/razorpay-webhook Specification

## Purpose

Accepts signed Razorpay webhook notifications so confirmed gateway payment links are recorded and verified idempotently without manual re-entry.

## Requirements

### Requirement: Webhook secret and HMAC signature verification
The Razorpay webhook endpoint MUST fail closed when the webhook secret is unconfigured and MUST reject requests with a missing or invalid HMAC-SHA256 `x-razorpay-signature` header using constant-time comparison.

#### Scenario: Webhook secret is not configured
- **WHEN** a request posts to `/api/webhooks/razorpay` without `RAZORPAY_WEBHOOK_SECRET` set
- **THEN** the endpoint responds with HTTP `503` and does not write to the database

#### Scenario: Signature is missing or invalid
- **WHEN** a request posts with a missing or tampered `x-razorpay-signature` header
- **THEN** the endpoint responds with HTTP `400` (missing) or `401` (invalid) and does not write to the database

### Requirement: Idempotent gateway payment recording
When a verified `payment_link.paid` event matches an existing contribution in an open trip, the system MUST insert a verified `payment_records` row with `method = 'gateway'` once and ignore duplicate deliveries with the same gateway payment reference.

#### Scenario: Duplicate webhook delivery
- **WHEN** Razorpay delivers the same `payment_link.paid` payment reference twice
- **THEN** the first delivery records one verified `gateway` payment row and the second returns HTTP `200` with `duplicate: true` without creating a second row

#### Scenario: Unknown or unsupported event type
- **WHEN** a validly signed webhook carries an event type other than `payment_link.paid`
- **THEN** the endpoint responds with HTTP `200` and `ignored: true` without modifying payment records
