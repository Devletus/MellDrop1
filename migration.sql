CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"player_id" text NOT NULL,
	"item" text NOT NULL,
	"daily_date" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claims_player_daily" UNIQUE("player_id","daily_date")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY,
	"invite_code" text NOT NULL UNIQUE,
	"display_name" text NOT NULL,
	"mode" text NOT NULL,
	"referred_by" text,
	"referral_rewarded" boolean DEFAULT false NOT NULL,
	"bonus_drops" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "claims_player_history_idx" ON "claims" ("player_id","created_at");--> statement-breakpoint
CREATE INDEX "players_referrer_idx" ON "players" ("referred_by");--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_player_id_players_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id");--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_referred_by_players_id_fkey" FOREIGN KEY ("referred_by") REFERENCES "players"("id");