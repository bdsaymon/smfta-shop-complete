export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      _import_log: {
        Row: {
          err: string | null
          name: string | null
          ok: boolean | null
          seq: number | null
        }
        ComputedFields: never
        Insert: {
          err?: string | null
          name?: string | null
          ok?: boolean | null
          seq?: number | null
        }
        Update: {
          err?: string | null
          name?: string | null
          ok?: boolean | null
          seq?: number | null
        }
        Relationships: []
      }
      activity_log: {
        Row: {
          action: string
          created_at: string
          entity: string | null
          entity_id: string | null
          id: string
          meta: NonNullable<Json>
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          entity?: string | null
          entity_id?: string | null
          id?: string
          meta?: NonNullable<Json>
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          entity?: string | null
          entity_id?: string | null
          id?: string
          meta?: NonNullable<Json>
          user_id?: string | null
        }
        Relationships: []
      }
      admin_access: {
        Row: {
          created_at: string
          email: string
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          note?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      admin_assistant_audit: {
        Row: {
          actor_email: string | null
          actor_id: string | null
          args: NonNullable<Json>
          confirmed: boolean
          created_at: string
          destructive: boolean
          error: string | null
          id: string
          success: boolean
          summary: string
          tool_name: string
          verification: Json | null
          verified: boolean | null
        }
        ComputedFields: never
        Insert: {
          actor_email?: string | null
          actor_id?: string | null
          args?: NonNullable<Json>
          confirmed?: boolean
          created_at?: string
          destructive?: boolean
          error?: string | null
          id?: string
          success?: boolean
          summary: string
          tool_name: string
          verification?: Json | null
          verified?: boolean | null
        }
        Update: {
          actor_email?: string | null
          actor_id?: string | null
          args?: NonNullable<Json>
          confirmed?: boolean
          created_at?: string
          destructive?: boolean
          error?: string | null
          id?: string
          success?: boolean
          summary?: string
          tool_name?: string
          verification?: Json | null
          verified?: boolean | null
        }
        Relationships: []
      }
      admin_login_attempts: {
        Row: {
          created_at: string
          device_id: string
          email: string | null
          id: number
          ip: string | null
          ok: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id: string
          email?: string | null
          id?: number
          ip?: string | null
          ok?: boolean
        }
        Update: {
          created_at?: string
          device_id?: string
          email?: string | null
          id?: number
          ip?: string | null
          ok?: boolean
        }
        Relationships: []
      }
      admin_mode_attempts: {
        Row: {
          actor_id: string | null
          created_at: string
          id: number
          identifier: string
          ok: boolean
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: number
          identifier: string
          ok?: boolean
          reason?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: number
          identifier?: string
          ok?: boolean
          reason?: string | null
        }
        Relationships: []
      }
      admin_settings: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      ai_api_keys: {
        Row: {
          active_model: string | null
          api_key: string
          base_url: string | null
          chain_status: string
          cooldown_until: string | null
          created_at: string
          default_model: string | null
          discovered_models: NonNullable<Json>
          id: string
          is_active: boolean
          label: string
          last_checked_at: string | null
          last_error: string | null
          last_ok_at: string | null
          last_ok_model: string | null
          priority: number
          provider_kind: string
          updated_at: string
          use_for_site: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_model?: string | null
          api_key: string
          base_url?: string | null
          chain_status?: string
          cooldown_until?: string | null
          created_at?: string
          default_model?: string | null
          discovered_models?: NonNullable<Json>
          id?: string
          is_active?: boolean
          label: string
          last_checked_at?: string | null
          last_error?: string | null
          last_ok_at?: string | null
          last_ok_model?: string | null
          priority?: number
          provider_kind: string
          updated_at?: string
          use_for_site?: boolean
          user_id: string
        }
        Update: {
          active_model?: string | null
          api_key?: string
          base_url?: string | null
          chain_status?: string
          cooldown_until?: string | null
          created_at?: string
          default_model?: string | null
          discovered_models?: NonNullable<Json>
          id?: string
          is_active?: boolean
          label?: string
          last_checked_at?: string | null
          last_error?: string | null
          last_ok_at?: string | null
          last_ok_model?: string | null
          priority?: number
          provider_kind?: string
          updated_at?: string
          use_for_site?: boolean
          user_id?: string
        }
        Relationships: []
      }
      ai_knowledge_docs: {
        Row: {
          char_count: number
          content: string
          created_at: string
          file_name: string | null
          id: string
          is_active: boolean
          mime_type: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          char_count?: number
          content?: string
          created_at?: string
          file_name?: string | null
          id?: string
          is_active?: boolean
          mime_type?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          char_count?: number
          content?: string
          created_at?: string
          file_name?: string | null
          id?: string
          is_active?: boolean
          mime_type?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_permission_audit: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          after_value: Json | null
          before_value: Json | null
          created_at: string
          id: string
          permission_key: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          after_value?: Json | null
          before_value?: Json | null
          created_at?: string
          id?: string
          permission_key: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          after_value?: Json | null
          before_value?: Json | null
          created_at?: string
          id?: string
          permission_key?: string
        }
        Relationships: []
      }
      ai_permissions: {
        Row: {
          category: string
          description: string | null
          enabled: boolean
          key: string
          label_bn: string
          label_en: string
          requires_confirmation: boolean
          risk: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          description?: string | null
          enabled?: boolean
          key: string
          label_bn: string
          label_en: string
          requires_confirmation?: boolean
          risk?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          category?: string
          description?: string | null
          enabled?: boolean
          key?: string
          label_bn?: string
          label_en?: string
          requires_confirmation?: boolean
          risk?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      app_config: {
        Row: {
          is_public: boolean
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          is_public?: boolean
          key: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Update: {
          is_public?: boolean
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value?: number
        }
        Update: {
          key?: string
          updated_at?: string
          value?: number
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          name: string
          slug: string
          sort_order: number
          status: string
          subtitle: string | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          name: string
          slug: string
          sort_order?: number
          status?: string
          subtitle?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          name?: string
          slug?: string
          sort_order?: number
          status?: string
          subtitle?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      chat_uploads: {
        Row: {
          bucket: string
          created_at: string
          expires_at: string
          id: string
          mime: string | null
          path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bucket?: string
          created_at?: string
          expires_at?: string
          id?: string
          mime?: string | null
          path: string
          user_id: string
        }
        Update: {
          bucket?: string
          created_at?: string
          expires_at?: string
          id?: string
          mime?: string | null
          path?: string
          user_id?: string
        }
        Relationships: []
      }
      content_pages: {
        Row: {
          body: string
          content_type: string
          created_at: string
          created_by: string | null
          id: string
          published_at: string | null
          slug: string
          status: string
          summary: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          content_type?: string
          created_at?: string
          created_by?: string | null
          id?: string
          published_at?: string | null
          slug: string
          status?: string
          summary?: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          content_type?: string
          created_at?: string
          created_by?: string | null
          id?: string
          published_at?: string | null
          slug?: string
          status?: string
          summary?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      content_revisions: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string | null
          changed_fields: string[]
          created_at: string
          entity: string
          entity_id: string
          id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string | null
          changed_fields?: string[]
          created_at?: string
          entity: string
          entity_id: string
          id?: string
          snapshot?: NonNullable<Json>
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string | null
          changed_fields?: string[]
          created_at?: string
          entity?: string
          entity_id?: string
          id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: []
      }
      coupon_redemptions: {
        Row: {
          coupon_id: string
          created_at: string
          discount_amount: number
          id: string
          order_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          coupon_id: string
          created_at?: string
          discount_amount: number
          id?: string
          order_id?: string | null
          user_id?: string | null
        }
        Update: {
          coupon_id?: string
          created_at?: string
          discount_amount?: number
          id?: string
          order_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_redemptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          description: string
          discount_type: string
          discount_value: number
          expires_at: string | null
          id: string
          is_active: boolean
          min_order_amount: number
          starts_at: string | null
          updated_at: string
          usage_count: number
          usage_limit: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          description?: string
          discount_type: string
          discount_value: number
          expires_at?: string | null
          id?: string
          is_active?: boolean
          min_order_amount?: number
          starts_at?: string | null
          updated_at?: string
          usage_count?: number
          usage_limit?: number | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string
          discount_type?: string
          discount_value?: number
          expires_at?: string | null
          id?: string
          is_active?: boolean
          min_order_amount?: number
          starts_at?: string | null
          updated_at?: string
          usage_count?: number
          usage_limit?: number | null
        }
        Relationships: []
      }
      db_shards: {
        Row: {
          anon_key: string
          byte_count: number
          created_at: string
          id: string
          is_active: boolean
          is_full: boolean
          is_primary: boolean
          last_checked_at: string | null
          max_bytes: number
          max_rows: number
          name: string
          notes: string | null
          priority: number
          row_count: number
          service_key: string
          supabase_url: string
          updated_at: string
          usage_percent: number
        }
        ComputedFields: never
        Insert: {
          anon_key: string
          byte_count?: number
          created_at?: string
          id?: string
          is_active?: boolean
          is_full?: boolean
          is_primary?: boolean
          last_checked_at?: string | null
          max_bytes?: number
          max_rows?: number
          name: string
          notes?: string | null
          priority?: number
          row_count?: number
          service_key: string
          supabase_url: string
          updated_at?: string
          usage_percent?: number
        }
        Update: {
          anon_key?: string
          byte_count?: number
          created_at?: string
          id?: string
          is_active?: boolean
          is_full?: boolean
          is_primary?: boolean
          last_checked_at?: string | null
          max_bytes?: number
          max_rows?: number
          name?: string
          notes?: string | null
          priority?: number
          row_count?: number
          service_key?: string
          supabase_url?: string
          updated_at?: string
          usage_percent?: number
        }
        Relationships: []
      }
      device_bans: {
        Row: {
          banned_until: string
          created_at: string
          device_id: string
          id: number
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          banned_until: string
          created_at?: string
          device_id: string
          id?: number
          reason?: string | null
        }
        Update: {
          banned_until?: string
          created_at?: string
          device_id?: string
          id?: number
          reason?: string | null
        }
        Relationships: []
      }
      digital_codes: {
        Row: {
          assigned_to: string | null
          code: string
          created_at: string
          expires: string | null
          id: string
          order_id: string | null
          product_id: string | null
          status: string
          type: string
          updated_at: string
          usage_limit: number | null
          used_count: number
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          code: string
          created_at?: string
          expires?: string | null
          id?: string
          order_id?: string | null
          product_id?: string | null
          status?: string
          type?: string
          updated_at?: string
          usage_limit?: number | null
          used_count?: number
        }
        Update: {
          assigned_to?: string | null
          code?: string
          created_at?: string
          expires?: string | null
          id?: string
          order_id?: string | null
          product_id?: string | null
          status?: string
          type?: string
          updated_at?: string
          usage_limit?: number | null
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "digital_codes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_codes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          actor_id: string | null
          change: number
          created_at: string
          id: string
          product_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          change: number
          created_at?: string
          id?: string
          product_id: string
          reason: string
        }
        Update: {
          actor_id?: string | null
          change?: number
          created_at?: string
          id?: string
          product_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      live_chat_admin_link: {
        Row: {
          id: number
          linked_at: string
          linked_via: string
          telegram_chat_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          linked_at?: string
          linked_via?: string
          telegram_chat_id: string
          updated_at?: string
        }
        Update: {
          id?: number
          linked_at?: string
          linked_via?: string
          telegram_chat_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      live_chat_conversations: {
        Row: {
          created_at: string
          guest_session_id: string
          id: string
          last_admin_reply_at: string | null
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          guest_session_id: string
          id?: string
          last_admin_reply_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          guest_session_id?: string
          id?: string
          last_admin_reply_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      live_chat_messages: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          sender: string
          text: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          sender: string
          text: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          sender?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_chat_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "live_chat_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      live_chat_pairing_codes: {
        Row: {
          code_hash: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          used_at?: string | null
        }
        Update: {
          code_hash?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          used_at?: string | null
        }
        Relationships: []
      }
      maintenance_settings: {
        Row: {
          enabled: boolean
          ends_at: string | null
          id: number
          image_url: string
          note: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          ends_at?: string | null
          id?: number
          image_url?: string
          note?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          ends_at?: string | null
          id?: number
          image_url?: string
          note?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      mcp_client_access: {
        Row: {
          allowed_scopes: string[]
          allowed_tools: string[]
          client_id: string
          client_name: string
          created_at: string
          created_by: string | null
          enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_scopes?: string[]
          allowed_tools?: string[]
          client_id: string
          client_name: string
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          updated_at?: string
        }
        Update: {
          allowed_scopes?: string[]
          allowed_tools?: string[]
          client_id?: string
          client_name?: string
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      mcp_server_settings: {
        Row: {
          allowed_tools: string[]
          custom_instructions: string
          data_scopes: string[]
          enabled: boolean
          id: string
          include_customer_email: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allowed_tools?: string[]
          custom_instructions?: string
          data_scopes?: string[]
          enabled?: boolean
          id?: string
          include_customer_email?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allowed_tools?: string[]
          custom_instructions?: string
          data_scopes?: string[]
          enabled?: boolean
          id?: string
          include_customer_email?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      notices: {
        Row: {
          body: string | null
          created_at: string
          id: string
          priority: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          priority?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          priority?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          message: string
          read: boolean
          reference_id: string | null
          title: string
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          read?: boolean
          reference_id?: string | null
          title: string
          type?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          read?: boolean
          reference_id?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      offer_types: {
        Row: {
          created_at: string
          id: string
          name: string
          sort_order: number
          status: string
          tiers: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          sort_order?: number
          status?: string
          tiers?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
          status?: string
          tiers?: number
          updated_at?: string
        }
        Relationships: []
      }
      offers: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          discount: string
          expires: string | null
          id: string
          product_id: string | null
          status: string
          title: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount?: string
          expires?: string | null
          id?: string
          product_id?: string | null
          status?: string
          title: string
          type?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          discount?: string
          expires?: string | null
          id?: string
          product_id?: string | null
          status?: string
          title?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          account_link: string
          coupon_code: string | null
          coupon_discount: number
          created_at: string
          delivery_payload: Json | null
          external_ref: string | null
          id: string
          package_label: string
          partner_id: string | null
          payment_method: string
          payment_status: string
          price: number
          product_name: string
          product_slug: string
          redeem_code: string | null
          redeem_discount: number
          status: string
          trx_key: string | null
          user_id: string | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_link: string
          coupon_code?: string | null
          coupon_discount?: number
          created_at?: string
          delivery_payload?: Json | null
          external_ref?: string | null
          id?: string
          package_label: string
          partner_id?: string | null
          payment_method?: string
          payment_status?: string
          price: number
          product_name: string
          product_slug: string
          redeem_code?: string | null
          redeem_discount?: number
          status?: string
          trx_key?: string | null
          user_id?: string | null
          verified_at?: string | null
        }
        Update: {
          account_link?: string
          coupon_code?: string | null
          coupon_discount?: number
          created_at?: string
          delivery_payload?: Json | null
          external_ref?: string | null
          id?: string
          package_label?: string
          partner_id?: string | null
          payment_method?: string
          payment_status?: string
          price?: number
          product_name?: string
          product_slug?: string
          redeem_code?: string | null
          redeem_discount?: number
          status?: string
          trx_key?: string | null
          user_id?: string | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_api_logs: {
        Row: {
          api_key_prefix: string | null
          created_at: string
          error: string | null
          id: number
          ip: string | null
          method: string
          partner_id: string | null
          path: string
          response_ms: number
          status_code: number
        }
        ComputedFields: never
        Insert: {
          api_key_prefix?: string | null
          created_at?: string
          error?: string | null
          id?: number
          ip?: string | null
          method: string
          partner_id?: string | null
          path: string
          response_ms?: number
          status_code: number
        }
        Update: {
          api_key_prefix?: string | null
          created_at?: string
          error?: string | null
          id?: number
          ip?: string | null
          method?: string
          partner_id?: string | null
          path?: string
          response_ms?: number
          status_code?: number
        }
        Relationships: [
          {
            foreignKeyName: "partner_api_logs_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_wallet_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          id: string
          kind: string
          note: string | null
          partner_id: string
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          partner_id: string
          reference?: string | null
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          partner_id?: string
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_wallet_transactions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_webhook_deliveries: {
        Row: {
          attempts: number
          created_at: string
          delivered_at: string | null
          event: string
          id: string
          last_error: string | null
          next_retry_at: string | null
          order_id: string | null
          partner_id: string
          payload: NonNullable<Json>
          response_code: number | null
          status: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          event: string
          id?: string
          last_error?: string | null
          next_retry_at?: string | null
          order_id?: string | null
          partner_id: string
          payload?: NonNullable<Json>
          response_code?: number | null
          status?: string
          updated_at?: string
          url: string
        }
        Update: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          event?: string
          id?: string
          last_error?: string | null
          next_retry_at?: string | null
          order_id?: string | null
          partner_id?: string
          payload?: NonNullable<Json>
          response_code?: number | null
          status?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_webhook_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_webhook_deliveries_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      partners: {
        Row: {
          api_key: string
          api_secret: string
          avg_response_ms: number
          can_read: boolean
          can_write: boolean
          contact_email: string | null
          created_at: string
          error_count: number
          id: string
          is_enabled: boolean
          last_error: string | null
          last_error_at: string | null
          last_request_at: string | null
          name: string
          notes: string | null
          rate_limit_per_min: number
          request_count: number
          scopes: NonNullable<Json>
          subscription_expires_at: string | null
          subscription_plan: string
          updated_at: string
          wallet_balance: number
          webhook_url: string | null
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          api_key: string
          api_secret: string
          avg_response_ms?: number
          can_read?: boolean
          can_write?: boolean
          contact_email?: string | null
          created_at?: string
          error_count?: number
          id?: string
          is_enabled?: boolean
          last_error?: string | null
          last_error_at?: string | null
          last_request_at?: string | null
          name: string
          notes?: string | null
          rate_limit_per_min?: number
          request_count?: number
          scopes?: NonNullable<Json>
          subscription_expires_at?: string | null
          subscription_plan?: string
          updated_at?: string
          wallet_balance?: number
          webhook_url?: string | null
          website_url?: string | null
        }
        Update: {
          api_key?: string
          api_secret?: string
          avg_response_ms?: number
          can_read?: boolean
          can_write?: boolean
          contact_email?: string | null
          created_at?: string
          error_count?: number
          id?: string
          is_enabled?: boolean
          last_error?: string | null
          last_error_at?: string | null
          last_request_at?: string | null
          name?: string
          notes?: string | null
          rate_limit_per_min?: number
          request_count?: number
          scopes?: NonNullable<Json>
          subscription_expires_at?: string | null
          subscription_plan?: string
          updated_at?: string
          wallet_balance?: number
          webhook_url?: string | null
          website_url?: string | null
        }
        Relationships: []
      }
      payment_api_keys: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          key_hash: string
          key_prefix: string
          label: string
          last_used_at: string | null
          revoked_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          key_hash: string
          key_prefix: string
          label: string
          last_used_at?: string | null
          revoked_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          key_hash?: string
          key_prefix?: string
          label?: string
          last_used_at?: string | null
          revoked_at?: string | null
          status?: string
        }
        Relationships: []
      }
      payment_gateways: {
        Row: {
          account_value: string | null
          created_at: string
          fee: string
          id: string
          instructions: string | null
          logo_url: string | null
          name: string
          network: string | null
          sort_order: number
          status: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_value?: string | null
          created_at?: string
          fee?: string
          id?: string
          instructions?: string | null
          logo_url?: string | null
          name: string
          network?: string | null
          sort_order?: number
          status?: string
          type?: string
          updated_at?: string
        }
        Update: {
          account_value?: string | null
          created_at?: string
          fee?: string
          id?: string
          instructions?: string | null
          logo_url?: string | null
          name?: string
          network?: string | null
          sort_order?: number
          status?: string
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_methods: {
        Row: {
          account_number: string
          account_type: string
          created_at: string
          description: string
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_number?: string
          account_type?: string
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          account_number?: string
          account_type?: string
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_sms_inbox: {
        Row: {
          amount: number | null
          api_key_id: string | null
          consumed_at: string | null
          created_at: string
          id: string
          matched_log_id: string | null
          payment_method: string
          raw_sms_text: string | null
          received_at: string
          sender_number: string | null
          trx_id: string
          trx_key: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          api_key_id?: string | null
          consumed_at?: string | null
          created_at?: string
          id?: string
          matched_log_id?: string | null
          payment_method?: string
          raw_sms_text?: string | null
          received_at?: string
          sender_number?: string | null
          trx_id: string
          trx_key?: never
        }
        Update: {
          amount?: number | null
          api_key_id?: string | null
          consumed_at?: string | null
          created_at?: string
          id?: string
          matched_log_id?: string | null
          payment_method?: string
          raw_sms_text?: string | null
          received_at?: string
          sender_number?: string | null
          trx_id?: string
          trx_key?: never
        }
        Relationships: [
          {
            foreignKeyName: "payment_sms_inbox_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "payment_api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_verification_logs: {
        Row: {
          amount: number | null
          attempt_no: number
          created_at: string
          customer_submitted_trx_id: string | null
          id: string
          note: string | null
          order_id: string | null
          payment_method: string | null
          raw_sms_text: string | null
          reviewed_by: string | null
          sender_number: string | null
          sms_amount: number | null
          sms_trx_id: string | null
          status: string
          trx_key: string | null
          user_id: string | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          attempt_no?: number
          created_at?: string
          customer_submitted_trx_id?: string | null
          id?: string
          note?: string | null
          order_id?: string | null
          payment_method?: string | null
          raw_sms_text?: string | null
          reviewed_by?: string | null
          sender_number?: string | null
          sms_amount?: number | null
          sms_trx_id?: string | null
          status?: string
          trx_key?: never
          user_id?: string | null
          verified_at?: string | null
        }
        Update: {
          amount?: number | null
          attempt_no?: number
          created_at?: string
          customer_submitted_trx_id?: string | null
          id?: string
          note?: string | null
          order_id?: string | null
          payment_method?: string | null
          raw_sms_text?: string | null
          reviewed_by?: string | null
          sender_number?: string | null
          sms_amount?: number | null
          sms_trx_id?: string | null
          status?: string
          trx_key?: never
          user_id?: string | null
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_verification_logs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category_id: string | null
          category_key: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          delivery_time: string | null
          description: string | null
          discount_percent: number
          external_url: string | null
          gradient: string | null
          icon: string | null
          id: string
          image: string | null
          input_fields: NonNullable<Json>
          input_label: string | null
          input_placeholder: string | null
          low_stock_threshold: number
          name: string
          packages: NonNullable<Json>
          price: number
          rules: NonNullable<Json>
          slug: string | null
          status: string
          stock: number
          updated_at: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          category_key?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          delivery_time?: string | null
          description?: string | null
          discount_percent?: number
          external_url?: string | null
          gradient?: string | null
          icon?: string | null
          id?: string
          image?: string | null
          input_fields?: NonNullable<Json>
          input_label?: string | null
          input_placeholder?: string | null
          low_stock_threshold?: number
          name: string
          packages?: NonNullable<Json>
          price?: number
          rules?: NonNullable<Json>
          slug?: string | null
          status?: string
          stock?: number
          updated_at?: string
          video_url?: string | null
        }
        Update: {
          category_id?: string | null
          category_key?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          delivery_time?: string | null
          description?: string | null
          discount_percent?: number
          external_url?: string | null
          gradient?: string | null
          icon?: string | null
          id?: string
          image?: string | null
          input_fields?: NonNullable<Json>
          input_label?: string | null
          input_placeholder?: string | null
          low_stock_threshold?: number
          name?: string
          packages?: NonNullable<Json>
          price?: number
          rules?: NonNullable<Json>
          slug?: string | null
          status?: string
          stock?: number
          updated_at?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          address: string | null
          avatar_url: string | null
          avatar_url_new: string | null
          balance: number
          banned: boolean
          bio: string | null
          country: string | null
          created_at: string
          date_of_birth: string | null
          email: string | null
          full_name: string | null
          gender: string | null
          id: string
          name: string | null
          phone: string | null
          referral_code: string | null
          referred_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          avatar_url?: string | null
          avatar_url_new?: string | null
          balance?: number
          banned?: boolean
          bio?: string | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          full_name?: string | null
          gender?: string | null
          id: string
          name?: string | null
          phone?: string | null
          referral_code?: string | null
          referred_by?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          avatar_url?: string | null
          avatar_url_new?: string | null
          balance?: number
          banned?: boolean
          bio?: string | null
          country?: string | null
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          full_name?: string | null
          gender?: string | null
          id?: string
          name?: string | null
          phone?: string | null
          referral_code?: string | null
          referred_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit_hits: {
        Row: {
          created_at: string
          id: string
          key_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          key_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      rate_limit_logs: {
        Row: {
          created_at: string
          id: number
          identifier: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          identifier: string
        }
        Update: {
          created_at?: string
          id?: number
          identifier?: string
        }
        Relationships: []
      }
      redeem_code_redemptions: {
        Row: {
          amount: number | null
          code_id: string
          created_at: string
          id: string
          kind: string
          order_id: string | null
          percent: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          code_id: string
          created_at?: string
          id?: string
          kind: string
          order_id?: string | null
          percent?: number | null
          user_id: string
        }
        Update: {
          amount?: number | null
          code_id?: string
          created_at?: string
          id?: string
          kind?: string
          order_id?: string | null
          percent?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "redeem_code_redemptions_code_id_fkey"
            columns: ["code_id"]
            isOneToOne: false
            referencedRelation: "redeem_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "redeem_code_redemptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      redeem_codes: {
        Row: {
          code: string
          created_at: string
          expires: string | null
          id: string
          status: string
          updated_at: string
          usage_limit: number | null
          used_count: number
          value: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          expires?: string | null
          id?: string
          status?: string
          updated_at?: string
          usage_limit?: number | null
          used_count?: number
          value?: string
        }
        Update: {
          code?: string
          created_at?: string
          expires?: string | null
          id?: string
          status?: string
          updated_at?: string
          usage_limit?: number | null
          used_count?: number
          value?: string
        }
        Relationships: []
      }
      referrals: {
        Row: {
          bonus_amount: number
          created_at: string
          id: string
          referred_id: string
          referrer_id: string
          rewarded_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          bonus_amount?: number
          created_at?: string
          id?: string
          referred_id: string
          referrer_id: string
          rewarded_at?: string | null
          status?: string
        }
        Update: {
          bonus_amount?: number
          created_at?: string
          id?: string
          referred_id?: string
          referrer_id?: string
          rewarded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_referred_id_fkey"
            columns: ["referred_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shard_routing: {
        Row: {
          created_at: string
          entity: string
          entity_id: string
          id: string
          shard_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity: string
          entity_id: string
          id?: string
          shard_id: string
        }
        Update: {
          created_at?: string
          entity?: string
          entity_id?: string
          id?: string
          shard_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shard_routing_shard_id_fkey"
            columns: ["shard_id"]
            isOneToOne: false
            referencedRelation: "db_shards"
            referencedColumns: ["id"]
          },
        ]
      }
      site_domains: {
        Row: {
          created_at: string
          host: string
          id: string
          is_active: boolean
          is_primary: boolean
          last_checked_at: string | null
          last_status: string | null
          note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          host: string
          id?: string
          is_active?: boolean
          is_primary?: boolean
          last_checked_at?: string | null
          last_status?: string | null
          note?: string | null
        }
        Update: {
          created_at?: string
          host?: string
          id?: string
          is_active?: boolean
          is_primary?: boolean
          last_checked_at?: string | null
          last_status?: string | null
          note?: string | null
        }
        Relationships: []
      }
      sliders: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          link: string | null
          sort_order: number
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          link?: string | null
          sort_order?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          link?: string | null
          sort_order?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      social_links: {
        Row: {
          created_at: string
          group_name: string
          icon: string | null
          id: string
          platform: string
          sort_order: number
          status: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_name?: string
          icon?: string | null
          id?: string
          platform: string
          sort_order?: number
          status?: string
          updated_at?: string
          url: string
        }
        Update: {
          created_at?: string
          group_name?: string
          icon?: string | null
          id?: string
          platform?: string
          sort_order?: number
          status?: string
          updated_at?: string
          url?: string
        }
        Relationships: []
      }
      staff_permissions: {
        Row: {
          can_create: boolean
          can_delete: boolean
          can_edit: boolean
          can_view: boolean
          page_key: string
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_create?: boolean
          can_delete?: boolean
          can_edit?: boolean
          can_view?: boolean
          page_key: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          can_create?: boolean
          can_delete?: boolean
          can_edit?: boolean
          can_view?: boolean
          page_key?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      super_admins: {
        Row: {
          created_at: string
          id: string
          identifier: string
          kind: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          identifier: string
          kind: string
          note?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          identifier?: string
          kind?: string
          note?: string | null
        }
        Relationships: []
      }
      support_links: {
        Row: {
          created_at: string
          id: string
          label: string
          sort_order: number
          status: string
          type: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          label: string
          sort_order?: number
          status?: string
          type?: string
          updated_at?: string
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          sort_order?: number
          status?: string
          type?: string
          updated_at?: string
          url?: string
        }
        Relationships: []
      }
      support_ticket_messages: {
        Row: {
          created_at: string
          id: string
          message: string
          sender_id: string | null
          sender_role: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          sender_id?: string | null
          sender_role: string
          ticket_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          sender_id?: string | null
          sender_role?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assigned_to: string | null
          created_at: string
          description: string
          id: string
          last_reply_at: string | null
          priority: string
          status: string
          subject: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          created_at?: string
          description?: string
          id?: string
          last_reply_at?: string | null
          priority?: string
          status?: string
          subject: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          created_at?: string
          description?: string
          id?: string
          last_reply_at?: string | null
          priority?: string
          status?: string
          subject?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wallet_refunds: {
        Row: {
          amount: number
          created_at: string
          id: string
          order_id: string | null
          reason: string
          requested_by: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          order_id?: string | null
          reason: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          order_id?: string | null
          reason?: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_topups: {
        Row: {
          amount: number
          approved_at: string | null
          approved_by: string | null
          created_at: string
          id: string
          matched_sms: string | null
          method: string
          note: string | null
          order_id: string | null
          sender: string | null
          status: string
          trx_id: string
          trx_key: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          id?: string
          matched_sms?: string | null
          method: string
          note?: string | null
          order_id?: string | null
          sender?: string | null
          status?: string
          trx_id: string
          trx_key?: never
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          id?: string
          matched_sms?: string | null
          method?: string
          note?: string | null
          order_id?: string | null
          sender?: string | null
          status?: string
          trx_id?: string
          trx_key?: never
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wallet_transactions: {
        Row: {
          actor_id: string | null
          amount: number
          created_at: string
          id: string
          reason: string
          reference_id: string | null
          transaction_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount: number
          created_at?: string
          id?: string
          reason: string
          reference_id?: string | null
          transaction_type: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          created_at?: string
          id?: string
          reason?: string
          reference_id?: string | null
          transaction_type?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      adjust_admin_inventory_stock: {
        Args: { _change: number; _product_id: string; _reason: string }
        Returns: number
      }
      admin_adjust_wallet_balance: {
        Args: {
          _actor: string
          _amount: number
          _reason: string
          _user_id: string
        }
        Returns: number
      }
      admin_exec_sql: { Args: { sql: string }; Returns: Json }
      ai_get_chat_messages: {
        Args: { p_chat_id: string; p_user_id: string }
        Returns: Json
      }
      ai_permission_allowed: {
        Args: { _key: string; _uid: string }
        Returns: boolean
      }
      ai_save_chat_messages: {
        Args: {
          p_chat_id: string
          p_messages: Json
          p_model: string
          p_provider: string
          p_title: string
          p_user_id: string
        }
        Returns: Json
      }
      apply_redeem_credit: {
        Args: {
          _amount: number
          _code_id: string
          _reason: string
          _user_id: string
        }
        Returns: number
      }
      approve_wallet_topup: {
        Args: { _actor: string; _sms?: string; _topup_id: string }
        Returns: Json
      }
      check_device_ban: { Args: { _device_id: string }; Returns: Json }
      check_missing_product_images: {
        Args: Record<PropertyKey, never>
        Returns: {
          missing_image: boolean
          product_id: string
          slug: string
        }[]
      }
      create_user_order:
        | {
            Args: {
              p_account_link: string
              p_coupon_code?: string
              p_package_label: string
              p_payment_method: string
              p_product_slug: string
              p_trx_id?: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_account_link: string
              p_coupon_code?: string
              p_package_label: string
              p_payment_method: string
              p_product_slug: string
              p_redeem_code?: string
              p_trx_id?: string
            }
            Returns: Json
          }
      create_wallet_topup: {
        Args: {
          p_amount: number
          p_method: string
          p_sender: string
          p_trx_id: string
        }
        Returns: Json
      }
      decrement_product_stock: {
        Args: { p_actor?: string; p_product_slug: string; p_reason?: string }
        Returns: number
      }
      generate_referral_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_my_referrals: {
        Args: { _user_id: string }
        Returns: {
          bonus_amount: number
          created_at: string
          id: string
          referred_name: string
          referred_spent: number
          rewarded_at: string
          spend_threshold: number
          status: string
        }[]
      }
      is_admin: { Args: { _uid: string }; Returns: boolean }
      normalize_package_prices: { Args: { packages: Json }; Returns: Json }
      partner_wallet_debit: {
        Args: { _amount: number; _partner_id: string; _reference: string }
        Returns: number
      }
      record_admin_attempt: {
        Args: { _device_id: string; _email: string; _ok: boolean }
        Returns: Json
      }
      redeem_discount_percent: { Args: { p_value: string }; Returns: number }
      try_credit_wallet_topup: { Args: { _trx_key: string }; Returns: Json }
      validate_coupon: {
        Args: { p_amount: number; p_code: string }
        Returns: Json
      }
      validate_redeem_discount: {
        Args: { p_amount: number; p_code: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "viewer"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "viewer"],
    },
  },
} as const
