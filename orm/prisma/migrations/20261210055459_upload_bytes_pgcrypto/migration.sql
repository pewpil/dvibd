-- Ensure pgcrypto is available for verifying legacy bcrypt password hashes
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- AlterTable
ALTER TABLE "Upload" ADD COLUMN     "data" BYTEA;
