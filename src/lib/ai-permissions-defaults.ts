// AI পারমিশনের ডিফল্ট ক্যাটালগ — লাইভ DB-র সিডের আয়না।
// উৎস: supabase/migrations/20260714082018_79d75bf2-e5ea-4d9f-a45e-efc4b83c4f18.sql
// (ai_permissions সিড INSERT)। Reset বাটন এই ডিফল্টে ফিরিয়ে আনে।
// সিড বদলালে এই ফাইলটাও একইভাবে আপডেট করতে হবে।

export type AiPermissionDefault = {
  key: string; category: string; label_en: string; label_bn: string;
  description: string; enabled: boolean; risk: "low" | "medium" | "high" | "critical";
  requires_confirmation: boolean;
};

export const DEFAULT_AI_PERMISSIONS: AiPermissionDefault[] = [
  { key: "db.read_tables", category: "Database", label_en: "Read Tables", label_bn: "টেবিল পড়া", description: "যেকোনো টেবিল থেকে row পড়া", enabled: true, risk: "low", requires_confirmation: false },
  { key: "db.write_tables", category: "Database", label_en: "Write Tables", label_bn: "টেবিলে লেখা", description: "Insert/Update row", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "db.create_tables", category: "Database", label_en: "Create Tables", label_bn: "নতুন টেবিল তৈরি", description: "নতুন টেবিল/স্কিমা তৈরি", enabled: false, risk: "high", requires_confirmation: true },
  { key: "db.delete_tables", category: "Database", label_en: "Delete Tables", label_bn: "টেবিল মুছুন", description: "টেবিল ড্রপ করা", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "db.backup", category: "Database", label_en: "Backup Database", label_bn: "ব্যাকআপ", description: "সম্পূর্ণ backup তৈরি", enabled: true, risk: "low", requires_confirmation: false },
  { key: "db.restore", category: "Database", label_en: "Restore Database", label_bn: "রিস্টোর", description: "backup থেকে restore", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "db.execute_sql", category: "Database", label_en: "Execute SQL", label_bn: "SQL চালান", description: "যেকোনো SQL চালানো", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "db.read_schema", category: "Database", label_en: "Read Schema", label_bn: "স্কিমা পড়া", description: "structure দেখা", enabled: true, risk: "low", requires_confirmation: false },
  { key: "db.modify_schema", category: "Database", label_en: "Modify Schema", label_bn: "স্কিমা পরিবর্তন", description: "column add/drop", enabled: false, risk: "high", requires_confirmation: true },
  { key: "storage.upload", category: "Storage", label_en: "Upload Files", label_bn: "ফাইল আপলোড", description: "files upload", enabled: true, risk: "low", requires_confirmation: false },
  { key: "storage.delete", category: "Storage", label_en: "Delete Files", label_bn: "ফাইল মুছুন", description: "files delete", enabled: false, risk: "high", requires_confirmation: true },
  { key: "storage.rename", category: "Storage", label_en: "Rename Files", label_bn: "ফাইল রিনেম", description: "files rename", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "storage.manage_buckets", category: "Storage", label_en: "Manage Storage Buckets", label_bn: "বাকেট ব্যবস্থাপনা", description: "bucket create/delete", enabled: false, risk: "high", requires_confirmation: true },
  { key: "auth.read_users", category: "Authentication", label_en: "Read Users", label_bn: "ইউজার পড়া", description: "user list দেখা", enabled: true, risk: "low", requires_confirmation: false },
  { key: "auth.create_users", category: "Authentication", label_en: "Create Users", label_bn: "ইউজার তৈরি", description: "নতুন user তৈরি", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "auth.update_users", category: "Authentication", label_en: "Update Users", label_bn: "ইউজার আপডেট", description: "user info update", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "auth.delete_users", category: "Authentication", label_en: "Delete Users", label_bn: "ইউজার মুছুন", description: "user delete", enabled: false, risk: "high", requires_confirmation: true },
  { key: "auth.reset_password", category: "Authentication", label_en: "Reset Password", label_bn: "পাসওয়ার্ড রিসেট", description: "password reset", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "auth.suspend_users", category: "Authentication", label_en: "Suspend Users", label_bn: "ইউজার সাসপেন্ড", description: "user suspend", enabled: false, risk: "high", requires_confirmation: true },
  { key: "roles.read", category: "Roles", label_en: "Read Roles", label_bn: "রোল পড়া", description: "রোল list", enabled: true, risk: "low", requires_confirmation: false },
  { key: "roles.grant", category: "Roles", label_en: "Grant Role", label_bn: "রোল দিন", description: "role assign", enabled: false, risk: "high", requires_confirmation: true },
  { key: "roles.remove", category: "Roles", label_en: "Remove Role", label_bn: "রোল সরান", description: "role revoke", enabled: false, risk: "high", requires_confirmation: true },
  { key: "roles.create", category: "Roles", label_en: "Create Role", label_bn: "নতুন রোল", description: "role type add", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "roles.delete", category: "Roles", label_en: "Delete Role", label_bn: "রোল মুছুন", description: "role type delete", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "server.view_logs", category: "Server", label_en: "View Logs", label_bn: "লগ দেখা", description: "server logs", enabled: true, risk: "low", requires_confirmation: false },
  { key: "server.restart", category: "Server", label_en: "Restart Services", label_bn: "সার্ভিস রিস্টার্ট", description: "restart", enabled: false, risk: "high", requires_confirmation: true },
  { key: "server.deploy", category: "Server", label_en: "Deploy Updates", label_bn: "আপডেট ডিপ্লয়", description: "deploy new version", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "server.maintenance", category: "Server", label_en: "Run Maintenance", label_bn: "মেইনটেন্যান্স", description: "vacuum, cleanup", enabled: false, risk: "medium", requires_confirmation: true },
  { key: "ai.edit_source", category: "AI", label_en: "Edit Source Code", label_bn: "সোর্স কোড এডিট", description: "কোড ফাইল edit", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "ai.generate_code", category: "AI", label_en: "Generate Code", label_bn: "কোড জেনারেট", description: "new code তৈরি", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "ai.install_packages", category: "AI", label_en: "Install Packages", label_bn: "প্যাকেজ ইনস্টল", description: "npm/bun install", enabled: false, risk: "high", requires_confirmation: true },
  { key: "ai.execute_commands", category: "AI", label_en: "Execute Safe Commands", label_bn: "সেফ কমান্ড", description: "allow-listed shell", enabled: false, risk: "high", requires_confirmation: true },
  { key: "ai.read_config", category: "AI", label_en: "Read Configuration", label_bn: "কনফিগ পড়া", description: "settings পড়া", enabled: true, risk: "low", requires_confirmation: false },
  { key: "ai.modify_config", category: "AI", label_en: "Modify Configuration", label_bn: "কনফিগ পরিবর্তন", description: "settings আপডেট", enabled: false, risk: "high", requires_confirmation: true },
  { key: "session.enable", category: "Sessions", label_en: "Enable Session", label_bn: "সেশন চালু", description: "user session enable", enabled: true, risk: "low", requires_confirmation: false },
  { key: "session.disable", category: "Sessions", label_en: "Disable Session", label_bn: "সেশন বন্ধ", description: "session disable", enabled: false, risk: "medium", requires_confirmation: true },
  { key: "session.timeout", category: "Sessions", label_en: "Session Timeout", label_bn: "সেশন টাইমআউট", description: "timeout config", enabled: true, risk: "low", requires_confirmation: false },
  { key: "session.emergency_lock", category: "Sessions", label_en: "Emergency Lock", label_bn: "জরুরি লক", description: "সব session কেটে দিন", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "security.audit_log", category: "Security", label_en: "Audit Log", label_bn: "অডিট লগ", description: "audit দেখা", enabled: true, risk: "low", requires_confirmation: false },
  { key: "security.ip_restrict", category: "Security", label_en: "IP Restrictions", label_bn: "আইপি ব্লক", description: "IP allow/block", enabled: false, risk: "high", requires_confirmation: true },
  { key: "security.two_factor", category: "Security", label_en: "Two-Factor Authentication", label_bn: "টু-ফ্যাক্টর", description: "2FA config", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "security.api_keys", category: "Security", label_en: "API Key Management", label_bn: "API কী", description: "key create/rotate", enabled: false, risk: "critical", requires_confirmation: true },
  { key: "user.update_profiles", category: "User Management", label_en: "Update User Profiles", label_bn: "প্রোফাইল আপডেট", description: "user profile edit", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "user.manage_settings", category: "User Management", label_en: "Manage User Settings", label_bn: "ইউজার সেটিংস", description: "setting change", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "user.update_panel", category: "User Management", label_en: "Update User Panel", label_bn: "প্যানেল আপডেট", description: "user panel পরিবর্তন", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "user.manage_chats", category: "User Management", label_en: "Manage Chats", label_bn: "চ্যাট", description: "chat moderation", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "user.manage_groups", category: "User Management", label_en: "Manage Groups", label_bn: "গ্রুপ", description: "group manage", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "user.manage_media", category: "User Management", label_en: "Manage Media", label_bn: "মিডিয়া", description: "media manage", enabled: true, risk: "medium", requires_confirmation: false },
  { key: "user.manage_notifications", category: "User Management", label_en: "Manage Notifications", label_bn: "নোটিফিকেশন", description: "notif send/manage", enabled: true, risk: "low", requires_confirmation: false },
  { key: "user.manage_themes", category: "User Management", label_en: "Manage Themes", label_bn: "থিম", description: "theme পরিবর্তন", enabled: true, risk: "low", requires_confirmation: false },
  { key: "user.manage_wallpapers", category: "User Management", label_en: "Manage Wallpapers", label_bn: "ওয়ালপেপার", description: "wallpaper set", enabled: true, risk: "low", requires_confirmation: false },
  { key: "user.manage_privacy", category: "User Management", label_en: "Manage Privacy Settings", label_bn: "প্রাইভেসি", description: "privacy config", enabled: false, risk: "high", requires_confirmation: true },
];
