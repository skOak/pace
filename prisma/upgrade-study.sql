-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "study" JSONB,
ALTER COLUMN "act_time" SET DATA TYPE DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "family_links" (
    "childId" TEXT NOT NULL,
    "parentId" TEXT,
    "invite" TEXT,
    "expires" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0,
    "board" JSONB NOT NULL,

    CONSTRAINT "family_links_pkey" PRIMARY KEY ("childId")
);

-- CreateIndex
CREATE UNIQUE INDEX "family_links_invite_key" ON "family_links"("invite");

-- CreateIndex
CREATE INDEX "family_links_parentId_idx" ON "family_links"("parentId");

-- AddForeignKey
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_childId_fkey" FOREIGN KEY ("childId") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;
