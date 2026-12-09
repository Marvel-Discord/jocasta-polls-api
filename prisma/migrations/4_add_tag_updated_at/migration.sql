-- Tag modification timestamp for the site's tag-list sorting
-- ("most/least recently modified"). Server-managed only: the tag-update
-- whitelist rejects client-supplied values; Prisma @updatedAt sets it on
-- every update, @default(now()) on create.
ALTER TABLE "tags" ADD COLUMN "updated_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP;
