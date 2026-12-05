CREATE TABLE `locks` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`created_at` text NOT NULL,
	`payload` text NOT NULL,
	`fingerprint` text
);
--> statement-breakpoint
CREATE INDEX `records_owner_kind_date` ON `records` (`owner`,`kind`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `records_owner_fingerprint` ON `records` (`owner`,`fingerprint`);--> statement-breakpoint
CREATE TABLE `watchlist` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`term` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `watchlist_owner_term` ON `watchlist` (`owner`,`term`);