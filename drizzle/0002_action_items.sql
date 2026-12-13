CREATE TABLE "action_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"action" text NOT NULL,
	"quote" text NOT NULL,
	"page" integer NOT NULL,
	"due_from" date,
	"due_to" date,
	"urgent" boolean DEFAULT false NOT NULL,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "action_item" ADD CONSTRAINT "action_item_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."report"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_item" ADD CONSTRAINT "action_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "action_item_user_due_idx" ON "action_item" USING btree ("user_id","due_from");--> statement-breakpoint
CREATE INDEX "action_item_report_idx" ON "action_item" USING btree ("report_id");