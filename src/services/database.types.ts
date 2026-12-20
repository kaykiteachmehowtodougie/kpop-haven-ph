// Generated from the approved Supabase development database.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  "public": {
      "Tables": {
        "artists": {
          "Row": {
            "id": string
            "name": string
          }
          "Insert": {
            "id"?: string
            "name": string
          }
          "Update": {
            "id"?: string
            "name"?: string
          }
          "Relationships": []
        }
        "branch_shipping_zones": {
          "Row": {
            "zone_id": string
            "branch_id": string
          }
          "Insert": {
            "zone_id": string
            "branch_id": string
          }
          "Update": {
            "zone_id"?: string
            "branch_id"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "branch_shipping_zones_branch_id_fkey"
            "columns": ["branch_id"]
            "isOneToOne": false
            "referencedRelation": "branches"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "branch_shipping_zones_zone_id_fkey"
            "columns": ["zone_id"]
            "isOneToOne": false
            "referencedRelation": "shipping_zones"
            "referencedColumns": ["id"]
          }
          ]
        }
        "branches": {
          "Row": {
            "id": string
            "code": string
            "name": string
            "delivery_priority": number
            "active": boolean
          }
          "Insert": {
            "id"?: string
            "code": string
            "name": string
            "delivery_priority": number
            "active"?: boolean
          }
          "Update": {
            "id"?: string
            "code"?: string
            "name"?: string
            "delivery_priority"?: number
            "active"?: boolean
          }
          "Relationships": []
        }
        "business_settings": {
          "Row": {
            "singleton": boolean
            "low_stock_threshold": number
            "electronic_expiry": string
            "pickup_hold": string
            "proof_review_sla": string | null
            "cash_expiry": string | null
          }
          "Insert": {
            "singleton"?: boolean
            "low_stock_threshold"?: number
            "electronic_expiry"?: string
            "pickup_hold"?: string
            "proof_review_sla"?: string | null
            "cash_expiry"?: string | null
          }
          "Update": {
            "singleton"?: boolean
            "low_stock_threshold"?: number
            "electronic_expiry"?: string
            "pickup_hold"?: string
            "proof_review_sla"?: string | null
            "cash_expiry"?: string | null
          }
          "Relationships": []
        }
        "cancellation_requests": {
          "Row": {
            "id": string
            "order_id": string
            "requested_by": string | null
            "reason": string
            "state": Database['public']['Enums']["request_state"]
            "created_at": string
          }
          "Insert": {
            "id"?: string
            "order_id": string
            "requested_by"?: string | null
            "reason": string
            "state"?: Database['public']['Enums']["request_state"]
            "created_at"?: string
          }
          "Update": {
            "id"?: string
            "order_id"?: string
            "requested_by"?: string | null
            "reason"?: string
            "state"?: Database['public']['Enums']["request_state"]
            "created_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "cancellation_requests_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          }
          ]
        }
        "categories": {
          "Row": {
            "id": string
            "slug": string
            "name": string
            "display_only": boolean
          }
          "Insert": {
            "id"?: string
            "slug": string
            "name": string
            "display_only"?: boolean
          }
          "Update": {
            "id"?: string
            "slug"?: string
            "name"?: string
            "display_only"?: boolean
          }
          "Relationships": []
        }
        "claim_evidence": {
          "Row": {
            "id": string
            "claim_id": string
            "object_name": string
            "created_at": string
          }
          "Insert": {
            "id"?: string
            "claim_id": string
            "object_name": string
            "created_at"?: string
          }
          "Update": {
            "id"?: string
            "claim_id"?: string
            "object_name"?: string
            "created_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "claim_evidence_claim_id_fkey"
            "columns": ["claim_id"]
            "isOneToOne": false
            "referencedRelation": "claims"
            "referencedColumns": ["id"]
          }
          ]
        }
        "claims": {
          "Row": {
            "id": string
            "order_id": string
            "reason": string
            "state": Database['public']['Enums']["request_state"]
            "inspected_by": string | null
            "inspected_at": string | null
            "inspection_result": string | null
            "created_at": string
          }
          "Insert": {
            "id"?: string
            "order_id": string
            "reason": string
            "state"?: Database['public']['Enums']["request_state"]
            "inspected_by"?: string | null
            "inspected_at"?: string | null
            "inspection_result"?: string | null
            "created_at"?: string
          }
          "Update": {
            "id"?: string
            "order_id"?: string
            "reason"?: string
            "state"?: Database['public']['Enums']["request_state"]
            "inspected_by"?: string | null
            "inspected_at"?: string | null
            "inspection_result"?: string | null
            "created_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "claims_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          }
          ]
        }
        "customer_addresses": {
          "Row": {
            "id": string
            "customer_id": string
            "label": string
            "address": Json
            "is_default": boolean
          }
          "Insert": {
            "id"?: string
            "customer_id": string
            "label": string
            "address": Json
            "is_default"?: boolean
          }
          "Update": {
            "id"?: string
            "customer_id"?: string
            "label"?: string
            "address"?: Json
            "is_default"?: boolean
          }
          "Relationships": [
            {
            "foreignKeyName": "customer_addresses_customer_id_fkey"
            "columns": ["customer_id"]
            "isOneToOne": false
            "referencedRelation": "customers"
            "referencedColumns": ["id"]
          }
          ]
        }
        "customers": {
          "Row": {
            "id": string
            "auth_user_id": string | null
            "display_name": string
            "email": string | null
            "phone": string | null
            "archived_at": string | null
            "favorite_artist": string
          }
          "Insert": {
            "id"?: string
            "auth_user_id"?: string | null
            "display_name": string
            "email"?: string | null
            "phone"?: string | null
            "archived_at"?: string | null
            "favorite_artist"?: string
          }
          "Update": {
            "id"?: string
            "auth_user_id"?: string | null
            "display_name"?: string
            "email"?: string | null
            "phone"?: string | null
            "archived_at"?: string | null
            "favorite_artist"?: string
          }
          "Relationships": []
        }
        "inventory": {
          "Row": {
            "branch_id": string
            "variant_id": string
            "on_hand": number
            "reserved": number
            "available": number | null
          }
          "Insert": {
            "branch_id": string
            "variant_id": string
            "on_hand"?: number
            "reserved"?: number
            "available"?: never
          }
          "Update": {
            "branch_id"?: string
            "variant_id"?: string
            "on_hand"?: number
            "reserved"?: number
            "available"?: never
          }
          "Relationships": [
            {
            "foreignKeyName": "inventory_branch_id_fkey"
            "columns": ["branch_id"]
            "isOneToOne": false
            "referencedRelation": "branches"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "inventory_variant_id_fkey"
            "columns": ["variant_id"]
            "isOneToOne": false
            "referencedRelation": "product_variants"
            "referencedColumns": ["id"]
          }
          ]
        }
        "inventory_movements": {
          "Row": {
            "id": string
            "branch_id": string
            "variant_id": string
            "order_id": string | null
            "actor_id": string | null
            "reason": string
            "on_hand_delta": number
            "reserved_delta": number
            "created_at": string
            "operation_key": string | null
            "return_claim_id": string | null
            "report_origin": string | null
          }
          "Insert": {
            "id"?: string
            "branch_id": string
            "variant_id": string
            "order_id"?: string | null
            "actor_id"?: string | null
            "reason": string
            "on_hand_delta": number
            "reserved_delta": number
            "created_at"?: string
            "operation_key"?: string | null
            "return_claim_id"?: string | null
            "report_origin"?: string | null
          }
          "Update": {
            "id"?: string
            "branch_id"?: string
            "variant_id"?: string
            "order_id"?: string | null
            "actor_id"?: string | null
            "reason"?: string
            "on_hand_delta"?: number
            "reserved_delta"?: number
            "created_at"?: string
            "operation_key"?: string | null
            "return_claim_id"?: string | null
            "report_origin"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "inventory_movements_branch_id_variant_id_fkey"
            "columns": ["branch_id","variant_id"]
            "isOneToOne": false
            "referencedRelation": "inventory"
            "referencedColumns": ["branch_id","variant_id"]
          },
            {
            "foreignKeyName": "inventory_movements_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "inventory_movements_return_claim_id_fkey"
            "columns": ["return_claim_id"]
            "isOneToOne": false
            "referencedRelation": "claims"
            "referencedColumns": ["id"]
          }
          ]
        }
        "inventory_reservations": {
          "Row": {
            "order_id": string
            "variant_id": string
            "branch_id": string
            "quantity": number
            "state": Database['public']['Enums']["hold_state"]
            "changed_at": string
          }
          "Insert": {
            "order_id": string
            "variant_id": string
            "branch_id": string
            "quantity": number
            "state"?: Database['public']['Enums']["hold_state"]
            "changed_at"?: string
          }
          "Update": {
            "order_id"?: string
            "variant_id"?: string
            "branch_id"?: string
            "quantity"?: number
            "state"?: Database['public']['Enums']["hold_state"]
            "changed_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "inventory_reservations_branch_id_variant_id_fkey"
            "columns": ["branch_id","variant_id"]
            "isOneToOne": false
            "referencedRelation": "inventory"
            "referencedColumns": ["branch_id","variant_id"]
          },
            {
            "foreignKeyName": "inventory_reservations_order_id_branch_id_fkey"
            "columns": ["order_id","branch_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id","branch_id"]
          },
            {
            "foreignKeyName": "inventory_reservations_order_id_variant_id_quantity_fkey"
            "columns": ["order_id","variant_id","quantity"]
            "isOneToOne": false
            "referencedRelation": "order_items"
            "referencedColumns": ["order_id","variant_id","quantity"]
          }
          ]
        }
        "notifications": {
          "Row": {
            "id": string
            "customer_id": string
            "order_id": string
            "event_key": string
            "kind": string
            "created_at": string
            "read_at": string | null
          }
          "Insert": {
            "id"?: string
            "customer_id": string
            "order_id": string
            "event_key": string
            "kind": string
            "created_at"?: string
            "read_at"?: string | null
          }
          "Update": {
            "id"?: string
            "customer_id"?: string
            "order_id"?: string
            "event_key"?: string
            "kind"?: string
            "created_at"?: string
            "read_at"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "notifications_customer_id_fkey"
            "columns": ["customer_id"]
            "isOneToOne": false
            "referencedRelation": "customers"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "notifications_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          }
          ]
        }
        "order_events": {
          "Row": {
            "id": string
            "order_id": string
            "actor_id": string | null
            "old_fulfillment": Database['public']['Enums']["fulfillment_state"] | null
            "new_fulfillment": Database['public']['Enums']["fulfillment_state"] | null
            "old_payment": Database['public']['Enums']["payment_state"] | null
            "new_payment": Database['public']['Enums']["payment_state"] | null
            "reason": string
            "occurred_at": string
          }
          "Insert": {
            "id"?: string
            "order_id": string
            "actor_id"?: string | null
            "old_fulfillment"?: Database['public']['Enums']["fulfillment_state"] | null
            "new_fulfillment"?: Database['public']['Enums']["fulfillment_state"] | null
            "old_payment"?: Database['public']['Enums']["payment_state"] | null
            "new_payment"?: Database['public']['Enums']["payment_state"] | null
            "reason": string
            "occurred_at"?: string
          }
          "Update": {
            "id"?: string
            "order_id"?: string
            "actor_id"?: string | null
            "old_fulfillment"?: Database['public']['Enums']["fulfillment_state"] | null
            "new_fulfillment"?: Database['public']['Enums']["fulfillment_state"] | null
            "old_payment"?: Database['public']['Enums']["payment_state"] | null
            "new_payment"?: Database['public']['Enums']["payment_state"] | null
            "reason"?: string
            "occurred_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "order_events_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          }
          ]
        }
        "order_items": {
          "Row": {
            "order_id": string
            "variant_id": string
            "name_snapshot": string
            "artist_snapshot": string | null
            "sku_snapshot": string
            "variant_snapshot": string
            "quantity": number
            "unit_price_centavos": number
          }
          "Insert": {
            "order_id": string
            "variant_id": string
            "name_snapshot": string
            "artist_snapshot"?: string | null
            "sku_snapshot": string
            "variant_snapshot": string
            "quantity": number
            "unit_price_centavos": number
          }
          "Update": {
            "order_id"?: string
            "variant_id"?: string
            "name_snapshot"?: string
            "artist_snapshot"?: string | null
            "sku_snapshot"?: string
            "variant_snapshot"?: string
            "quantity"?: number
            "unit_price_centavos"?: number
          }
          "Relationships": [
            {
            "foreignKeyName": "order_items_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": false
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "order_items_variant_id_fkey"
            "columns": ["variant_id"]
            "isOneToOne": false
            "referencedRelation": "product_variants"
            "referencedColumns": ["id"]
          }
          ]
        }
        "orders": {
          "Row": {
            "id": string
            "reference": string
            "customer_id": string | null
            "branch_id": string
            "placed_by": string | null
            "walk_in": boolean
            "method": Database['public']['Enums']["fulfillment_method"]
            "fulfillment": Database['public']['Enums']["fulfillment_state"]
            "payment": Database['public']['Enums']["payment_state"]
            "contact_snapshot": Json
            "destination_snapshot": Json
            "shipping_zone_id": string | null
            "shipping_rule_version": number
            "preferred_pickup_date": string | null
            "ready_at": string | null
            "ready_notice_issued_at": string | null
            "placed_at": string
            "unpaid_expires_at": string | null
            "subtotal_centavos": number
            "discount_centavos": number
            "shipping_centavos": number
            "total_centavos": number | null
            "voucher_snapshot": Json | null
            "report_origin": string | null
          }
          "Insert": {
            "id"?: string
            "reference"?: string
            "customer_id"?: string | null
            "branch_id": string
            "placed_by"?: string | null
            "walk_in"?: boolean
            "method": Database['public']['Enums']["fulfillment_method"]
            "fulfillment"?: Database['public']['Enums']["fulfillment_state"]
            "payment"?: Database['public']['Enums']["payment_state"]
            "contact_snapshot": Json
            "destination_snapshot": Json
            "shipping_zone_id"?: string | null
            "shipping_rule_version": number
            "preferred_pickup_date"?: string | null
            "ready_at"?: string | null
            "ready_notice_issued_at"?: string | null
            "placed_at"?: string
            "unpaid_expires_at"?: string | null
            "subtotal_centavos": number
            "discount_centavos"?: number
            "shipping_centavos"?: number
            "total_centavos"?: never
            "voucher_snapshot"?: Json | null
            "report_origin"?: string | null
          }
          "Update": {
            "id"?: string
            "reference"?: string
            "customer_id"?: string | null
            "branch_id"?: string
            "placed_by"?: string | null
            "walk_in"?: boolean
            "method"?: Database['public']['Enums']["fulfillment_method"]
            "fulfillment"?: Database['public']['Enums']["fulfillment_state"]
            "payment"?: Database['public']['Enums']["payment_state"]
            "contact_snapshot"?: Json
            "destination_snapshot"?: Json
            "shipping_zone_id"?: string | null
            "shipping_rule_version"?: number
            "preferred_pickup_date"?: string | null
            "ready_at"?: string | null
            "ready_notice_issued_at"?: string | null
            "placed_at"?: string
            "unpaid_expires_at"?: string | null
            "subtotal_centavos"?: number
            "discount_centavos"?: number
            "shipping_centavos"?: number
            "total_centavos"?: never
            "voucher_snapshot"?: Json | null
            "report_origin"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "orders_branch_id_fkey"
            "columns": ["branch_id"]
            "isOneToOne": false
            "referencedRelation": "branches"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "orders_customer_id_fkey"
            "columns": ["customer_id"]
            "isOneToOne": false
            "referencedRelation": "customers"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "orders_shipping_rule_version_fkey"
            "columns": ["shipping_rule_version"]
            "isOneToOne": false
            "referencedRelation": "shipping_rules"
            "referencedColumns": ["version"]
          },
            {
            "foreignKeyName": "orders_shipping_zone_id_fkey"
            "columns": ["shipping_zone_id"]
            "isOneToOne": false
            "referencedRelation": "shipping_zones"
            "referencedColumns": ["id"]
          }
          ]
        }
        "payment_events": {
          "Row": {
            "id": string
            "payment_id": string
            "kind": string
            "amount_centavos": number
            "transaction_reference": string
            "recorded_by": string | null
            "occurred_at": string
            "report_origin": string | null
          }
          "Insert": {
            "id"?: string
            "payment_id": string
            "kind": string
            "amount_centavos": number
            "transaction_reference": string
            "recorded_by"?: string | null
            "occurred_at"?: string
            "report_origin"?: string | null
          }
          "Update": {
            "id"?: string
            "payment_id"?: string
            "kind"?: string
            "amount_centavos"?: number
            "transaction_reference"?: string
            "recorded_by"?: string | null
            "occurred_at"?: string
            "report_origin"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "payment_events_payment_id_fkey"
            "columns": ["payment_id"]
            "isOneToOne": false
            "referencedRelation": "payments"
            "referencedColumns": ["id"]
          }
          ]
        }
        "payment_proofs": {
          "Row": {
            "id": string
            "payment_id": string
            "object_name": string
            "submitted_at": string
            "reviewed_at": string | null
            "reviewed_by": string | null
            "accepted": boolean | null
            "rejection_reason": string | null
            "submitted_reference": string | null
          }
          "Insert": {
            "id"?: string
            "payment_id": string
            "object_name": string
            "submitted_at"?: string
            "reviewed_at"?: string | null
            "reviewed_by"?: string | null
            "accepted"?: boolean | null
            "rejection_reason"?: string | null
            "submitted_reference"?: string | null
          }
          "Update": {
            "id"?: string
            "payment_id"?: string
            "object_name"?: string
            "submitted_at"?: string
            "reviewed_at"?: string | null
            "reviewed_by"?: string | null
            "accepted"?: boolean | null
            "rejection_reason"?: string | null
            "submitted_reference"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "payment_proofs_payment_id_fkey"
            "columns": ["payment_id"]
            "isOneToOne": false
            "referencedRelation": "payments"
            "referencedColumns": ["id"]
          }
          ]
        }
        "payments": {
          "Row": {
            "id": string
            "order_id": string
            "method": Database['public']['Enums']["payment_method"]
            "expected_centavos": number
            "created_at": string
          }
          "Insert": {
            "id"?: string
            "order_id": string
            "method": Database['public']['Enums']["payment_method"]
            "expected_centavos": number
            "created_at"?: string
          }
          "Update": {
            "id"?: string
            "order_id"?: string
            "method"?: Database['public']['Enums']["payment_method"]
            "expected_centavos"?: number
            "created_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "payments_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": true
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          }
          ]
        }
        "pickup_locations": {
          "Row": {
            "branch_id": string
            "address": string | null
            "hours": Json | null
            "enabled": boolean
            "cash_enabled": boolean
          }
          "Insert": {
            "branch_id": string
            "address"?: string | null
            "hours"?: Json | null
            "enabled"?: boolean
            "cash_enabled"?: boolean
          }
          "Update": {
            "branch_id"?: string
            "address"?: string | null
            "hours"?: Json | null
            "enabled"?: boolean
            "cash_enabled"?: boolean
          }
          "Relationships": [
            {
            "foreignKeyName": "pickup_locations_branch_id_fkey"
            "columns": ["branch_id"]
            "isOneToOne": true
            "referencedRelation": "branches"
            "referencedColumns": ["id"]
          }
          ]
        }
        "product_images": {
          "Row": {
            "id": string
            "product_id": string
            "variant_id": string | null
            "asset_path": string
            "alt": string
            "sort_order": number
          }
          "Insert": {
            "id"?: string
            "product_id": string
            "variant_id"?: string | null
            "asset_path": string
            "alt": string
            "sort_order"?: number
          }
          "Update": {
            "id"?: string
            "product_id"?: string
            "variant_id"?: string | null
            "asset_path"?: string
            "alt"?: string
            "sort_order"?: number
          }
          "Relationships": [
            {
            "foreignKeyName": "product_images_product_id_fkey"
            "columns": ["product_id"]
            "isOneToOne": false
            "referencedRelation": "products"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "product_images_variant_id_product_id_fkey"
            "columns": ["variant_id","product_id"]
            "isOneToOne": false
            "referencedRelation": "product_variants"
            "referencedColumns": ["id","product_id"]
          }
          ]
        }
        "product_variants": {
          "Row": {
            "id": string
            "product_id": string
            "sku": string
            "label": string
            "price_centavos": number
            "compare_at_centavos": number | null
            "is_default": boolean
            "sellable": boolean
            "report_origin": string | null
          }
          "Insert": {
            "id"?: string
            "product_id": string
            "sku": string
            "label": string
            "price_centavos": number
            "compare_at_centavos"?: number | null
            "is_default"?: boolean
            "sellable"?: boolean
            "report_origin"?: string | null
          }
          "Update": {
            "id"?: string
            "product_id"?: string
            "sku"?: string
            "label"?: string
            "price_centavos"?: number
            "compare_at_centavos"?: number | null
            "is_default"?: boolean
            "sellable"?: boolean
            "report_origin"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "product_variants_product_id_fkey"
            "columns": ["product_id"]
            "isOneToOne": false
            "referencedRelation": "products"
            "referencedColumns": ["id"]
          }
          ]
        }
        "products": {
          "Row": {
            "id": string
            "slug": string
            "name": string
            "category_id": string
            "artist_id": string | null
            "supplier_id": string | null
            "description": string
            "badge": string | null
            "featured": boolean
            "published": boolean
            "archived_at": string | null
            "report_origin": string | null
          }
          "Insert": {
            "id"?: string
            "slug": string
            "name": string
            "category_id": string
            "artist_id"?: string | null
            "supplier_id"?: string | null
            "description"?: string
            "badge"?: string | null
            "featured"?: boolean
            "published"?: boolean
            "archived_at"?: string | null
            "report_origin"?: string | null
          }
          "Update": {
            "id"?: string
            "slug"?: string
            "name"?: string
            "category_id"?: string
            "artist_id"?: string | null
            "supplier_id"?: string | null
            "description"?: string
            "badge"?: string | null
            "featured"?: boolean
            "published"?: boolean
            "archived_at"?: string | null
            "report_origin"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "products_artist_id_fkey"
            "columns": ["artist_id"]
            "isOneToOne": false
            "referencedRelation": "artists"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "products_category_id_fkey"
            "columns": ["category_id"]
            "isOneToOne": false
            "referencedRelation": "categories"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "products_supplier_id_fkey"
            "columns": ["supplier_id"]
            "isOneToOne": false
            "referencedRelation": "suppliers"
            "referencedColumns": ["id"]
          }
          ]
        }
        "profiles": {
          "Row": {
            "id": string
            "display_name": string
          }
          "Insert": {
            "id": string
            "display_name": string
          }
          "Update": {
            "id"?: string
            "display_name"?: string
          }
          "Relationships": []
        }
        "refunds": {
          "Row": {
            "id": string
            "payment_event_id": string
            "amount_centavos": number
            "reason": string
            "state": Database['public']['Enums']["request_state"]
            "recorded_by": string | null
            "created_at": string
            "completed_at": string | null
            "operation_key": string | null
            "report_origin": string | null
          }
          "Insert": {
            "id"?: string
            "payment_event_id": string
            "amount_centavos": number
            "reason": string
            "state"?: Database['public']['Enums']["request_state"]
            "recorded_by"?: string | null
            "created_at"?: string
            "completed_at"?: string | null
            "operation_key"?: string | null
            "report_origin"?: string | null
          }
          "Update": {
            "id"?: string
            "payment_event_id"?: string
            "amount_centavos"?: number
            "reason"?: string
            "state"?: Database['public']['Enums']["request_state"]
            "recorded_by"?: string | null
            "created_at"?: string
            "completed_at"?: string | null
            "operation_key"?: string | null
            "report_origin"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "refunds_payment_event_id_fkey"
            "columns": ["payment_event_id"]
            "isOneToOne": false
            "referencedRelation": "payment_events"
            "referencedColumns": ["id"]
          }
          ]
        }
        "shipments": {
          "Row": {
            "order_id": string
            "courier": string
            "tracking_reference": string | null
            "dispatched_at": string
            "delivered_at": string | null
          }
          "Insert": {
            "order_id": string
            "courier": string
            "tracking_reference"?: string | null
            "dispatched_at": string
            "delivered_at"?: string | null
          }
          "Update": {
            "order_id"?: string
            "courier"?: string
            "tracking_reference"?: string | null
            "dispatched_at"?: string
            "delivered_at"?: string | null
          }
          "Relationships": [
            {
            "foreignKeyName": "shipments_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": true
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          }
          ]
        }
        "shipping_rules": {
          "Row": {
            "version": number
            "shipping_centavos": number
            "free_threshold_centavos": number
            "cod_max_centavos": number
            "active": boolean
          }
          "Insert": {
            "version": number
            "shipping_centavos": number
            "free_threshold_centavos": number
            "cod_max_centavos": number
            "active"?: boolean
          }
          "Update": {
            "version"?: number
            "shipping_centavos"?: number
            "free_threshold_centavos"?: number
            "cod_max_centavos"?: number
            "active"?: boolean
          }
          "Relationships": []
        }
        "shipping_zones": {
          "Row": {
            "id": string
            "code": string
            "name": string
            "enabled": boolean
            "cod_enabled": boolean
          }
          "Insert": {
            "id"?: string
            "code": string
            "name": string
            "enabled"?: boolean
            "cod_enabled"?: boolean
          }
          "Update": {
            "id"?: string
            "code"?: string
            "name"?: string
            "enabled"?: boolean
            "cod_enabled"?: boolean
          }
          "Relationships": []
        }
        "staff_branches": {
          "Row": {
            "user_id": string
            "branch_id": string
          }
          "Insert": {
            "user_id": string
            "branch_id": string
          }
          "Update": {
            "user_id"?: string
            "branch_id"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "staff_branches_branch_id_fkey"
            "columns": ["branch_id"]
            "isOneToOne": false
            "referencedRelation": "branches"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "staff_branches_user_id_fkey"
            "columns": ["user_id"]
            "isOneToOne": false
            "referencedRelation": "work_memberships"
            "referencedColumns": ["user_id"]
          }
          ]
        }
        "suppliers": {
          "Row": {
            "id": string
            "name": string
            "contact": Json | null
          }
          "Insert": {
            "id"?: string
            "name": string
            "contact"?: Json | null
          }
          "Update": {
            "id"?: string
            "name"?: string
            "contact"?: Json | null
          }
          "Relationships": []
        }
        "voucher_categories": {
          "Row": {
            "voucher_id": string
            "category_id": string
          }
          "Insert": {
            "voucher_id": string
            "category_id": string
          }
          "Update": {
            "voucher_id"?: string
            "category_id"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "voucher_categories_category_id_fkey"
            "columns": ["category_id"]
            "isOneToOne": false
            "referencedRelation": "categories"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "voucher_categories_voucher_id_fkey"
            "columns": ["voucher_id"]
            "isOneToOne": false
            "referencedRelation": "vouchers"
            "referencedColumns": ["id"]
          }
          ]
        }
        "voucher_redemptions": {
          "Row": {
            "order_id": string
            "voucher_id": string
            "customer_id": string | null
            "state": Database['public']['Enums']["hold_state"]
            "changed_at": string
          }
          "Insert": {
            "order_id": string
            "voucher_id": string
            "customer_id"?: string | null
            "state"?: Database['public']['Enums']["hold_state"]
            "changed_at"?: string
          }
          "Update": {
            "order_id"?: string
            "voucher_id"?: string
            "customer_id"?: string | null
            "state"?: Database['public']['Enums']["hold_state"]
            "changed_at"?: string
          }
          "Relationships": [
            {
            "foreignKeyName": "voucher_redemptions_customer_id_fkey"
            "columns": ["customer_id"]
            "isOneToOne": false
            "referencedRelation": "customers"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "voucher_redemptions_order_id_fkey"
            "columns": ["order_id"]
            "isOneToOne": true
            "referencedRelation": "orders"
            "referencedColumns": ["id"]
          },
            {
            "foreignKeyName": "voucher_redemptions_voucher_id_fkey"
            "columns": ["voucher_id"]
            "isOneToOne": false
            "referencedRelation": "vouchers"
            "referencedColumns": ["id"]
          }
          ]
        }
        "vouchers": {
          "Row": {
            "id": string
            "code": string
            "kind": Database['public']['Enums']["voucher_kind"]
            "amount": number
            "minimum_centavos": number
            "starts_at": string
            "expires_at": string
            "maximum_uses": number | null
            "per_customer_uses": number | null
            "enabled": boolean
          }
          "Insert": {
            "id"?: string
            "code": string
            "kind": Database['public']['Enums']["voucher_kind"]
            "amount": number
            "minimum_centavos"?: number
            "starts_at"?: string
            "expires_at": string
            "maximum_uses"?: number | null
            "per_customer_uses"?: number | null
            "enabled"?: boolean
          }
          "Update": {
            "id"?: string
            "code"?: string
            "kind"?: Database['public']['Enums']["voucher_kind"]
            "amount"?: number
            "minimum_centavos"?: number
            "starts_at"?: string
            "expires_at"?: string
            "maximum_uses"?: number | null
            "per_customer_uses"?: number | null
            "enabled"?: boolean
          }
          "Relationships": []
        }
        "work_memberships": {
          "Row": {
            "user_id": string
            "role": Database['public']['Enums']["work_role"]
            "active": boolean
          }
          "Insert": {
            "user_id": string
            "role": Database['public']['Enums']["work_role"]
            "active"?: boolean
          }
          "Update": {
            "user_id"?: string
            "role"?: Database['public']['Enums']["work_role"]
            "active"?: boolean
          }
          "Relationships": []
        }
      }
      "Views": Record<never, never>
      "Functions": {
        "adjust_inventory": {
          "Args": {
            "p_branch_id": string
            "p_variant_id": string
            "p_delta": number
            "p_reason": string
            "p_operation_key": string
          }
          "Returns": string
        }
        "archive_catalog_product": {
          "Args": {
            "p_product": string
            "p_reason": string
          }
          "Returns": undefined
        }
        "attach_claim_evidence": {
          "Args": {
            "p_claim": string
            "p_object": string
          }
          "Returns": string
        }
        "authorize_refund": {
          "Args": {
            "p_receipt": string
            "p_amount": number
            "p_reason": string
            "p_key": string
          }
          "Returns": string
        }
        "begin_development_pickup_run": {
          "Args": Record<never, never>
          "Returns": string
        }
        "branch_operations": {
          "Args": {
            "p_branch": string
          }
          "Returns": Array<{
            "open_orders": number | null
            "ready_orders": number | null
            "low_stock_products": number | null
            "inventory_retail_centavos": number | null
          }>
        }
        "cancel_unpaid_order": {
          "Args": {
            "p_order": string
            "p_reason": string
          }
          "Returns": undefined
        }
        "claim_catalog_image_cleanup": {
          "Args": {
            "p_discard"?: Array<string>
          }
          "Returns": Array<string>
        }
        "claim_development_pickup_email": {
          "Args": Record<never, never>
          "Returns": Array<{
            "job_id": string | null
            "lease_token": string | null
          }>
        }
        "commerce_collections": {
          "Args": {
            "p_from": string
            "p_to": string
            "p_branch"?: string
          }
          "Returns": Array<{
            "branch_id": string | null
            "gross_merchandise_centavos": number | null
            "merchandise_discounts_centavos": number | null
            "net_merchandise_centavos": number | null
            "shipping_collected_centavos": number | null
            "collected_payments_centavos": number | null
            "late_receipts_centavos": number | null
            "completed_refunds_centavos": number | null
            "net_collections_centavos": number | null
            "pending_orders": number | null
          }>
        }
        "expire_unpaid_orders": {
          "Args": {
            "p_limit"?: number
          }
          "Returns": number
        }
        "find_checkout_order": {
          "Args": {
            "p_request": string
          }
          "Returns": string
        }
        "finish_development_pickup_run": {
          "Args": {
            "p_run": string
            "p_outcome": string
            "p_processed": number
          }
          "Returns": boolean
        }
        "finish_development_pickup_send": {
          "Args": {
            "p_job": string
            "p_token": string
            "p_outcome": string
          }
          "Returns": boolean
        }
        "finish_notification_job": {
          "Args": {
            "p_job": string
            "p_token": string
            "p_confirmed": boolean
            "p_reference"?: string
            "p_failure"?: string
          }
          "Returns": boolean
        }
        "fulfilled_merchandise": {
          "Args": {
            "p_from": string
            "p_to": string
            "p_branch"?: string
          }
          "Returns": Array<{
            "branch_id": string | null
            "variant_id": string | null
            "fulfilled_quantity": number | null
            "gross_merchandise_centavos": number | null
          }>
        }
        "initialize_customer_account": {
          "Args": Record<never, never>
          "Returns": string
        }
        "internal_demo_access_token_hook": {
          "Args": {
            "event": Json
          }
          "Returns": Json
        }
        "lease_notification_jobs": {
          "Args": {
            "p_channel": string
            "p_limit"?: number
          }
          "Returns": Array<{
            "job_id": string | null
            "lease_token": string | null
            "notification_id": string | null
            "event_kind": string | null
          }>
        }
        "mark_order_notification_read": {
          "Args": {
            "p_notification": string
          }
          "Returns": undefined
        }
        "place_order": {
          "Args": {
            "p_key": string
            "p_lines": Json
            "p_method": Database['public']['Enums']["fulfillment_method"]
            "p_payment": Database['public']['Enums']["payment_method"]
            "p_contact": Json
            "p_destination"?: Json
            "p_zone"?: string
            "p_branch"?: string
            "p_pickup_date"?: string
            "p_voucher"?: string
            "p_walk_in"?: boolean
          }
          "Returns": string
        }
        "read_account_access": {
          "Args": Record<never, never>
          "Returns": Array<{
            "access_role": string | null
            "customer_id": string | null
            "branch_codes": Array<string> | null
          }>
        }
        "read_application_environment": {
          "Args": Record<never, never>
          "Returns": string
        }
        "read_best_sellers": {
          "Args": {
            "p_from"?: string
            "p_to"?: string
            "p_branch"?: string
          }
          "Returns": Json
        }
        "read_branch_orders": {
          "Args": {
            "branch": string
            "page_size"?: number
            "before_date"?: string
            "before_id"?: string
          }
          "Returns": Array<{
            "id": string | null
            "reference": string | null
            "method": Database['public']['Enums']["fulfillment_method"] | null
            "fulfillment": Database['public']['Enums']["fulfillment_state"] | null
            "payment": Database['public']['Enums']["payment_state"] | null
            "placed_at": string | null
            "total_centavos": number | null
            "contact_snapshot": Json | null
            "destination_snapshot": Json | null
          }>
        }
        "read_business_report": {
          "Args": {
            "p_kind": string
            "p_from"?: string
            "p_to"?: string
            "p_branch"?: string
            "p_grain"?: string
            "p_query"?: string
          }
          "Returns": Json
        }
        "read_catalog": {
          "Args": Record<never, never>
          "Returns": Array<{
            "product_id": string | null
            "slug": string | null
            "name": string | null
            "category": string | null
            "artist": string | null
            "description": string | null
            "badge": string | null
            "featured": boolean | null
            "display_only": boolean | null
            "variant_id": string | null
            "label": string | null
            "price_centavos": number | null
            "compare_at_centavos": number | null
            "is_default": boolean | null
            "in_stock": boolean | null
            "images": Json | null
          }>
        }
        "read_catalog_workspace": {
          "Args": Record<never, never>
          "Returns": Json
        }
        "read_checkout_bag": {
          "Args": Record<never, never>
          "Returns": Json
        }
        "read_checkout_options": {
          "Args": Record<never, never>
          "Returns": Json
        }
        "read_customer_directory": {
          "Args": {
            "p_query"?: string
            "p_activity"?: string
            "p_offset"?: number
            "p_limit"?: number
          }
          "Returns": Json
        }
        "read_customer_management_detail": {
          "Args": {
            "p_customer": string
            "p_offset"?: number
            "p_limit"?: number
          }
          "Returns": Json
        }
        "read_internal_demo_access": {
          "Args": Record<never, never>
          "Returns": Json
        }
        "read_internal_demo_catalog": {
          "Args": Record<never, never>
          "Returns": Array<{
            "product_id": string | null
            "slug": string | null
            "name": string | null
            "category": string | null
            "artist": string | null
            "description": string | null
            "badge": string | null
            "featured": boolean | null
            "display_only": boolean | null
            "variant_id": string | null
            "label": string | null
            "price_centavos": number | null
            "compare_at_centavos": number | null
            "is_default": boolean | null
            "in_stock": boolean | null
            "images": Json | null
            "sku": string | null
          }>
        }
        "read_internal_demo_orders": {
          "Args": {
            "p_workspace"?: boolean
          }
          "Returns": Array<{
            "reference": string | null
            "branch": string | null
            "fulfillment": string | null
            "payment": string | null
            "total_centavos": number | null
          }>
        }
        "read_inventory_history": {
          "Args": {
            "p_branch": string
            "p_variant": string
            "p_offset"?: number
          }
          "Returns": Array<{
            "id": string | null
            "created_at": string | null
            "reason": string | null
            "on_hand_delta": number | null
            "reserved_delta": number | null
          }>
        }
        "read_inventory_report_movements": {
          "Args": {
            "p_branch"?: string
            "p_from"?: string
            "p_to"?: string
            "p_before_at"?: string
            "p_before_id"?: string
          }
          "Returns": Array<{
            "id": string | null
            "created_at": string | null
            "branch": string | null
            "product": string | null
            "variant": string | null
            "sku": string | null
            "movement": string | null
            "on_hand_delta": number | null
            "reserved_delta": number | null
          }>
        }
        "read_inventory_report_stock": {
          "Args": {
            "p_branch"?: string
          }
          "Returns": Json
        }
        "read_order_detail": {
          "Args": {
            "p_key": string
            "p_workspace"?: boolean
          }
          "Returns": Json
        }
        "read_order_list": {
          "Args": {
            "p_workspace"?: boolean
            "p_query"?: string
            "p_branch"?: string
            "p_state"?: Database['public']['Enums']["fulfillment_state"]
            "p_limit"?: number
            "p_before_date"?: string
            "p_before_id"?: string
          }
          "Returns": Json
        }
        "read_sales_report_activity": {
          "Args": {
            "p_from"?: string
            "p_to"?: string
            "p_branch"?: string
            "p_before_at"?: string
            "p_before_id"?: string
            "p_before_kind"?: string
          }
          "Returns": Json
        }
        "read_storefront_catalog": {
          "Args": Record<never, never>
          "Returns": Array<{
            "product_id": string | null
            "slug": string | null
            "name": string | null
            "category": string | null
            "artist": string | null
            "description": string | null
            "badge": string | null
            "featured": boolean | null
            "display_only": boolean | null
            "variant_id": string | null
            "label": string | null
            "price_centavos": number | null
            "compare_at_centavos": number | null
            "is_default": boolean | null
            "in_stock": boolean | null
            "images": Json | null
            "sku": string | null
          }>
        }
        "read_voucher_workspace": {
          "Args": {
            "p_query"?: string
            "p_status"?: string
            "p_offset"?: number
            "p_limit"?: number
          }
          "Returns": Json
        }
        "read_walk_in_availability": {
          "Args": Record<never, never>
          "Returns": Json
        }
        "record_cash_settlement": {
          "Args": {
            "p_order": string
            "p_received": number
            "p_reference": string
          }
          "Returns": string
        }
        "record_development_pickup_evidence": {
          "Args": {
            "p_event": string
            "p_message": string
            "p_evidence": string
          }
          "Returns": boolean
        }
        "record_late_receipt": {
          "Args": {
            "p_order": string
            "p_received": number
            "p_reference": string
          }
          "Returns": string
        }
        "record_refund_outcome": {
          "Args": {
            "p_refund": string
            "p_completed": boolean
            "p_reason": string
          }
          "Returns": undefined
        }
        "register_payment_proof": {
          "Args": {
            "p_order": string
            "p_object": string
            "p_reference": string
          }
          "Returns": string
        }
        "remove_customer_address": {
          "Args": {
            "p_address": string
          }
          "Returns": undefined
        }
        "request_cancellation": {
          "Args": {
            "p_order": string
            "p_reason": string
          }
          "Returns": string
        }
        "request_return": {
          "Args": {
            "p_order": string
            "p_reason": string
          }
          "Returns": string
        }
        "review_cancellation": {
          "Args": {
            "p_request": string
            "p_approve": boolean
            "p_reason": string
          }
          "Returns": undefined
        }
        "review_checkout": {
          "Args": {
            "p_revision": number
            "p_method": Database['public']['Enums']["fulfillment_method"]
            "p_payment": Database['public']['Enums']["payment_method"]
            "p_address"?: string
            "p_branch"?: string
            "p_date"?: string
            "p_voucher"?: string
            "p_name"?: string
            "p_phone"?: string
            "p_notes"?: string
          }
          "Returns": Json
        }
        "review_payment_proof": {
          "Args": {
            "p_proof": string
            "p_accept": boolean
            "p_reason": string
            "p_received"?: number
            "p_reference"?: string
          }
          "Returns": undefined
        }
        "review_return": {
          "Args": {
            "p_claim": string
            "p_approve": boolean
            "p_condition": string
            "p_restock"?: Json
          }
          "Returns": undefined
        }
        "review_storefront_bag": {
          "Args": {
            "p_lines": Json
          }
          "Returns": Array<{
            "variant_id": string | null
            "price_centavos": number | null
            "availability": string | null
          }>
        }
        "save_catalog_listing": {
          "Args": {
            "p_id": string
            "p_name": string
            "p_category": string
            "p_artist": string
            "p_supplier": string
            "p_description": string
            "p_featured": boolean
            "p_variants": Json
            "p_image_path"?: string
          }
          "Returns": string
        }
        "save_catalog_listing_gallery": {
          "Args": {
            "p_id": string
            "p_name": string
            "p_category": string
            "p_artist": string
            "p_supplier": string
            "p_description": string
            "p_featured": boolean
            "p_variants": Json
            "p_previous": Json
            "p_gallery": Json
          }
          "Returns": string
        }
        "save_catalog_product": {
          "Args": {
            "p_product": string
            "p_slug": string
            "p_name": string
            "p_category": string
            "p_artist"?: string
            "p_supplier"?: string
            "p_description"?: string
            "p_badge"?: string
            "p_featured"?: boolean
            "p_published"?: boolean
          }
          "Returns": string
        }
        "save_catalog_variant": {
          "Args": {
            "p_variant": string
            "p_product": string
            "p_sku": string
            "p_label": string
            "p_price": number
            "p_compare_at"?: number
            "p_default"?: boolean
            "p_sellable"?: boolean
          }
          "Returns": string
        }
        "save_customer_address": {
          "Args": {
            "p_address": string
            "p_label": string
            "p_fields": Json
          }
          "Returns": string
        }
        "save_customer_profile": {
          "Args": {
            "p_name": string
            "p_phone"?: string
          }
          "Returns": string
        }
        "save_voucher": {
          "Args": {
            "p_voucher": string
            "p_code": string
            "p_kind": Database['public']['Enums']["voucher_kind"]
            "p_amount": number
            "p_minimum": number
            "p_starts": string
            "p_expires": string
            "p_max": number
            "p_per_customer": number
            "p_categories": Array<string>
            "p_enabled": boolean
          }
          "Returns": string
        }
        "set_catalog_publication": {
          "Args": {
            "p_id": string
            "p_published": boolean
          }
          "Returns": undefined
        }
        "set_default_customer_address": {
          "Args": {
            "p_address": string
          }
          "Returns": undefined
        }
      read_low_stock_flags: { Args: never; Returns: { branch_id: string; variant_id: string; flagged_at: string }[] }
      set_low_stock_flag: { Args: { p_branch: string; p_variant: string; p_flagged: boolean }; Returns: undefined }
        "create_employee": {
          "Args": {
            "p_email": string
            "p_password": string
            "p_name": string
            "p_branches": string[]
          }
          "Returns": undefined
        }
        "reset_staff_password": {
          "Args": {
            "p_user": string
            "p_password": string
          }
          "Returns": undefined
        }
        "read_delivery_areas": {
          "Args": never
          "Returns": Json
        }
        "read_staff_accounts": {
          "Args": never
          "Returns": Json
        }
        "update_staff_account": {
          "Args": {
            "p_user": string
            "p_active": boolean
            "p_branches": string[]
          }
          "Returns": undefined
        }
        "set_staff_branch_access": {
          "Args": {
            "p_staff": string
            "p_branch": string
            "p_enabled": boolean
          }
          "Returns": undefined
        }
        "set_voucher_enabled": {
          "Args": {
            "p_voucher": string
            "p_enabled": boolean
          }
          "Returns": string
        }
        "stage_catalog_images": {
          "Args": {
            "p_paths": Array<string>
          }
          "Returns": undefined
        }
        "submit_checkout": {
          "Args": {
            "p_request": string
            "p_expected": string
            "p_revision": number
            "p_method": Database['public']['Enums']["fulfillment_method"]
            "p_payment": Database['public']['Enums']["payment_method"]
            "p_address"?: string
            "p_branch"?: string
            "p_date"?: string
            "p_voucher"?: string
            "p_name"?: string
            "p_phone"?: string
            "p_notes"?: string
          }
          "Returns": string
        }
        "submit_paid_checkout": {
          "Args": {
            "p_request": string
            "p_expected": string
            "p_revision": number
            "p_method": Database['public']['Enums']["fulfillment_method"]
            "p_payment": Database['public']['Enums']["payment_method"]
            "p_reference": string
            "p_address"?: string
            "p_branch"?: string
            "p_date"?: string
            "p_voucher"?: string
            "p_name"?: string
            "p_phone"?: string
            "p_notes"?: string
          }
          "Returns": string
        }
        "submit_payment_proof": {
          "Args": {
            "p_order": string
            "p_object": string
          }
          "Returns": string
        }
        "transition_fulfillment": {
          "Args": {
            "p_order": string
            "p_next": Database['public']['Enums']["fulfillment_state"]
            "p_reason": string
            "p_courier"?: string
            "p_tracking"?: string
          }
          "Returns": Database['public']['Enums']["fulfillment_state"]
        }
        "update_customer_profile": {
          "Args": {
            "p_name": string
            "p_phone": string
            "p_favorite_artist": string
          }
          "Returns": string
        }
        "write_checkout_bag": {
          "Args": {
            "p_lines": Json
            "p_revision": number
            "p_merge"?: boolean
          }
          "Returns": Json
        }
      }
      "Enums": {
        "fulfillment_method": "delivery" | "pickup"
        "fulfillment_state": "placed" | "processing" | "packed" | "shipped" | "ready_for_pickup" | "completed" | "cancelled"
        "hold_state": "active" | "released" | "consumed"
        "payment_method": "gcash" | "maya" | "bank_transfer" | "cod" | "cash_pickup"
        "payment_state": "unpaid" | "awaiting_verification" | "paid" | "failed" | "refund_pending" | "refunded"
        "request_state": "pending" | "approved" | "declined" | "completed"
        "voucher_kind": "percentage" | "fixed" | "free_shipping"
        "work_role": "staff" | "admin"
      }
      "CompositeTypes": Record<never, never>
    }
}
