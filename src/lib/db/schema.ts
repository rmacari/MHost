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

export const cloudflareZones = sqliteTable("cloudflare_zones", {
  domain: text("domain").primaryKey(),
  owner: text("owner").notNull(),
  zoneId: text("zone_id").notNull(),
  zoneName: text("zone_name").notNull(),
  apiTokenEnc: text("api_token_enc").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const cloudflareAccounts = sqliteTable("cloudflare_accounts", {
  owner: text("owner").primaryKey(),
  label: text("label").notNull(),
  apiTokenEnc: text("api_token_enc").notNull(),
  zonesCount: integer("zones_count").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});

export const panelAccounts = sqliteTable("panel_accounts", {
  username: text("username").primaryKey(),
  role: text("role", { enum: ["admin", "reseller", "client"] }).notNull().default("client"),
  resellerOwner: text("reseller_owner"),
  email: text("email").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  locale: text("locale").notNull().default("pt-BR"),
  webmailClient: text("webmail_client").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  maxClients: integer("max_clients").notNull().default(0),
  maxDiskMb: integer("max_disk_mb").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
});

export const notificationSettings = sqliteTable("notification_settings", {
  owner: text("owner").primaryKey(),
  browserEnabled: integer("browser_enabled").notNull().default(1),
  emailEnabled: integer("email_enabled").notNull().default(0),
  smtpHost: text("smtp_host").notNull().default(""),
  smtpPort: integer("smtp_port").notNull().default(465),
  smtpSecure: integer("smtp_secure").notNull().default(1),
  smtpUser: text("smtp_user").notNull().default(""),
  smtpPassEnc: text("smtp_pass_enc").notNull().default(""),
  smtpFrom: text("smtp_from").notNull().default(""),
  emailTo: text("email_to").notNull().default(""),
  whatsappEnabled: integer("whatsapp_enabled").notNull().default(0),
  whatsappProvider: text("whatsapp_provider").notNull().default("evolution"),
  whatsappUrl: text("whatsapp_url").notNull().default(""),
  whatsappTokenEnc: text("whatsapp_token_enc").notNull().default(""),
  whatsappPhone: text("whatsapp_phone").notNull().default(""),
  eventsJson: text("events_json").notNull().default('{"loginFail":true,"security":true,"migration":true,"updates":true}'),
  updatedAt: text("updated_at").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  level: text("level").notNull().default("info"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  read: integer("read").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  actor: text("actor").notNull(),
  effectiveUser: text("effective_user").notNull(),
  role: text("role").notNull(),
  action: text("action").notNull(),
  target: text("target").notNull(),
  detail: text("detail").notNull(),
  ip: text("ip").notNull(),
  ok: integer("ok").notNull().default(1),
  createdAt: text("created_at").notNull(),
});

export const mailboxSettings = sqliteTable("mailbox_settings", {
  email: text("email").primaryKey(),
  displayName: text("display_name").notNull().default(""),
  signature: text("signature").notNull().default(""),
  blockExternalImages: integer("block_external_images").notNull().default(1),
  autoMarkRead: integer("auto_mark_read").notNull().default(1),
  readReceiptPolicy: text("read_receipt_policy").notNull().default("never"),
  trashRetentionDays: integer("trash_retention_days").notNull().default(30),
  spamRetentionDays: integer("spam_retention_days").notNull().default(30),
  autoCheckMinutes: integer("auto_check_minutes").notNull().default(5),
  unifiedInbox: integer("unified_inbox").notNull().default(0),
  unifiedDisplayStyle: text("unified_display_style").notNull().default("badge"),
  accountColorsJson: text("account_colors_json").notNull().default("{}"),
  trustedImageSendersJson: text("trusted_image_senders_json").notNull().default("[]"),
  filterRulesJson: text("filter_rules_json").notNull().default("[]"),
  updatedAt: text("updated_at").notNull(),
});

export const externalMailAccounts = sqliteTable("external_mail_accounts", {
  id: text("id").primaryKey(),
  ownerEmail: text("owner_email").notNull(),
  label: text("label").notNull().default(""),
  email: text("email").notNull(),
  imapHost: text("imap_host").notNull(),
  imapPort: integer("imap_port").notNull().default(993),
  imapSecure: integer("imap_secure").notNull().default(1),
  smtpHost: text("smtp_host").notNull(),
  smtpPort: integer("smtp_port").notNull().default(465),
  smtpSecure: integer("smtp_secure").notNull().default(1),
  username: text("username").notNull(),
  passwordEnc: text("password_enc").notNull(),
  createdAt: text("created_at").notNull(),
});

export type ServerRecord = typeof servers.$inferSelect;
export type NewServerRecord = typeof servers.$inferInsert;
export type MigrationJobRecord = typeof migrationJobs.$inferSelect;
export type CloudflareZoneRecord = typeof cloudflareZones.$inferSelect;
export type PanelAccountRecord = typeof panelAccounts.$inferSelect;
