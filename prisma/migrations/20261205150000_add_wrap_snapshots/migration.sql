-- Wrap annuel : instantané figé des stories d'un utilisateur pour une année.
-- Purement additif.
CREATE TABLE "wrap_snapshots" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seen_at" TIMESTAMP(3),

    CONSTRAINT "wrap_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "wrap_snapshots_user_id_year_key" ON "wrap_snapshots"("user_id", "year");

ALTER TABLE "wrap_snapshots" ADD CONSTRAINT "wrap_snapshots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
