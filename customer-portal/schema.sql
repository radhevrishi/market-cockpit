BEGIN;
CREATE TABLE IF NOT EXISTS portal_accounts (
  id uuid PRIMARY KEY,
  handle text UNIQUE NOT NULL CHECK (handle ~ '^[a-z0-9][a-z0-9_.-]{2,39}$'),
  watchlist boolean NOT NULL,
  valuation boolean NOT NULL,
  suspended boolean NOT NULL DEFAULT false,
  invite_hash text UNIQUE,
  invite_until timestamptz,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (watchlist OR valuation),
  CHECK ((password_hash IS NULL AND invite_hash IS NOT NULL AND invite_until IS NOT NULL)
    OR (password_hash IS NOT NULL AND invite_hash IS NULL AND invite_until IS NULL))
);
CREATE TABLE IF NOT EXISTS portal_sessions (
  digest text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_sessions_by_user ON portal_sessions(account_id);
CREATE INDEX IF NOT EXISTS portal_sessions_by_expiry ON portal_sessions(expires_at);
CREATE TABLE IF NOT EXISTS portal_symbols (
  account_id uuid NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  PRIMARY KEY (account_id, symbol)
);
CREATE TABLE IF NOT EXISTS portal_limits (
  bucket text PRIMARY KEY, attempts integer NOT NULL, until_at timestamptz NOT NULL
);
COMMIT;
