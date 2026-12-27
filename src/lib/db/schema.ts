import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const servers = sqliteTable("servers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role", { enum: ["hestia", "plesk", "linux"] }).notNull(),
  sshAlias: text("ssh_alias"),
  sshHost: text("ssh_host").notNull(),
  sshPort: integer("ssh_port").notNull().default(22),
  sshUser: text("ssh_user").notNull().default("root"),
  sshIdentityFile: text("ssh_identity_file"),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
});

export const migrationJobs = sqliteTable("migration_jobs", {
  id: text("id").primaryKey(),
  sourceServerId: text("source_server_id").notNull(),
  targetServerId: text("target_server_id").notNull(),
  status: text("status", { enum: ["draft", "running", "completed", "failed"] })
    .notNull()
    .default("draft"),
  selectedDomainsJson: text("selected_domains_json").notNull(),
  scriptPreview: text("script_preview").notNull(),
  createdAt: text("created_at").notNull(),
});

export type ServerRecord = typeof servers.$inferSelect;
export type NewServerRecord = typeof servers.$inferInsert;
export type MigrationJobRecord = typeof migrationJobs.$inferSelect;
