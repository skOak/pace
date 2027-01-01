-- Home deployment only. Stop the old web writer, then use psql -1 -v ON_ERROR_STOP=1.
-- A second run must never restore a revoked grant.
CREATE TABLE IF NOT EXISTS "family_guardians" (
    "childId" TEXT NOT NULL REFERENCES "family_links"("childId") ON DELETE CASCADE ON UPDATE CASCADE,
    "parentId" TEXT NOT NULL REFERENCES "users"("uid") ON DELETE CASCADE ON UPDATE CASCADE,
    PRIMARY KEY ("childId", "parentId")
);
CREATE INDEX IF NOT EXISTS "family_guardians_parentId_idx" ON "family_guardians"("parentId");

CREATE TABLE IF NOT EXISTS "family_events" (
    "id" SERIAL PRIMARY KEY,
    "childId" TEXT NOT NULL REFERENCES "family_links"("childId") ON DELETE CASCADE ON UPDATE CASCADE,
    "actorId" TEXT NOT NULL REFERENCES "users"("uid") ON DELETE RESTRICT ON UPDATE CASCADE,
    "action" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "family_events_childId_id_idx" ON "family_events"("childId", "id");

LOCK TABLE "family_links" IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO family_guardians ("childId", "parentId")
SELECT f."childId", f."parentId" FROM family_links f
JOIN users c ON c.uid = f."childId" AND c.role = 'HOME_CHILD'
JOIN users p ON p.uid = f."parentId" AND p.role = 'HOME_PARENT'
ON CONFLICT DO NOTHING;

-- Keep public pairings, existing invitations, board JSON and both revisions unchanged.
UPDATE family_links f SET "parentId" = NULL
FROM family_guardians g
WHERE f."childId" = g."childId" AND f."parentId" = g."parentId";

DO $$
BEGIN
  IF EXISTS (SELECT FROM family_links f JOIN users c ON c.uid = f."childId"
             WHERE c.role = 'HOME_CHILD' AND f."parentId" IS NOT NULL)
  THEN RAISE EXCEPTION 'Unmigrated home link'; END IF;
END $$;
