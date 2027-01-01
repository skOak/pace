-- Immediate release rollback only. Run in one transaction with the web writer stopped.
-- Stop rather than discard new accounts, grants or activity. Keep the new tables.
LOCK TABLE "family_links", "family_guardians" IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM family_events)
    OR EXISTS (SELECT FROM family_guardians GROUP BY "childId" HAVING count(*) > 1)
    OR EXISTS (SELECT FROM home_accounts a JOIN users u ON u.uid = a."userId"
               WHERE u.role = 'HOME_PARENT' AND a.founder IS NOT TRUE)
  THEN RAISE EXCEPTION 'This home has already used multi-parent features'; END IF;
END $$;
UPDATE family_links f SET "parentId" = g."parentId"
FROM family_guardians g WHERE g."childId" = f."childId";
-- Return authority to the old writer; the next upgrade rebuilds these edges.
DELETE FROM family_guardians g USING family_links f
WHERE f."childId" = g."childId" AND f."parentId" = g."parentId";
