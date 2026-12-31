# config/environment-template Specification

## Purpose

Documents every environment variable supported by Trip Buddy so developers can run demo mode immediately or configure external services without guessing variable names.

## Requirements

### Requirement: Complete environment example file
The repository MUST include a `.env.example` file at the root documenting demo-mode behavior and every environment variable referenced by the application code and integration docs.

#### Scenario: Developer prepares Supabase or external services
- **WHEN** a developer copies `.env.example` to `.env.local`
- **THEN** every documented variable (`DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `RESEND_API_KEY`, `EMAIL_FROM`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `ORGANISER_UPI_ID`, `GOOGLE_MAPS_API_KEY`, `APP_TIMEZONE`, `MEDIA_MAX_FILE_MB`, `MEDIA_TRIP_QUOTA_MB`, `NEXT_PUBLIC_APP_URL`) is present with a brief description and empty secret values
