# K-POP HAVEN PH: Contract v1.4 field availability

Direct = stored as is. Derived = calculated or renamed. Unavailable = sent as `null`.

## v14_product_variants

| Field | Availability | Source |
|---|---|---|
| source_product_id | Direct | products.id |
| source_variant_id | Direct | product_variants.id |
| sku | Direct | product_variants.sku |
| product_name | Direct | products.name |
| category | Direct | categories.name via products.category_id |
| artist_or_group | Direct | artists.name via products.artist_id |
| album_version | Derived | product_variants.label (a version name only for albums) |
| release_date | Unavailable | not tracked |
| price_php | Derived | product_variants.price_centavos / 100 |
| source_updated_at | Derived | latest omnispace_updated_at of the product and variant once script 010 is installed; null before |

## v14_purchase_receipts: not supported

Purchases and receiving are not tracked, so no rows are sent. Only supplier_id and supplier_name exist
(suppliers.id, suppliers.name through products.supplier_id). source_receipt_item_id, receipt_id, purchase_id,
promised_receipt_date, actual_receipt_date, received_at, received_qty and damaged_or_returned_qty are unavailable.

## v14_inventory_movements

| Field | Availability | Source |
|---|---|---|
| source_movement_id | Direct | inventory_movements.id |
| source_variant_id | Direct | inventory_movements.variant_id |
| movement_type | Derived | from order_id, return_claim_id and the two quantity changes: sale, reservation, reservation_release, return_restock, adjustment |
| quantity_delta | Direct | inventory_movements.on_hand_delta (reservations change reserved_delta only, so this is 0) |
| movement_timestamp | Direct | inventory_movements.created_at |
| opening_units | Derived | branch on_hand before the movement (stock is kept per branch) |
| receipt_id | Unavailable | no receipts |
| stock_receipt_date | Unavailable | no receipts |

- Pre-order commitments: not tracked (the Pre-orders category is display only).
- Inbound shipments: not tracked (`shipments` holds outbound customer deliveries).
- Cancellations: tracked in orders.fulfillment = 'cancelled' and cancellation_requests.

## v14_promotions (vouchers)

| Field | Availability | Source |
|---|---|---|
| promotion_id | Direct | vouchers.id |
| promotion_name | Derived | vouchers.code (there is no separate name) |
| promo_baseline | Unavailable | not tracked |
| starts_at | Direct | vouchers.starts_at |
| ends_at | Direct | vouchers.expires_at |
