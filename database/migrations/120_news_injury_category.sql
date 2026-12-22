-- The injuries sync writes category 'injury'; the original check (036) only allowed news/transfer/gossip,
-- so injury inserts failed on any database built from migrations.
ALTER TABLE news_articles DROP CONSTRAINT IF EXISTS news_articles_category_check;
ALTER TABLE news_articles
  ADD CONSTRAINT news_articles_category_check
  CHECK (category IN ('news', 'transfer_rumour', 'confirmed_transfer', 'injury', 'gossip'));
