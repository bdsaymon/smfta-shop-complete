# SMFTA SHOP — Firestore & Firebase Storage Security Specification

## 1. Threat Model & Core Invariants
1. **Default Deny**: All unlisted collections and paths are strictly denied (`allow read, write: if false`).
2. **Role-Based Access Control (RBAC)**:
   - Admin privileges require an authenticated Firebase token whose verified email is in the bootstrap admin list (`msftashop@gmail.com`, `bdsaymon2645@gmail.com`) OR has an active document in `/user_roles/{uid}` with `role == "admin"`.
   - Regular authenticated users can never escalate their own role in `/user_roles` or modify their `balance` field directly in `/profiles`.
3. **Public Storefront Catalog (Read-Only)**:
   - Collections `/products`, `/categories`, `/product_variants`, `/product_images`, `/offers`, `/sliders`, `/social_links`, `/notice_board`, `/partners`, `/payment_methods`, `/reviews`, and `/copyright_policies` are readable by public storefront visitors (`allow get, list: if true`) and writable **only** by admins (`allow create, update, delete: if isAdmin()`).
4. **Private Settings Protection**:
   - `/site_settings/{settingId}` allows public reads only when the key does not start with `ai_`, `telegram_`, `secret_`, or `private_`. Sensitive settings are strictly admin-only.
5. **Financial Integrity (Orders, Payments, Wallet Transactions)**:
   - Users can read (`get`, `list`) only their own `/orders`, `/payments`, and `/wallet_transactions` (`resource.data.user_id == request.auth.uid`), or admins can read all.
   - Users can create pending orders or wallet top-up requests only for their own `user_id` with `status == "pending"` and `amount > 0`.
   - Only admins (or server-verified operations) can approve, complete, or modify order/payment/wallet statuses.
6. **AI Isolation & Secret Protection**:
   - `/ai_api_keys`, `/ai_model_configs`, `/ai_tools`, `/ai_audit_logs`, `/import_history`, `/image_approval_queue`, `/image_approval_history`, `/admin_activity_logs`, and `/system_config` are strictly admin-only (`allow read, write: if isAdmin()`).
   - Plain-text API keys are forbidden in `/ai_api_keys` (`!('api_key_plain' in request.resource.data)`).
   - `/ai_chats`, `/ai_conversations`, and `/ai_messages` enforce scope separation: `ai_scope == "admin"` requires `isAdmin()`, while `ai_scope == "website"` requires ownership (`user_id == request.auth.uid`).
