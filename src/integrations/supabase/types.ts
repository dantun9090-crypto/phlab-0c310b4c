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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      analytics_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          path: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          path?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          path?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      app_config: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      articles: {
        Row: {
          body: string
          created_at: string
          excerpt: string | null
          id: string
          published: boolean
          slug: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          excerpt?: string | null
          id?: string
          published?: boolean
          slug: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          excerpt?: string | null
          id?: string
          published?: boolean
          slug?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      firestore_backups: {
        Row: {
          collection_ids: string[]
          completed_at: string | null
          error: string | null
          id: string
          metadata: NonNullable<Json>
          operation_name: string | null
          output_uri_prefix: string
          run_id: string
          started_at: string
          status: string
          triggered_by: string
        }
        ComputedFields: never
        Insert: {
          collection_ids?: string[]
          completed_at?: string | null
          error?: string | null
          id?: string
          metadata?: NonNullable<Json>
          operation_name?: string | null
          output_uri_prefix: string
          run_id: string
          started_at?: string
          status?: string
          triggered_by?: string
        }
        Update: {
          collection_ids?: string[]
          completed_at?: string | null
          error?: string | null
          id?: string
          metadata?: NonNullable<Json>
          operation_name?: string | null
          output_uri_prefix?: string
          run_id?: string
          started_at?: string
          status?: string
          triggered_by?: string
        }
        Relationships: []
      }
      lab_tests: {
        Row: {
          avg_mass: number | null
          avg_purity: number | null
          batch: string | null
          cap_color: string | null
          created_at: string
          id: string
          is_public: boolean
          lab_source: string | null
          label_mg: string | null
          mass_1: number | null
          mass_2: number | null
          product: string
          purity_1: number | null
          purity_2: number | null
          test_date: string | null
          test_link: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avg_mass?: never
          avg_purity?: never
          batch?: string | null
          cap_color?: string | null
          created_at?: string
          id?: string
          is_public?: boolean
          lab_source?: string | null
          label_mg?: string | null
          mass_1?: number | null
          mass_2?: number | null
          product: string
          purity_1?: number | null
          purity_2?: number | null
          test_date?: string | null
          test_link?: string | null
          updated_at?: string
        }
        Update: {
          avg_mass?: never
          avg_purity?: never
          batch?: string | null
          cap_color?: string | null
          created_at?: string
          id?: string
          is_public?: boolean
          lab_source?: string | null
          label_mg?: string | null
          mass_1?: number | null
          mass_2?: number | null
          product?: string
          purity_1?: number | null
          purity_2?: number | null
          test_date?: string | null
          test_link?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      monitor_alert_state: {
        Row: {
          alerts_sent: number
          host: string
          last_alert_at: string
          last_reason: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alerts_sent?: number
          host: string
          last_alert_at?: string
          last_reason?: string | null
          updated_at?: string
        }
        Update: {
          alerts_sent?: number
          host?: string
          last_alert_at?: string
          last_reason?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      monitor_head_get_log: {
        Row: {
          alerts: NonNullable<Json>
          asset_samples: Json | null
          assets_ok: number | null
          assets_total: number | null
          created_at: string
          get_attempts: number | null
          get_duration_ms: number | null
          get_headers: Json | null
          get_status: string | null
          had_alert: boolean
          has_module_entry: boolean | null
          head_attempts: number | null
          head_duration_ms: number | null
          head_headers: Json | null
          head_status: string | null
          host: string
          html_bytes: number | null
          html_snippet: string | null
          id: string
          info: NonNullable<Json>
          missing_bundles: NonNullable<Json>
          run_url: string
          source: string
        }
        ComputedFields: never
        Insert: {
          alerts?: NonNullable<Json>
          asset_samples?: Json | null
          assets_ok?: number | null
          assets_total?: number | null
          created_at?: string
          get_attempts?: number | null
          get_duration_ms?: number | null
          get_headers?: Json | null
          get_status?: string | null
          had_alert?: boolean
          has_module_entry?: boolean | null
          head_attempts?: number | null
          head_duration_ms?: number | null
          head_headers?: Json | null
          head_status?: string | null
          host: string
          html_bytes?: number | null
          html_snippet?: string | null
          id?: string
          info?: NonNullable<Json>
          missing_bundles?: NonNullable<Json>
          run_url?: string
          source?: string
        }
        Update: {
          alerts?: NonNullable<Json>
          asset_samples?: Json | null
          assets_ok?: number | null
          assets_total?: number | null
          created_at?: string
          get_attempts?: number | null
          get_duration_ms?: number | null
          get_headers?: Json | null
          get_status?: string | null
          had_alert?: boolean
          has_module_entry?: boolean | null
          head_attempts?: number | null
          head_duration_ms?: number | null
          head_headers?: Json | null
          head_status?: string | null
          host?: string
          html_bytes?: number | null
          html_snippet?: string | null
          id?: string
          info?: NonNullable<Json>
          missing_bundles?: NonNullable<Json>
          run_url?: string
          source?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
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
      wallid_alert_state: {
        Row: {
          active: boolean
          alert_type: string
          first_alert_at: string | null
          last_alert_at: string | null
          last_count: number
          last_digest_at: string | null
          last_resolved_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          alert_type: string
          first_alert_at?: string | null
          last_alert_at?: string | null
          last_count?: number
          last_digest_at?: string | null
          last_resolved_at?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          alert_type?: string
          first_alert_at?: string | null
          last_alert_at?: string | null
          last_count?: number
          last_digest_at?: string | null
          last_resolved_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      wallid_payments: {
        Row: {
          amount: number
          api_payment_id: string | null
          created_at: string
          currency: string
          customer_email: string | null
          id: string
          metadata: Json | null
          order_id: string
          payment_link: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          api_payment_id?: string | null
          created_at?: string
          currency?: string
          customer_email?: string | null
          id?: string
          metadata?: Json | null
          order_id: string
          payment_link?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          api_payment_id?: string | null
          created_at?: string
          currency?: string
          customer_email?: string | null
          id?: string
          metadata?: Json | null
          order_id?: string
          payment_link?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      wallid_rate_limits: {
        Row: {
          created_at: string
          id: number
          ip: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          ip: string
        }
        Update: {
          created_at?: string
          id?: number
          ip?: string
        }
        Relationships: []
      }
      wallid_webhook_attempts: {
        Row: {
          content_length: number | null
          duration_ms: number
          error_message: string | null
          event_count: number | null
          event_id_header: string | null
          http_status: number
          id: string
          ip: string | null
          notes: Json | null
          outcome: string
          received_at: string
          route: string
          sig_header_name: string | null
          timestamp_header: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          content_length?: number | null
          duration_ms: number
          error_message?: string | null
          event_count?: number | null
          event_id_header?: string | null
          http_status: number
          id?: string
          ip?: string | null
          notes?: Json | null
          outcome: string
          received_at?: string
          route?: string
          sig_header_name?: string | null
          timestamp_header?: string | null
          user_agent?: string | null
        }
        Update: {
          content_length?: number | null
          duration_ms?: number
          error_message?: string | null
          event_count?: number | null
          event_id_header?: string | null
          http_status?: number
          id?: string
          ip?: string | null
          notes?: Json | null
          outcome?: string
          received_at?: string
          route?: string
          sig_header_name?: string | null
          timestamp_header?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      wallid_webhook_duplicates: {
        Row: {
          api_payment_id: string | null
          created_at: string
          duplicate_received_at: string
          event_id: string
          id: string
          ip: string | null
          order_id: string | null
          original_processed_at: string | null
          payload_summary: Json | null
        }
        ComputedFields: never
        Insert: {
          api_payment_id?: string | null
          created_at?: string
          duplicate_received_at?: string
          event_id: string
          id?: string
          ip?: string | null
          order_id?: string | null
          original_processed_at?: string | null
          payload_summary?: Json | null
        }
        Update: {
          api_payment_id?: string | null
          created_at?: string
          duplicate_received_at?: string
          event_id?: string
          id?: string
          ip?: string | null
          order_id?: string | null
          original_processed_at?: string | null
          payload_summary?: Json | null
        }
        Relationships: []
      }
      wallid_webhook_events: {
        Row: {
          api_payment_id: string | null
          created_at: string
          event_id: string
          id: string
          occurred_at: string | null
          order_id: string | null
          processed_at: string
          raw: Json | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          api_payment_id?: string | null
          created_at?: string
          event_id: string
          id?: string
          occurred_at?: string | null
          order_id?: string | null
          processed_at?: string
          raw?: Json | null
          status?: string | null
        }
        Update: {
          api_payment_id?: string | null
          created_at?: string
          event_id?: string
          id?: string
          occurred_at?: string | null
          order_id?: string | null
          processed_at?: string
          raw?: Json | null
          status?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      monitor_head_get_summary: {
        Row: {
          host: string | null
          last_alerts: Json | null
          last_assets_ok: number | null
          last_assets_total: number | null
          last_checked_at: string | null
          last_get_ms: number | null
          last_get_status: string | null
          last_had_alert: boolean | null
          last_has_module_entry: boolean | null
          last_head_ms: number | null
          last_head_status: string | null
          last_html_bytes: number | null
          last_missing_bundles: Json | null
          last_run_url: string | null
          last_source: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      record_monitor_alert: {
        Args: { _host: string; _reason: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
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
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
