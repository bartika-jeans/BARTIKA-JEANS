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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      store_videos: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_visible: boolean
          position: number
          poster_url: string | null
          product_id: string | null
          public_id: string
          title: string
          video_url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_visible?: boolean
          position?: number
          poster_url?: string | null
          product_id?: string | null
          public_id: string
          title: string
          video_url: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_visible?: boolean
          position?: number
          poster_url?: string | null
          product_id?: string | null
          public_id?: string
          title?: string
          video_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_videos_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_entries: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          kind: string
          note: string | null
          points: number
          sale_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          kind: string
          note?: string | null
          points: number
          sale_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          kind?: string
          note?: string | null
          points?: number
          sale_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_entries_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      store_credit_entries: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          customer_id: string
          exchange_id: string | null
          id: string
          kind: string
          note: string | null
          sale_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          exchange_id?: string | null
          id?: string
          kind: string
          note?: string | null
          sale_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          exchange_id?: string | null
          id?: string
          kind?: string
          note?: string | null
          sale_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_credit_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_credit_entries_exchange_id_fkey"
            columns: ["exchange_id"]
            isOneToOne: false
            referencedRelation: "exchanges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_credit_entries_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json
          entity_id: string | null
          entity_type: string
          id: number
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          entity_id?: string | null
          entity_type: string
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          entity_id?: string | null
          entity_type?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_sessions: {
        Row: {
          closed_at: string | null
          counted_cash: number | null
          expected_cash: number | null
          id: string
          opened_at: string
          opening_cash: number
          seller_id: string
          status: string
          variance: number | null
        }
        Insert: {
          closed_at?: string | null
          counted_cash?: number | null
          expected_cash?: number | null
          id?: string
          opened_at?: string
          opening_cash?: number
          seller_id: string
          status?: string
          variance?: number | null
        }
        Update: {
          closed_at?: string | null
          counted_cash?: number | null
          expected_cash?: number | null
          id?: string
          opened_at?: string
          opening_cash?: number
          seller_id?: string
          status?: string
          variance?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_sessions_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_credit_accounts: {
        Row: {
          credit_limit: number
          customer_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          credit_limit?: number
          customer_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          credit_limit?: number
          customer_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_credit_accounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_credit_accounts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          created_at: string
          email: string | null
          id: string
          location_url: string | null
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          email?: string | null
          id?: string
          location_url?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          email?: string | null
          id?: string
          location_url?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      exchange_items: {
        Row: {
          exchange_id: string
          id: string
          original_sale_item_id: string | null
          quantity: number
          replacement_variant_id: string | null
          returned_variant_id: string
        }
        Insert: {
          exchange_id: string
          id?: string
          original_sale_item_id?: string | null
          quantity: number
          replacement_variant_id?: string | null
          returned_variant_id: string
        }
        Update: {
          exchange_id?: string
          id?: string
          original_sale_item_id?: string | null
          quantity?: number
          replacement_variant_id?: string | null
          returned_variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exchange_items_exchange_id_fkey"
            columns: ["exchange_id"]
            isOneToOne: false
            referencedRelation: "exchanges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchange_items_original_sale_item_id_fkey"
            columns: ["original_sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchange_items_replacement_variant_id_fkey"
            columns: ["replacement_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchange_items_replacement_variant_id_fkey"
            columns: ["replacement_variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
          {
            foreignKeyName: "exchange_items_returned_variant_id_fkey"
            columns: ["returned_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchange_items_returned_variant_id_fkey"
            columns: ["returned_variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      exchange_settlements: {
        Row: {
          amount: number
          cash_session_id: string | null
          created_at: string
          created_by: string
          direction: string
          exchange_id: string
          id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          reference: string | null
        }
        Insert: {
          amount: number
          cash_session_id?: string | null
          created_at?: string
          created_by: string
          direction: string
          exchange_id: string
          id?: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Update: {
          amount?: number
          cash_session_id?: string | null
          created_at?: string
          created_by?: string
          direction?: string
          exchange_id?: string
          id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exchange_settlements_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchange_settlements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchange_settlements_exchange_id_fkey"
            columns: ["exchange_id"]
            isOneToOne: false
            referencedRelation: "exchanges"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_cancellations: {
        Row: {
          cancelled_at: string
          cancelled_by: string | null
          cash_session_id: string | null
          crossed_closed_day: boolean
          id: string
          invoice_number: number
          reason: string
          refund_amount: number
          refund_method: Database["public"]["Enums"]["payment_method"] | null
          reversed: Json
          sale_id: string
        }
        Insert: {
          cancelled_at?: string
          cancelled_by?: string | null
          cash_session_id?: string | null
          crossed_closed_day?: boolean
          id?: string
          invoice_number: number
          reason: string
          refund_amount?: number
          refund_method?: Database["public"]["Enums"]["payment_method"] | null
          reversed?: Json
          sale_id: string
        }
        Update: {
          cancelled_at?: string
          cancelled_by?: string | null
          cash_session_id?: string | null
          crossed_closed_day?: boolean
          id?: string
          invoice_number?: number
          reason?: string
          refund_amount?: number
          refund_method?: Database["public"]["Enums"]["payment_method"] | null
          reversed?: Json
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_cancellations_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      exchanges: {
        Row: {
          created_at: string
          created_by: string | null
          exchange_type: string
          id: string
          original_sale_id: string
          price_difference: number
          reason: string
          status: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          exchange_type?: string
          id?: string
          original_sale_id: string
          price_difference?: number
          reason: string
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          exchange_type?: string
          id?: string
          original_sale_id?: string
          price_difference?: number
          reason?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "exchanges_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exchanges_original_sale_id_fkey"
            columns: ["original_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          ends_at: string | null
          is_active: boolean
          kind: string
          max_uses: number | null
          min_total: number
          starts_at: string | null
          used_count: number
          value: number
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          is_active?: boolean
          kind: string
          max_uses?: number | null
          min_total?: number
          starts_at?: string | null
          used_count?: number
          value: number
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          is_active?: boolean
          kind?: string
          max_uses?: number | null
          min_total?: number
          starts_at?: string | null
          used_count?: number
          value?: number
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          cash_session_id: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
        }
        Insert: {
          amount: number
          cash_session_id?: string | null
          category: string
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
        }
        Update: {
          amount?: number
          cash_session_id?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
        }
        Relationships: [
          {
            foreignKeyName: "expenses_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory: {
        Row: {
          quantity: number
          reserved_quantity: number
          updated_at: string
          variant_id: string
        }
        Insert: {
          quantity?: number
          reserved_quantity?: number
          updated_at?: string
          variant_id: string
        }
        Update: {
          quantity?: number
          reserved_quantity?: number
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: true
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: true
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      manager_permissions: {
        Row: {
          created_at: string
          granted_by: string
          permission_key: string
          user_id: string
        }
        Insert: {
          created_at?: string
          granted_by: string
          permission_key: string
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string
          permission_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "manager_permissions_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manager_permissions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      online_order_items: {
        Row: {
          barcode_snapshot: string
          color_snapshot: string | null
          created_at: string
          id: string
          image_url_snapshot: string | null
          line_total: number
          order_id: string
          out_of_stock: boolean
          product_name_snapshot: string
          quantity: number
          size_snapshot: string | null
          unit_cost_snapshot: number | null
          unit_price: number
          variant_id: string
        }
        Insert: {
          barcode_snapshot?: string
          color_snapshot?: string | null
          created_at?: string
          id?: string
          image_url_snapshot?: string | null
          line_total: number
          order_id: string
          product_name_snapshot: string
          quantity: number
          size_snapshot?: string | null
          unit_cost_snapshot?: number | null
          unit_price: number
          variant_id: string
        }
        Update: {
          barcode_snapshot?: string
          color_snapshot?: string | null
          created_at?: string
          id?: string
          image_url_snapshot?: string | null
          line_total?: number
          order_id?: string
          product_name_snapshot?: string
          quantity?: number
          size_snapshot?: string | null
          unit_cost_snapshot?: number | null
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "online_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      online_order_payments: {
        Row: {
          amount: number
          cash_session_id: string | null
          created_at: string
          created_by: string
          id: string
          idempotency_key: string
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          reference: string | null
        }
        Insert: {
          amount: number
          cash_session_id?: string | null
          created_at?: string
          created_by: string
          id?: string
          idempotency_key: string
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Update: {
          amount?: number
          cash_session_id?: string | null
          created_at?: string
          created_by?: string
          id?: string
          idempotency_key?: string
          order_id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "online_order_payments_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      online_order_refunds: {
        Row: {
          amount: number
          cash_session_id: string | null
          created_at: string
          created_by: string
          id: string
          idempotency_key: string
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          reference: string | null
        }
        Insert: {
          amount: number
          cash_session_id?: string | null
          created_at?: string
          created_by: string
          id?: string
          idempotency_key: string
          order_id: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Update: {
          amount?: number
          cash_session_id?: string | null
          created_at?: string
          created_by?: string
          id?: string
          idempotency_key?: string
          order_id?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "online_order_refunds_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_refunds_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_order_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      online_orders: {
        Row: {
          created_at: string
          customer_id: string | null
          customer_name: string
          customer_notes: string | null
          customer_phone: string
          delivery_address: string | null
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_location_url: string | null
          delivery_method: string
          deposit_confirmed_at: string | null
          deposit_declared: number | null
          deposit_percent_snapshot: number
          deposit_proof_url: string | null
          deposit_reference: string | null
          deposit_required: number
          deposit_status: string
          deposit_submitted_at: string | null
          due: number
          expires_at: string
          id: string
          idempotency_key: string
          order_number: number
          paid: number
          payment_preference: string
          payment_status: string
          shipping_amount: number
          shipping_company_id: string | null
          shipping_company_name_snapshot: string | null
          shipping_zone_id: string | null
          shipping_zone_name_snapshot: string | null
          status: string
          subtotal: number
          total: number | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          customer_id?: string | null
          customer_name: string
          customer_notes?: string | null
          customer_phone: string
          delivery_address?: string | null
          delivery_lat?: number | null
          delivery_lng?: number | null
          delivery_location_url?: string | null
          delivery_method: string
          deposit_confirmed_at?: string | null
          deposit_declared?: number | null
          deposit_percent_snapshot?: number
          deposit_proof_url?: string | null
          deposit_reference?: string | null
          deposit_required?: number
          deposit_status?: string
          deposit_submitted_at?: string | null
          due?: number
          expires_at?: string
          id?: string
          idempotency_key: string
          order_number?: number
          paid?: number
          payment_preference?: string
          payment_status?: string
          shipping_amount?: number
          shipping_company_id?: string | null
          shipping_company_name_snapshot?: string | null
          shipping_zone_id?: string | null
          shipping_zone_name_snapshot?: string | null
          status?: string
          subtotal: number
          total?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          customer_name?: string
          customer_notes?: string | null
          customer_phone?: string
          delivery_address?: string | null
          delivery_lat?: number | null
          delivery_lng?: number | null
          delivery_location_url?: string | null
          delivery_method?: string
          deposit_confirmed_at?: string | null
          deposit_declared?: number | null
          deposit_percent_snapshot?: number
          deposit_proof_url?: string | null
          deposit_reference?: string | null
          deposit_required?: number
          deposit_status?: string
          deposit_submitted_at?: string | null
          due?: number
          expires_at?: string
          id?: string
          idempotency_key?: string
          order_number?: number
          paid?: number
          payment_preference?: string
          payment_status?: string
          shipping_amount?: number
          shipping_company_id?: string | null
          shipping_company_name_snapshot?: string | null
          shipping_zone_id?: string | null
          shipping_zone_name_snapshot?: string | null
          status?: string
          subtotal?: number
          total?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "online_orders_shipping_company_id_fkey"
            columns: ["shipping_company_id"]
            isOneToOne: false
            referencedRelation: "shipping_companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "online_orders_shipping_zone_id_fkey"
            columns: ["shipping_zone_id"]
            isOneToOne: false
            referencedRelation: "shipping_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          cash_session_id: string | null
          created_at: string
          id: string
          idempotency_key: string | null
          layaway_id: string | null
          method: Database["public"]["Enums"]["payment_method"]
          reference: string | null
          sale_id: string
        }
        Insert: {
          amount: number
          cash_session_id?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          layaway_id?: string | null
          method: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
          sale_id: string
        }
        Update: {
          amount?: number
          cash_session_id?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          layaway_id?: string | null
          method?: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      product_costs: {
        Row: {
          cost_price: number
          product_id: string
          updated_at: string
        }
        Insert: {
          cost_price: number
          product_id: string
          updated_at?: string
        }
        Update: {
          cost_price?: number
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_costs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_costs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "seller_catalog"
            referencedColumns: ["product_id"]
          },
        ]
      }
      product_colours: {
        Row: {
          code: string
          color: string
          created_at: string
          id: string
          product_id: string
        }
        Insert: {
          code: string
          color: string
          created_at?: string
          id?: string
          product_id: string
        }
        Update: {
          code?: string
          color?: string
          created_at?: string
          id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_colours_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_images: {
        Row: {
          color: string | null
          created_at: string
          id: string
          position: number
          product_id: string
          public_id: string | null
          url: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          position?: number
          product_id: string
          public_id?: string | null
          url: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          position?: number
          product_id?: string
          public_id?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_images_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          availability: string
          barcode: string
          color: string | null
          created_at: string
          id: string
          product_id: string
          size: string | null
        }
        Insert: {
          availability?: string
          barcode: string
          color?: string | null
          created_at?: string
          id?: string
          product_id: string
          size?: string | null
        }
        Update: {
          availability?: string
          barcode?: string
          color?: string | null
          created_at?: string
          id?: string
          product_id?: string
          size?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["product_id"]
          },
        ]
      }
      products: {
        Row: {
          category: string
          product_type: string | null
          style: string | null
          created_at: string
          description: string | null
          description_en: string | null
          id: string
          image_public_id: string | null
          image_url: string | null
          is_active: boolean
          name: string
          name_en: string | null
          sale_price: number
          sku: string
          updated_at: string
        }
        Insert: {
          category?: string
          product_type?: string | null
          style?: string | null
          created_at?: string
          description?: string | null
          description_en?: string | null
          id?: string
          image_public_id?: string | null
          image_url?: string | null
          is_active?: boolean
          name: string
          name_en?: string | null
          sale_price: number
          sku: string
          updated_at?: string
        }
        Update: {
          category?: string
          product_type?: string | null
          style?: string | null
          created_at?: string
          description?: string | null
          description_en?: string | null
          id?: string
          image_public_id?: string | null
          image_url?: string | null
          is_active?: boolean
          name?: string
          name_en?: string | null
          sale_price?: number
          sku?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          id: string
          is_active: boolean
          max_discount_percent: number
          role: Database["public"]["Enums"]["app_role"]
        }
        Insert: {
          created_at?: string
          full_name?: string
          id: string
          is_active?: boolean
          max_discount_percent?: number
          role?: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          created_at?: string
          full_name?: string
          id?: string
          is_active?: boolean
          max_discount_percent?: number
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      purchase_invoices: {
        Row: {
          created_at: string
          created_by: string | null
          due: number
          id: string
          invoice_reference: string | null
          paid: number
          status: string
          subtotal: number
          supplier_id: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          due?: number
          id?: string
          invoice_reference?: string | null
          paid?: number
          status?: string
          subtotal?: number
          supplier_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          due?: number
          id?: string
          invoice_reference?: string | null
          paid?: number
          status?: string
          subtotal?: number
          supplier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_invoices_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_items: {
        Row: {
          id: string
          purchase_id: string
          quantity: number
          unit_cost: number
          variant_id: string
        }
        Insert: {
          id?: string
          purchase_id: string
          quantity: number
          unit_cost: number
          variant_id: string
        }
        Update: {
          id?: string
          purchase_id?: string
          quantity?: number
          unit_cost?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      sale_item_costs: {
        Row: {
          sale_item_id: string
          unit_cost_snapshot: number
        }
        Insert: {
          sale_item_id: string
          unit_cost_snapshot: number
        }
        Update: {
          sale_item_id?: string
          unit_cost_snapshot?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_item_costs_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: true
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_items: {
        Row: {
          barcode_snapshot: string
          discount_amount: number
          id: string
          line_total: number
          product_name_snapshot: string
          quantity: number
          sale_id: string
          unit_price: number
          variant_id: string
        }
        Insert: {
          barcode_snapshot: string
          discount_amount?: number
          id?: string
          line_total: number
          product_name_snapshot: string
          quantity: number
          sale_id: string
          unit_price: number
          variant_id: string
        }
        Update: {
          barcode_snapshot?: string
          discount_amount?: number
          id?: string
          line_total?: number
          product_name_snapshot?: string
          quantity?: number
          sale_id?: string
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      sales: {
        Row: {
          coupon_code: string | null
          coupon_discount: number
          cash_session_id: string | null
          created_at: string
          customer_id: string | null
          discount_amount: number
          discount_percent: number
          due: number
          id: string
          idempotency_key: string
          invoice_number: number
          paid: number
          seller_id: string
          shipping_amount: number
          source_online_order_id: string | null
          status: Database["public"]["Enums"]["sale_status"]
          subtotal: number
          total: number
        }
        Insert: {
          coupon_code?: string | null
          coupon_discount?: number
          cash_session_id?: string | null
          created_at?: string
          customer_id?: string | null
          discount_amount?: number
          discount_percent?: number
          due?: number
          id?: string
          idempotency_key: string
          invoice_number?: never
          paid?: number
          seller_id: string
          shipping_amount?: number
          source_online_order_id?: string | null
          status?: Database["public"]["Enums"]["sale_status"]
          subtotal: number
          total: number
        }
        Update: {
          coupon_code?: string | null
          coupon_discount?: number
          cash_session_id?: string | null
          created_at?: string
          customer_id?: string | null
          discount_amount?: number
          discount_percent?: number
          due?: number
          id?: string
          idempotency_key?: string
          invoice_number?: never
          paid?: number
          seller_id?: string
          shipping_amount?: number
          source_online_order_id?: string | null
          status?: Database["public"]["Enums"]["sale_status"]
          subtotal?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_source_online_order_id_fkey"
            columns: ["source_online_order_id"]
            isOneToOne: false
            referencedRelation: "online_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_companies: {
        Row: {
          contact_phone: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          tracking_url_template: string | null
          updated_at: string
        }
        Insert: {
          contact_phone?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          tracking_url_template?: string | null
          updated_at?: string
        }
        Update: {
          contact_phone?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          tracking_url_template?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      shipping_zones: {
        Row: {
          company_id: string
          created_at: string
          fee: number
          free_shipping_threshold: number | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          company_id: string
          created_at?: string
          fee?: number
          free_shipping_threshold?: number | null
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          fee?: number
          free_shipping_threshold?: number | null
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipping_zones_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "shipping_companies"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          actor_id: string | null
          created_at: string
          id: string
          movement_type: Database["public"]["Enums"]["stock_movement_type"]
          quantity_delta: number
          reason: string
          reference_id: string | null
          variant_id: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: string
          movement_type: Database["public"]["Enums"]["stock_movement_type"]
          quantity_delta: number
          reason?: string
          reference_id?: string | null
          variant_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: string
          movement_type?: Database["public"]["Enums"]["stock_movement_type"]
          quantity_delta?: number
          reason?: string
          reference_id?: string | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      stocktake_items: {
        Row: {
          actual_quantity: number
          id: string
          reason: string | null
          stocktake_id: string
          system_quantity: number
          variant_id: string
        }
        Insert: {
          actual_quantity: number
          id?: string
          reason?: string | null
          stocktake_id: string
          system_quantity: number
          variant_id: string
        }
        Update: {
          actual_quantity?: number
          id?: string
          reason?: string | null
          stocktake_id?: string
          system_quantity?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stocktake_items_stocktake_id_fkey"
            columns: ["stocktake_id"]
            isOneToOne: false
            referencedRelation: "stocktakes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktake_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktake_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "seller_catalog"
            referencedColumns: ["variant_id"]
          },
        ]
      }
      layaway_items: {
        Row: {
          id: string
          layaway_id: string
          quantity: number
          unit_price: number
          variant_id: string
        }
        Insert: {
          id?: string
          layaway_id: string
          quantity: number
          unit_price: number
          variant_id: string
        }
        Update: {
          id?: string
          layaway_id?: string
          quantity?: number
          unit_price?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "layaway_items_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaway_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      layaway_orders: {
        Row: {
          completed_sale_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          deposit_amount: number
          due_date: string
          id: string
          notes: string | null
          status: string
          total_amount: number
        }
        Insert: {
          completed_sale_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          deposit_amount?: number
          due_date: string
          id?: string
          notes?: string | null
          status?: string
          total_amount: number
        }
        Update: {
          completed_sale_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          deposit_amount?: number
          due_date?: string
          id?: string
          notes?: string | null
          status?: string
          total_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "layaway_orders_completed_sale_id_fkey"
            columns: ["completed_sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "layaway_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      layaway_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          id: string
          layaway_id: string
          method: Database["public"]["Enums"]["payment_method"]
          reference: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          id?: string
          layaway_id: string
          method: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          id?: string
          layaway_id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "layaway_payments_layaway_id_fkey"
            columns: ["layaway_id"]
            isOneToOne: false
            referencedRelation: "layaway_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      stocktakes: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          status: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          status?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "stocktakes_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktakes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      store_settings: {
        Row: {
          address: string | null
          deposit_minimum: number
          deposit_percent: number
          exchange_days: number
          facebook_url: string | null
          id: number
          loyalty_point_value: number
          loyalty_points_per_100: number
          instagram_url: string | null
          instapay_ipa: string | null
          instapay_url: string | null
          logo_url: string | null
          phone: string | null
          quick_discount_percent: number
          receipt_config: Json
          store_name: string
          store_name_ar: string
          tiktok_url: string | null
          youtube_url: string | null
          telegram_url: string | null
          x_url: string | null
          maps_url: string | null
          maps_lat: number | null
          maps_lng: number | null
          whatsapp_url: string | null
          whatsapp_number: string | null
        }
        Insert: {
          address?: string | null
          deposit_minimum?: number
          deposit_percent?: number
          loyalty_point_value?: number
          loyalty_points_per_100?: number
          exchange_days?: number
          facebook_url?: string | null
          id?: number
          instagram_url?: string | null
          instapay_ipa?: string | null
          instapay_url?: string | null
          logo_url?: string | null
          phone?: string | null
          quick_discount_percent?: number
          receipt_config?: Json
          store_name?: string
          store_name_ar?: string
          tiktok_url?: string | null
          youtube_url?: string | null
          telegram_url?: string | null
          x_url?: string | null
          maps_url?: string | null
          maps_lat?: number | null
          maps_lng?: number | null
          whatsapp_url?: string | null
          whatsapp_number?: string | null
        }
        Update: {
          address?: string | null
          deposit_minimum?: number
          deposit_percent?: number
          loyalty_point_value?: number
          loyalty_points_per_100?: number
          exchange_days?: number
          facebook_url?: string | null
          id?: number
          instagram_url?: string | null
          instapay_ipa?: string | null
          instapay_url?: string | null
          logo_url?: string | null
          phone?: string | null
          quick_discount_percent?: number
          receipt_config?: Json
          store_name?: string
          store_name_ar?: string
          tiktok_url?: string | null
          youtube_url?: string | null
          telegram_url?: string | null
          x_url?: string | null
          maps_url?: string | null
          maps_lat?: number | null
          maps_lng?: number | null
          whatsapp_url?: string | null
          whatsapp_number?: string | null
        }
        Relationships: []
      }
      supplier_payments: {
        Row: {
          amount: number
          cash_session_id: string | null
          created_at: string
          created_by: string
          id: string
          idempotency_key: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          purchase_invoice_id: string
          reference: string | null
          supplier_id: string
        }
        Insert: {
          amount: number
          cash_session_id?: string | null
          created_at?: string
          created_by: string
          id?: string
          idempotency_key: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          purchase_invoice_id: string
          reference?: string | null
          supplier_id: string
        }
        Update: {
          amount?: number
          cash_session_id?: string | null
          created_at?: string
          created_by?: string
          id?: string
          idempotency_key?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          purchase_invoice_id?: string
          reference?: string | null
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_payments_cash_session_id_fkey"
            columns: ["cash_session_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payments_purchase_invoice_id_fkey"
            columns: ["purchase_invoice_id"]
            isOneToOne: false
            referencedRelation: "purchase_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          created_at: string
          id: string
          name: string
          phone: string | null
        }
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          name: string
          phone?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      customer_loyalty: {
        Row: {
          customer_id: string | null
          last_movement_at: string | null
          points: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "loyalty_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_store_credit: {
        Row: {
          balance: number | null
          customer_id: string | null
          last_movement_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "store_credit_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_catalog: {
        Row: {
          barcode: string | null
          category: string | null
          color: string | null
          product_id: string | null
          product_name: string | null
          sale_price: number | null
          size: string | null
          sku: string | null
          stock: number | null
          variant_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      add_expense:
        | {
            Args: {
              p_amount: number
              p_category: string
              p_description: string
              p_method: Database["public"]["Enums"]["payment_method"]
            }
            Returns: string
          }
        | {
            Args: {
              p_amount: number
              p_cash_session_id: string
              p_category: string
              p_description: string
              p_method: Database["public"]["Enums"]["payment_method"]
            }
            Returns: string
          }
      add_product_with_variant: {
        Args: {
          p_barcode?: string
          p_category: string
          p_color?: string
          p_cost_price: number
          p_name: string
          p_opening_quantity?: number
          p_sale_price: number
          p_size?: string
          p_sku: string
        }
        Returns: Json
      }
      add_product_with_variants: {
        Args: {
          p_category: string
          p_cost_price: number
          p_name: string
          p_sale_price: number
          p_sku: string
          p_variants: Json
        }
        Returns: Json
      }
      add_product_variants: {
        Args: { p_product_id: string; p_variants: Json }
        Returns: Json
      }
      approve_stocktake: { Args: { p_stocktake_id: string }; Returns: Json }
      adjust_stock: {
        Args: { p_variant_id: string; p_delta: number; p_reason?: string }
        Returns: Json
      }
      normalize_coupon_code: {
        Args: { p_code: string }
        Returns: string
      }
      validate_coupon: {
        Args: { p_code: string; p_subtotal: number }
        Returns: Json
      }
      cash_session_expected: {
        Args: { p_session_id: string }
        Returns: Json
      }
      close_cash_session: {
        Args: { p_counted_cash: number; p_session_id: string }
        Returns: Json
      }
      collect_sale_due: {
        Args: {
          p_amount: number
          p_idempotency_key: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_reference: string
          p_sale_id: string
        }
        Returns: Json
      }
      set_customer_credit_limit: {
        Args: { p_customer_id: string; p_credit_limit: number }
        Returns: number
      }
      create_customer: {
        Args: {
          p_address?: string | null
          p_credit_limit?: number
          p_email?: string | null
          p_name: string
          p_notes?: string | null
          p_phone?: string | null
        }
        Returns: string
      }
      create_online_order: {
        Args: {
          p_customer_name: string
          p_customer_notes: string
          p_customer_phone: string
          p_delivery_address: string
          p_delivery_method: string
          p_idempotency_key: string
          p_items: Json
          p_payment_preference: string
          p_shipping_zone_id: string | null
        }
        Returns: Json
      }
      add_layaway_payment: {
        Args: {
          p_amount: number
          p_layaway_id: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_reference?: string
        }
        Returns: Json
      }
      cancel_layaway: {
        Args: { p_layaway_id: string; p_reason?: string }
        Returns: Json
      }
      complete_layaway: {
        Args: { p_layaway_id: string }
        Returns: Json
      }
      create_layaway: {
        Args: {
          p_customer_id: string
          p_deposit?: number
          p_due_date: string
          p_items: Json
          p_notes?: string
        }
        Returns: Json
      }
      create_sale: {
        Args: {
          p_customer_phone?: string
          p_discount_percent?: number
          p_device_code?: string | null
          p_idempotency_key: string
          p_invoice_number?: number
          p_items: Json
          p_payments: Json
        }
        Returns: Json
      }
      expire_stale_online_orders: { Args: never; Returns: number }
      ensure_open_cash_session: {
        Args: { p_seller?: string | null }
        Returns: string
      }
      get_public_checkout_settings: {
        Args: never
        Returns: { deposit_percent: number }[]
      }
      attach_online_order_details: {
        Args: {
          p_idempotency_key: string
          p_lat?: number | null
          p_lng?: number | null
          p_location_url?: string | null
          p_deposit_reference?: string | null
          p_deposit_proof_url?: string | null
        }
        Returns: Json
      }
      confirm_online_order_deposit: {
        Args: {
          p_order_id: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_reference: string
          p_idempotency_key: string
        }
        Returns: Json
      }
      set_sale_offline_ref: {
        Args: { p_ref: string; p_sale_id: string }
        Returns: undefined
      }
      set_sale_customer_name: {
        Args: { p_name: string; p_sale_id: string }
        Returns: undefined
      }
      get_financial_report: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      get_financial_report_filtered: {
        Args: {
          p_from: string
          p_to: string
          p_category?: string | null
          p_type?: string | null
          p_style?: string | null
        }
        Returns: Json
      }
      get_public_catalog: {
        Args: never
        Returns: {
          availability: string
          category: string
          product_type: string | null
          style: string | null
          color: string | null
          image_url: string | null
          product_id: string
          product_name: string
          product_name_en: string | null
          product_sku: string
          sale_price: number
          size: string | null
          variant_id: string
        }[]
      }
      get_public_instapay_settings: {
        Args: never
        Returns: {
          instapay_ipa: string
          instapay_url: string
        }[]
      }
      get_public_order_invoice: {
        Args: { p_order_number: number; p_key: string }
        Returns: Record<string, unknown> | null
      }
      get_public_shipping_options: {
        Args: never
        Returns: {
          fee: number
          free_shipping_threshold: number
          shipping_company_id: string
          shipping_company_name: string
          shipping_zone_id: string
          shipping_zone_name: string
        }[]
      }
      get_public_store_settings: {
        Args: never
        Returns: {
          address: string
          facebook_url: string
          instagram_url: string
          logo_url: string
          phone: string
          store_name: string
          store_name_ar: string
          tiktok_url: string
          whatsapp_url: string
        }[]
      }
      has_permission: { Args: { p_permission: string }; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      open_cash_session: { Args: { p_opening_cash?: number }; Returns: string }
      process_sale_exchange: {
        Args: {
          p_exchange_type: string
          p_items: Json
          p_original_sale_id: string
          p_reason: string
          p_settlement_method?: Database["public"]["Enums"]["payment_method"]
          p_settlement_reference?: string
        }
        Returns: Json
      }
      receive_purchase: {
        Args: {
          p_items: Json
          p_paid?: number
          p_reference: string
          p_supplier_id: string
        }
        Returns: Json
      }
      record_online_order_payment: {
        Args: {
          p_amount: number
          p_cash_session_id?: string
          p_idempotency_key?: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_reference: string
        }
        Returns: Json
      }
      record_online_order_refund: {
        Args: {
          p_amount: number
          p_cash_session_id?: string
          p_idempotency_key?: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_reference: string
        }
        Returns: Json
      }
      record_supplier_payment: {
        Args: {
          p_amount: number
          p_cash_session_id?: string
          p_idempotency_key?: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_purchase_invoice_id: string
          p_reference: string
        }
        Returns: Json
      }
      set_manager_permissions: {
        Args: { p_manager_id: string; p_permission_keys: string[] }
        Returns: Json
      }
      fulfill_online_order: {
        Args: {
          p_order_id: string
          p_price_override?: number | null
          p_discount_amount?: number
          p_discount_percent?: number
          p_collect_amount?: number
          p_collect_method?: string
          p_collect_reference?: string | null
        }
        Returns: Json
      }
      set_online_order_status: {
        Args: { p_order_id: string; p_status: string }
        Returns: Json
      }
      set_stocktake_count: {
        Args: {
          p_actual_quantity: number
          p_reason?: string
          p_stocktake_id: string
          p_variant_id: string
        }
        Returns: undefined
      }
      start_stocktake: { Args: { p_notes?: string }; Returns: string }
      apply_offline_product: {
        Args: {
          p_barcode?: string | null
          p_category?: string
          p_color?: string | null
          p_cost_price: number
          p_key: string
          p_name: string
          p_quantity?: number
          p_sale_price: number
          p_size?: string | null
          p_sku: string
        }
        Returns: Json
      }
      apply_offline_product_update: {
        Args: {
          p_expected_sale_price: number
          p_key: string
          p_name: string
          p_product_id: string
          p_sale_price: number
        }
        Returns: Json
      }
      apply_stock_adjustment: {
        Args: {
          p_delta: number
          p_expected_quantity?: number | null
          p_key: string
          p_reason?: string
          p_variant_id: string
        }
        Returns: Json
      }
      reserve_invoice_block: {
        Args: { p_device_code: string; p_size?: number }
        Returns: Json
      }
      cancel_sale: {
        Args: {
          p_refund_method?: Database["public"]["Enums"]["payment_method"]
          p_reason: string
          p_sale_id: string
        }
        Returns: Json
      }
      void_sale: {
        Args: { p_reason: string; p_sale_id: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "seller" | "manager"
      payment_method: "cash" | "instapay" | "visa" | "store_credit" | "loyalty_points"
      sale_status: "completed" | "void"
      stock_movement_type:
        | "opening"
        | "purchase"
        | "sale"
        | "exchange_in"
        | "exchange_out"
        | "damage"
        | "adjustment"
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
      app_role: ["admin", "seller", "manager"],
      payment_method: ["cash", "instapay", "visa"],
      sale_status: ["completed", "void"],
      stock_movement_type: [
        "opening",
        "purchase",
        "sale",
        "exchange_in",
        "exchange_out",
        "damage",
        "adjustment",
      ],
    },
  },
} as const
