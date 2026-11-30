CREATE TABLE "khatu_annexures" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_no" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"columns" text NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"state" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"summary" jsonb NOT NULL,
	"created_by" integer,
	"updated_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "khatu_annexures_case_no_unique" UNIQUE("case_no")
);
