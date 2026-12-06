-- Read-only public links to one month's spend report.
--
-- Purely additive: a new table and its index. No existing column is dropped, renamed
-- or retyped, so this migration is safe to run against production data and safe to
-- roll back by dropping the table.

CREATE TABLE "share_links" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    -- SHA-256 of the token. The token itself is never stored, so a dump of this table
    -- yields no working links.
    "token_hash" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT 'summary',
    "expires_at" TIMESTAMP,
    "revoked_at" TIMESTAMP,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "last_viewed_at" TIMESTAMP,
    "created_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "share_links_pkey" PRIMARY KEY ("id")
);

-- Unique so a lookup by token hash is a single index probe, and so a hash collision
-- could never silently attach two links to one secret.
CREATE UNIQUE INDEX "share_links_token_hash_key" ON "share_links"("token_hash");

CREATE INDEX "share_links_user_id_idx" ON "share_links"("user_id");

-- Deleting an account must take its public links with it. Without this a revoked user
-- leaves live URLs serving a report built from rows that no longer exist.
ALTER TABLE "share_links"
    ADD CONSTRAINT "share_links_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
