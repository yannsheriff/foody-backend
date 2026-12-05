-- « J'ai bougé » (+1 pt) : journée active sans séance, entre repos et sport.
-- Purement additif — aucune ligne existante n'est modifiée.
ALTER TYPE "SportLevel" ADD VALUE IF NOT EXISTS 'active' AFTER 'none';
