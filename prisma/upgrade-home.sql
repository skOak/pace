-- CreateTable
CREATE TABLE "home_accounts" (
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "founder" BOOLEAN,
    "lastBatch" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "home_accounts_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "home_accounts_username_key" ON "home_accounts"("username");

-- CreateIndex
CREATE UNIQUE INDEX "home_accounts_founder_key" ON "home_accounts"("founder");

-- AddForeignKey
ALTER TABLE "home_accounts" ADD CONSTRAINT "home_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE;
