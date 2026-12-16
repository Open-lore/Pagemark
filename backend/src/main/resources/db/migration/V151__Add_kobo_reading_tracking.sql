ALTER TABLE kobo_user_settings
    ADD COLUMN IF NOT EXISTS reading_tracking_enabled BOOLEAN NOT NULL DEFAULT FALSE;
