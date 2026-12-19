ALTER TABLE `users` ADD `role` text DEFAULT 'admin' NOT NULL CONSTRAINT "users_role_known" CHECK("role" in ('admin', 'operator'));
