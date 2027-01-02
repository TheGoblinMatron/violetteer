BEGIN;

-- Serialize account creation and list edits with the backfill. Existing exact
-- matches keep their IDs, memberships, display settings and visibility.
LOCK TABLE "User", "List" IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION create_wishlist(owner_id text) RETURNS void
LANGUAGE sql SET search_path FROM CURRENT AS $$
  INSERT INTO "List" ("userId", name, description, color, "updatedAt")
  VALUES (owner_id, 'Wishlist', 'Varieties I''d love to add to my collection', '#E91E63', now())
  ON CONFLICT ("userId", name) DO NOTHING;
$$;

SELECT create_wishlist(id) FROM "User" u
WHERE NOT EXISTS (SELECT FROM "List" WHERE "userId" = u.id AND name = 'Wishlist');

CREATE FUNCTION initialize_wishlist() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM create_wishlist(NEW.id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER initialize_wishlist AFTER INSERT ON "User"
FOR EACH ROW EXECUTE FUNCTION initialize_wishlist();

-- The unique (userId, name) index enforces the other half of exactly one.
-- A cascading account deletion or ID change has already removed the old owner.
CREATE FUNCTION protect_wishlist() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    IF EXISTS (SELECT FROM "User") THEN
      RAISE EXCEPTION 'Cannot truncate lists while accounts exist' USING ERRCODE = '23514';
    END IF;
  ELSIF EXISTS (SELECT FROM "User" WHERE id = OLD."userId") THEN
    RAISE EXCEPTION 'Cannot remove or reassign Wishlist' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER protect_wishlist_delete AFTER DELETE ON "List"
FOR EACH ROW WHEN (OLD.name = 'Wishlist') EXECUTE FUNCTION protect_wishlist();

CREATE TRIGGER protect_wishlist_update AFTER UPDATE ON "List"
FOR EACH ROW WHEN (OLD.name = 'Wishlist' AND
  (NEW.name <> OLD.name OR NEW."userId" <> OLD."userId"))
EXECUTE FUNCTION protect_wishlist();

-- TRUNCATE skips row-level triggers.
CREATE TRIGGER protect_wishlist_truncate AFTER TRUNCATE ON "List"
FOR EACH STATEMENT EXECUTE FUNCTION protect_wishlist();

COMMIT;
