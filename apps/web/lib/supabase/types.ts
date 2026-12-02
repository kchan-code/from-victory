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
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      // FV-13: hand-added. Confirm shape via `supabase gen types typescript
      // --linked` after `supabase db push` applies
      // 20260611000000_auth_rate_limit_events.sql to the linked project.
      // Content-free; bucket column holds HMAC digests only (never raw PII).
      auth_rate_limit_events: {
        Row: {
          id: string
          bucket: string
          action: string
          created_at: string
        }
        Insert: {
          id?: string
          bucket: string
          action: string
          created_at?: string
        }
        Update: {
          id?: string
          bucket?: string
          action?: string
          created_at?: string
        }
        Relationships: []
      }
      // FV-790: hand-added. Service-role-only alert-email dedup + daily cap.
      ops_alert_dedup: {
        Row: {
          alert_key: string
          last_sent_at: string
          suppressed_count: number
        }
        Insert: {
          alert_key: string
          last_sent_at: string
          suppressed_count?: number
        }
        Update: {
          alert_key?: string
          last_sent_at?: string
          suppressed_count?: number
        }
        Relationships: []
      }
      ops_alert_daily: {
        Row: {
          day: string
          sent_count: number
          suppressed_count: number
        }
        Insert: {
          day: string
          sent_count?: number
          suppressed_count?: number
        }
        Update: {
          day?: string
          sent_count?: number
          suppressed_count?: number
        }
        Relationships: []
      }
      // FV-14: hand-added. Confirm shape via `supabase gen types typescript
      // --linked` after `supabase db push` applies
      // 20260607000000_account_deletion_audit.sql to the linked project.
      // No foreign keys in the migration (by design — see table comment).
      account_deletion_events: {
        Row: {
          athletes_deleted: number | null
          actor_parent_id: string
          created_at: string
          event_type: string
          id: string
          target_athlete_id: string | null
        }
        Insert: {
          athletes_deleted?: number | null
          actor_parent_id: string
          created_at?: string
          event_type: string
          id?: string
          target_athlete_id?: string | null
        }
        Update: {
          athletes_deleted?: number | null
          actor_parent_id?: string
          created_at?: string
          event_type?: string
          id?: string
          target_athlete_id?: string | null
        }
        Relationships: []
      }
      // FV-69: hand-added. Confirm shape via `supabase gen types typescript
      // --linked` after `supabase db push` applies
      // 20260613060000_access_grants.sql to the linked project.
      access_grants: {
        Row: {
          id: string
          parent_id: string
          granted_by: string | null
          reason: string | null
          expires_at: string | null
          revoked_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          parent_id: string
          granted_by?: string | null
          reason?: string | null
          expires_at?: string | null
          revoked_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          parent_id?: string
          granted_by?: string | null
          reason?: string | null
          expires_at?: string | null
          revoked_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "access_grants_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "access_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      activity_events: {
        Row: {
          athlete_id: string
          audio_mode: string | null
          event_name: string
          id: number
          meta: Json | null
          network_mode: string | null
          occurred_at: string
          sport: string | null
          surface: string | null
        }
        Insert: {
          athlete_id: string
          audio_mode?: string | null
          event_name: string
          meta?: Json | null
          network_mode?: string | null
          occurred_at?: string
          sport?: string | null
          surface?: string | null
        }
        Update: {
          athlete_id?: string
          audio_mode?: string | null
          event_name?: string
          meta?: Json | null
          network_mode?: string | null
          occurred_at?: string
          sport?: string | null
          surface?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_events_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      // FV-415: hand-added (table Row was never present pre-reshape; the RPC
      // type below was the only entry). Confirm shape via `supabase gen types
      // typescript --linked` after `supabase db push` applies
      // 20260711000000_activity_rollup_reshape.sql to the linked project.
      // Service-role-only: RLS enabled, no policies. event_name IS NULL rows
      // are the exact all-events distinct (DAU/WAU/MAU); non-NULL rows are
      // per-event volume/active. No FK — this is a pure aggregate, no PII.
      activity_rollup: {
        Row: {
          active_athletes: number
          event_count: number
          event_name: string | null
          grain: string
          period_start: string
          updated_at: string
        }
        Insert: {
          active_athletes: number
          event_count: number
          event_name?: string | null
          grain: string
          period_start: string
          updated_at?: string
        }
        Update: {
          active_athletes?: number
          event_count?: number
          event_name?: string | null
          grain?: string
          period_start?: string
          updated_at?: string
        }
        Relationships: []
      }
      // FV-749: hand-added. Marker only: a keyed one-way digest (computed by the app; no athlete
      // id in the database) already counted for the UTC month. No sport/selections/timestamps. Service-role-only: RLS on, no policies.
      pregame_selection_contributors: {
        Row: {
          marker: string
          period_start: string
          pick_count: number
        }
        Insert: {
          marker: string
          period_start: string
          pick_count?: number
        }
        Update: {
          marker?: string
          period_start?: string
          pick_count?: number
        }
        Relationships: []
      }
      // FV-724: hand-added. Confirm via `supabase gen types typescript
      // --linked` after 20261113120000_pregame_selection_counts.sql is applied.
      // Monthly totals per pregame option (FV-749): selection_count = all picks,
      // athlete_count = distinct athletes (no account identifier, no row timestamps). Read ONLY via
      // read_pregame_selection_counts(). Service-role-only: RLS enabled, no
      // policies. period_start = first day of the UTC month.
      pregame_selection_counts: {
        Row: {
          athlete_count: number
          athletes_2plus: number
          athletes_4plus: number
          athletes_8plus: number
          dimension: string
          period_start: string
          selection_count: number
          sport: string
          value: string
        }
        Insert: {
          athlete_count?: number
          athletes_2plus?: number
          athletes_4plus?: number
          athletes_8plus?: number
          dimension: string
          period_start: string
          selection_count: number
          sport: string
          value: string
        }
        Update: {
          athlete_count?: number
          athletes_2plus?: number
          athletes_4plus?: number
          athletes_8plus?: number
          dimension?: string
          period_start?: string
          selection_count?: number
          sport?: string
          value?: string
        }
        Relationships: []
      }
      // FV-570: hand-added. Confirm shape via `supabase gen types typescript
      // --linked` after `supabase db push` applies
      // 20260911120000_apple_provider_access.sql to the linked project.
      apple_subscriptions: {
        Row: {
          id: string
          payer_id: string
          environment: string
          original_transaction_id: string
          product_id: string
          status: string
          expires_at: string
          grace_period_expires_at: string | null
          auto_renew_status: boolean
          // FV-602: hand-added (20260924120000_apple_pending_renewal_product.sql).
          // Null = "same as product_id" (no scheduled renewal-product change).
          auto_renew_product_id: string | null
          app_account_token: string
          last_signed_date: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          payer_id: string
          environment: string
          original_transaction_id: string
          product_id: string
          status: string
          expires_at: string
          grace_period_expires_at?: string | null
          auto_renew_status?: boolean
          auto_renew_product_id?: string | null
          app_account_token: string
          last_signed_date: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          payer_id?: string
          environment?: string
          original_transaction_id?: string
          product_id?: string
          status?: string
          expires_at?: string
          grace_period_expires_at?: string | null
          auto_renew_status?: boolean
          auto_renew_product_id?: string | null
          app_account_token?: string
          last_signed_date?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "apple_subscriptions_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      // FV-570: hand-added. Confirm shape via `supabase gen types typescript
      // --linked` after `supabase db push` applies
      // 20260911120000_apple_provider_access.sql to the linked project.
      // Service-role-only: RLS enabled, no policies (see migration comment).
      apple_purchase_tokens: {
        Row: {
          payer_id: string
          token: string
          created_at: string
        }
        Insert: {
          payer_id: string
          token?: string
          created_at?: string
        }
        Update: {
          payer_id?: string
          token?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "apple_purchase_tokens_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      // FV-570: hand-added. Confirm shape via `supabase gen types typescript
      // --linked` after `supabase db push` applies
      // 20260911120000_apple_provider_access.sql to the linked project.
      // Service-role-only: RLS enabled, no policies. KC-gated allowlist —
      // see migration comment.
      apple_sandbox_testers: {
        Row: {
          payer_id: string
          note: string | null
          added_at: string
        }
        Insert: {
          payer_id: string
          note?: string | null
          added_at?: string
        }
        Update: {
          payer_id?: string
          note?: string | null
          added_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "apple_sandbox_testers_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      // FV-660: hand-added (20261111120000_google_play_provider_access.sql).
      // Client roles may SELECT only product_id, base_plan_id, status,
      // expires_at, auto_renewing of their OWN rows (column-level grant) —
      // never select("*"). All writes are service-role.
      google_subscriptions: {
        Row: {
          id: string
          payer_id: string
          purchase_token: string
          product_id: string
          base_plan_id: string
          status: string
          expires_at: string | null
          auto_renewing: boolean
          is_test_purchase: boolean
          obfuscated_account_id: string | null
          linked_purchase_token: string | null
          acknowledged: boolean
          offer_id: string | null
          last_verified_at: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          payer_id: string
          purchase_token: string
          product_id: string
          base_plan_id: string
          status: string
          expires_at?: string | null
          auto_renewing?: boolean
          is_test_purchase?: boolean
          obfuscated_account_id?: string | null
          linked_purchase_token?: string | null
          acknowledged?: boolean
          offer_id?: string | null
          last_verified_at: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          payer_id?: string
          purchase_token?: string
          product_id?: string
          base_plan_id?: string
          status?: string
          expires_at?: string | null
          auto_renewing?: boolean
          is_test_purchase?: boolean
          obfuscated_account_id?: string | null
          linked_purchase_token?: string | null
          acknowledged?: boolean
          offer_id?: string | null
          last_verified_at?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_subscriptions_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      // FV-660: hand-added. Service-role-only: RLS enabled, no policies.
      google_purchase_bindings: {
        Row: {
          payer_id: string
          binding_id: string
          created_at: string
        }
        Insert: {
          payer_id: string
          binding_id?: string
          created_at?: string
        }
        Update: {
          payer_id?: string
          binding_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_purchase_bindings_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      // FV-660: hand-added. Service-role-only allowlist, empty by default.
      google_license_testers: {
        Row: {
          payer_id: string
          note: string | null
          created_at: string
        }
        Insert: {
          payer_id: string
          note?: string | null
          created_at?: string
        }
        Update: {
          payer_id?: string
          note?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_license_testers_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      athlete_sessions: {
        Row: {
          athlete_id: string
          catalog_id: string
          completed_at: string | null
          created_at: string
          id: string
          started_at: string
          updated_at: string
        }
        Insert: {
          athlete_id: string
          catalog_id: string
          completed_at?: string | null
          created_at?: string
          id?: string
          started_at?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          catalog_id?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          started_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "athlete_sessions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "athlete_sessions_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "training_sessions_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      device_pairings: {
        Row: {
          athlete_id: string
          // FV-177: hand-edited rename code → code_sha256 (hex sha256 of the
          // raw pairing code). Confirm shape via `supabase gen types
          // typescript --linked` after `supabase db push` applies
          // 20260614040000_hash_pairing_codes.sql to the linked project.
          code_sha256: string
          consumed_at: string | null
          created_at: string
          created_by: string
          expires_at: string
          // FV-630: hand-added (20261106120000_athlete_invitations.sql).
          purpose: "invite" | "recovery"
        }
        Insert: {
          athlete_id: string
          // FV-177: see Row comment above.
          code_sha256: string
          consumed_at?: string | null
          created_at?: string
          created_by: string
          expires_at: string
          purpose?: "invite" | "recovery"
        }
        Update: {
          athlete_id?: string
          // FV-177: see Row comment above.
          code_sha256?: string
          consumed_at?: string | null
          created_at?: string
          created_by?: string
          expires_at?: string
          purpose?: "invite" | "recovery"
        }
        Relationships: [
          {
            foreignKeyName: "device_pairings_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "device_pairings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_entries: {
        Row: {
          athlete_id: string
          athlete_session_id: string
          content: string
          created_at: string
          id: string
          updated_at: string
        }
        Insert: {
          athlete_id: string
          athlete_session_id: string
          content: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          athlete_session_id?: string
          content?: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_entries_athlete_session_id_fkey"
            columns: ["athlete_session_id"]
            isOneToOne: true
            referencedRelation: "athlete_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_athlete_links: {
        Row: {
          athlete_id: string
          created_at: string
          parent_id: string
          // FV-585 (KC decision D2): seat-selection flag — see
          // 20260918090000_seat_selection.sql's column comment.
          seat_active: boolean
        }
        Insert: {
          athlete_id: string
          created_at?: string
          parent_id: string
          seat_active?: boolean
        }
        Update: {
          athlete_id?: string
          created_at?: string
          parent_id?: string
          seat_active?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "parent_athlete_links_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_athlete_links_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          birthdate: string | null
          created_at: string
          // FV-448: 13-25 expansion arc, D5 turn-18 deferral mitigation.
          // True when a parent-created role='athlete' row belonged to
          // someone already 18+ (by birthdate) at parent-creation time.
          // Written once at insert by createAthlete / createAthleteDirect;
          // never updated afterward. Not exposed to any client role — the
          // column-restricted SELECT grant on profiles (20260708120000)
          // deliberately omits it; service_role only. Seeds the future
          // FV-450 turn-18 consent/takeover flow.
          // Regenerate via 'supabase gen types --linked' after migration
          // 20260721020000_created_as_adult_by_parent.sql is applied.
          created_as_adult_by_parent: boolean
          // FV-226: parent rows only. null on athlete rows (constraint).
          // When true, parent is excluded from the weekly digest send.
          digest_opt_out: boolean | null
          // FV-226: parent rows only. null on athlete rows (constraint).
          // UUID used as the unsubscribe link token in digest emails.
          digest_unsubscribe_token: string | null
          first_name: string
          id: string
          role: string
          // FV-27: regenerate via 'supabase gen types --linked' after the
          // migration 20260602000000_athlete_sport.sql is applied to prod.
          // Athlete rows: 'hockey' | 'basketball'. Parent rows: null.
          sport: string | null
          // FV-33: regenerate via 'supabase gen types --linked' after migration
          // 20260603120000_athlete_sport_selected_at.sql is applied to prod.
          // First-run signal: NULL until the athlete affirmatively picks a sport.
          sport_selected_at: string | null
// FV-240: coarse self-reported next-game date for athlete rows.
          // NULL when "not sure" or cleared by the cron after a game-day send.
          // NEVER surfaced in parent-facing queries (explicit column selects there).
          // Regenerate via 'supabase gen types --linked' after migration
          // 20260612140000_next_game_on.sql is applied to prod.
          next_game_on: string | null
          // FV-228: athlete personalization quiz. Nullable — skipped or not yet set.
          // Never surfaced on the parent dashboard.
          position: string | null
          focus_area: string | null
          // FV-320: athlete-only username for any-device sign-in. Nullable
          // (athletes without a username yet + all parent rows). Lowercase,
          // 3-20 chars, [a-z0-9_]. Case-insensitive uniqueness enforced by
          // lower(username) partial index. Owner-only readable via the
          // get_own_username() security-definer function; FV-251 tracks
          // DB-level column-privilege hardening on the parent-select path.
          // Regenerate via 'supabase gen types --linked' after
          // 20260624000000_athlete_username.sql is applied to prod.
          username: string | null
          updated_at: string
        }
        Insert: {
          birthdate?: string | null
          created_at?: string
          // FV-448: see Row comment above. Defaults false; server-role writes.
          created_as_adult_by_parent?: boolean
          // FV-226: see Row comment above.
          digest_opt_out?: boolean | null
          // FV-226: see Row comment above.
          digest_unsubscribe_token?: string | null
          first_name: string
          id: string
          role: string
          // FV-27: see Row comment above.
          sport?: string | null
          // FV-33: see Row comment above.
          sport_selected_at?: string | null
// FV-240: see Row comment above. (migration 20260612140000)
          next_game_on?: string | null
          // FV-228: see Row comment above.
          position?: string | null
          focus_area?: string | null
          // FV-320: see Row comment above. Service-role writes only.
          username?: string | null
          updated_at?: string
        }
        Update: {
          birthdate?: string | null
          created_at?: string
          // FV-448: see Row comment above. Service-role writes only.
          created_as_adult_by_parent?: boolean
          // FV-226: see Row comment above.
          digest_opt_out?: boolean | null
          // FV-226: see Row comment above.
          digest_unsubscribe_token?: string | null
          first_name?: string
          id?: string
          role?: string
          // FV-27: see Row comment above.
          sport?: string | null
          // FV-33: see Row comment above.
          sport_selected_at?: string | null
// FV-240: see Row comment above. (migration 20260612140000)
          next_game_on?: string | null
          // FV-228: see Row comment above.
          position?: string | null
          focus_area?: string | null
          // FV-320: see Row comment above. Service-role writes only.
          username?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      safety_events: {
        Row: {
          athlete_id: string
          athlete_session_id: string
          category: string
          detected_at: string
          id: string
        }
        Insert: {
          athlete_id: string
          athlete_session_id: string
          category: string
          detected_at?: string
          id?: string
        }
        Update: {
          athlete_id?: string
          athlete_session_id?: string
          category?: string
          detected_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "safety_events_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "safety_events_athlete_session_id_fkey"
            columns: ["athlete_session_id"]
            isOneToOne: false
            referencedRelation: "athlete_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          last_stripe_event_at: string | null
          parent_id: string
          price_id: string | null
          status: string
          stripe_customer_id: string
          stripe_subscription_id: string | null
          updated_at: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          last_stripe_event_at?: string | null
          parent_id: string
          price_id?: string | null
          status: string
          stripe_customer_id: string
          stripe_subscription_id?: string | null
          updated_at?: string
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          last_stripe_event_at?: string | null
          parent_id?: string
          price_id?: string | null
          status?: string
          stripe_customer_id?: string
          stripe_subscription_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      // FV-751: hand-added (20261117163000_fv751_stripe_customers.sql).
      // Service-role-only payer -> Stripe customer mirror used to clean up
      // abandoned checkout customers without creating placeholder subscription rows.
      stripe_customers: {
        Row: {
          payer_id: string
          stripe_customer_id: string
          created_at: string
        }
        Insert: {
          payer_id: string
          stripe_customer_id: string
          created_at?: string
        }
        Update: {
          payer_id?: string
          stripe_customer_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stripe_customers_payer_id_fkey"
            columns: ["payer_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      training_sessions_catalog: {
        Row: {
          created_at: string
          day_number: number
          id: string
          journal_prompt: string
          mental_skill_md: string
          scripture_ref: string
          scripture_text: string
          sport: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          day_number: number
          id?: string
          journal_prompt: string
          mental_skill_md: string
          scripture_ref: string
          scripture_text: string
          sport?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          day_number?: number
          id?: string
          journal_prompt?: string
          mental_skill_md?: string
          scripture_ref?: string
          scripture_text?: string
          sport?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      // FV-164: hand-added. Run `supabase db push` then
      // `supabase gen types typescript --linked > apps/web/lib/supabase/types.ts`
      // after the migration 20260612130000_push_subscriptions.sql is applied.
      // One row per athlete (athlete_id PK); endpoint/p256dh/auth are device
      // push keys — never log or expose to the client outside of the save action.
      push_subscriptions: {
        Row: {
          athlete_id: string
          endpoint: string
          p256dh: string
          auth: string
          reminder_hour: number
          timezone: string
          last_sent_on: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          athlete_id: string
          endpoint: string
          p256dh: string
          auth: string
          reminder_hour: number
          timezone: string
          last_sent_on?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          endpoint?: string
          p256dh?: string
          auth?: string
          reminder_hour?: number
          timezone?: string
          last_sent_on?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist_signups: {
        Row: {
          created_at: string
          email: string
          id: string
          name: string
          note: string | null
          role: string
          sport: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          name: string
          note?: string | null
          role: string
          sport: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          name?: string
          note?: string | null
          role?: string
          sport?: string
        }
        Relationships: []
      }
    }
    Views: {
      athlete_session_metadata: {
        Row: {
          athlete_id: string | null
          last_completed_at: string | null
          sessions_completed: number | null
          sessions_started: number | null
        }
        Relationships: [
          {
            foreignKeyName: "athlete_sessions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      // FV-630: hand-added (20261106120000_athlete_invitations.sql). The first
      // three are service-role only; get_athlete_invite_statuses is
      // authenticated (scoped to auth.uid()'s linked athletes, metadata only).
      issue_athlete_invite: {
        Args: {
          p_parent_id: string
          p_athlete_id: string
          p_code_sha256: string
          p_invite_expires_at: string
          p_recovery_expires_at: string
        }
        Returns: {
          purpose: "invite" | "recovery"
          expires_at: string
        }[]
      }
      // FV-790: hand-added. Atomic alert-email limiter; returns
      // 'send' | 'duplicate' | 'capped'. service_role only.
      claim_ops_alert: {
        Args: { p_key: string; p_dedup_seconds: number; p_daily_cap: number }
        Returns: string
      }
      claim_athlete_invite: {
        Args: {
          p_code_sha256: string
          p_username: string | null
        }
        Returns: {
          athlete_id: string
          purpose: "invite" | "recovery"
          username: string
          consumed_at: string
        }[]
      }
      release_athlete_invite: {
        Args: {
          p_code_sha256: string
          p_consumed_at: string
          p_clear_username: boolean
        }
        Returns: boolean
      }
      get_athlete_invite_statuses: {
        Args: Record<string, never>
        Returns: {
          athlete_id: string
          account_ready: boolean
          signed_in_before: boolean
          pending_purpose: "invite" | "recovery" | null
          pending_expires_at: string | null
        }[]
      }
      // FV-671: hand-added (20261112100000_fv671_pending_accounts.sql). The
      // pending-account lock functions (spec §5.2). complete_pending_profile and
      // cancel_my_pending_account are `authenticated` and act only on auth.uid();
      // reaper_mark and finalize_pending_deletion are service_role only.
      complete_pending_profile: {
        Args: {
          p_role: "parent" | "adult_athlete"
          p_first_name: string
          p_birthdate?: string | null
          p_sport?: string | null
        }
        Returns: "created" | "already_complete" | "reject_underage"
      }
      cancel_my_pending_account: {
        Args: Record<string, never>
        Returns: "marked" | "not_pending"
      }
      reaper_mark: {
        Args: { p_user_id: string }
        Returns: "marked" | "not_pending"
      }
      finalize_pending_deletion: {
        Args: { p_user_id: string }
        Returns: "no_tombstone" | "not_pending" | "deleted"
      }
      // FV-164: SECURITY DEFINER RPC called by the cron route (service-role only).
      // Execute is revoked from anon + authenticated in the migration.
      due_push_reminders: {
        Args: Record<string, never>
        Returns: {
          athlete_id: string
          endpoint: string
          p256dh: string
          auth: string
          timezone: string
        }[]
      }
      // FV-240: SECURITY DEFINER RPC called by the cron route (service-role only).
      // Returns opted-in athletes whose next_game_on = today AND local hour 15-16.
      // No last_sent_on gate (dedupe via next_game_on clear after send).
      // Execute revoked from public, anon, and authenticated.
      // Regenerate via 'supabase gen types --linked' after migration
      // 20260612140000_next_game_on.sql is applied to prod.
      due_game_day_reminders: {
        Args: Record<string, never>
        Returns: {
          athlete_id: string
          endpoint: string
          p256dh: string
          auth: string
          timezone: string
        }[]
      }
      // FV-361: SECURITY DEFINER self-read RPC. Returns the calling
      // athlete's own position + focus_area — the safe read path now that
      // direct column SELECT on profiles.position / profiles.focus_area is
      // revoked from authenticated + anon (closes the FV-251 gap).
      // Regenerate via 'supabase gen types --linked' after migration
      // 20260708120000_athlete_private_columns_grant_hardening.sql is
      // applied to prod.
      get_own_personalization: {
        Args: Record<string, never>
        Returns: {
          position: string | null
          focus_area: string | null
        }[]
      }
      // FV-415: SECURITY DEFINER RPC called by the prune-activity-events cron
      // route (service-role only) to UPSERT day/week/month aggregates into
      // activity_rollup BEFORE the raw prune (GROUPING SETS — also emits the
      // event_name-IS-NULL all-events row per FV-415 part 2's reshape).
      // Returns the number of rollup rows affected. Execute revoked from
      // public, anon, and authenticated. Regenerate via 'supabase gen types
      // typescript --linked' after migration
      // 20260711000000_activity_rollup_reshape.sql is applied to prod.
      rollup_activity_events: {
        Args: { retention_days?: number }
        Returns: number
      }
      // FV-749: hand-added. selection_count +1 per pair always; athlete_count +1
      // only for pairs whose keyed digest marker is newly claimed this month.
      // p_selections = [{ dimension, value, marker }]. p_period must be the
      // current UTC month's first day (else 0, nothing written). The database
      // never receives an athlete id. Returns cells written. service_role only.
      // FV-749: hand-added. Retention: deletes closed-month markers and
      // closed-month cells with athlete_count below 10; returns rows deleted. service_role only.
      // FV-774: hand-added. Deletes contact_form throttle rows in
      // auth_rate_limit_events older than 2 hours; returns rows deleted. service_role only.
      prune_contact_form_rate_limit_events: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      // FV-775: hand-added. Deletes auth_rate_limit_events rows of every action
      // older than 2 hours; returns rows deleted. service_role only.
      prune_rate_limit_events: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      prune_pregame_selection_totals: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_pregame_selections: {
        Args: { p_period: string; p_sport: string; p_selections: Json }
        Returns: number
      }
      // FV-749: hand-added. The ONLY sanctioned read path for
      // pregame_selection_counts: closed months only, cells whose
      // distinct-athlete count (athlete_count) >= greatest(p_min_athletes, 10). service_role only.
      read_pregame_selection_counts: {
        Args: { p_min_athletes?: number }
        Returns: {
          period_start: string
          sport: string
          dimension: string
          value: string
          selection_count: number
          athlete_count: number
          athletes_2plus: number
          athletes_4plus: number
          athletes_8plus: number
        }[]
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
