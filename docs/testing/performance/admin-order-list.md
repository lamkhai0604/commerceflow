# Performance report: order reads and the administration order list

| Field | Value |
| --- | --- |
| Date | 2026-12-23 |
| Change | Pull request `perf/order-list-queries` into `develop` (roadmap Phase 3 items accepted on 2026-12-22) |
| Script | [admin-order-list.sql](admin-order-list.sql) (synthetic data, rolled back) |
| Environment | Local PostgreSQL 17 container with all migrations applied; 20,000 synthetic orders, 3 items each; status mix 90% delivered, 5% shipped, 4% confirmed, 1% cancelled |

## Findings before the change

- **Per-order item query (N+1).** `OrderQueries` read each order's items in a separate query from its row mapper, so a page of 50 orders took 51 statements, and the 100-order member history took 101.
- **No index for the administration list.** The only orders index covered member orders (`user_id`, `created_at`). Every administration page scanned and sorted all orders.

## Change

- `OrderQueries` reads the order rows, then all of their items in one `IN` query, and keeps the existing order and item sequence. Every read now takes two statements, whatever the number of orders.
- Migration `V10__index_admin_order_list.sql` adds `orders_created (created_at DESC, id)` and `orders_status_created (order_status, created_at DESC, id)`, matching the list's sort and its optional status filter.

## Results (single run, warm cache)

| Query | Without the V10 indexes | With the V10 indexes |
| --- | --- | --- |
| 50 newest orders | 9.5 ms: sequential scans of orders and addresses, top-N sort of 20,000 rows | 0.19 ms: index scan on `orders_created`, no sort |
| 50 newest cancelled orders | 4.0 ms: sequential scans, sort | 0.21 ms: index-only scan on `orders_status_created`, no sort |
| Items of 50 orders | 50 separate queries (before the change) | 1 query, 0.28 ms, index `order_items_order` |

Timings are from `EXPLAIN (ANALYZE)` on a developer machine and only show the order of magnitude. The statement count is asserted by `AdminIntegrationTest.readingOrdersTakesTwoQueriesWhateverTheNumberOfOrders`, and the index use by `theAdministrationOrderListCanUseItsIndexes`.

## Limits

- `LIMIT`/`OFFSET` paging still reads and discards the skipped rows; with the index this costs index entries only. Keyset paging is not needed at the current scale.
- The email search (`contact_email LIKE '%...%'`) is not indexed; it scans the filtered rows. A trigram index would need the `pg_trgm` extension and is left until there is a measured need.
