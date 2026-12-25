-- Reproducible measurement for the administration order list (OrderQueries.adminList).
-- Run against a disposable database that has all migrations applied (never production):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f docs/testing/performance/admin-order-list.sql
-- Synthetic data only: 20,000 orders with 3 items each (90% delivered, 5% shipped, 4% confirmed, 1% cancelled), inserted
-- inside a transaction that is rolled back at the end.
\timing off
BEGIN;
SET LOCAL search_path = commerceflow;

INSERT INTO orders (id, order_number, user_id, contact_email, order_status, payment_status, delivery_method,
                    subtotal_amount, shipping_amount, total_amount, created_at)
SELECT gen_random_uuid(), 'CF-' || lpad(upper(to_hex(n)), 8, '0'), NULL, 'synthetic-' || n || '@example.com',
       CASE WHEN n % 100 = 0 THEN 'CANCELLED' WHEN n % 100 < 5 THEN 'CONFIRMED' WHEN n % 100 < 10 THEN 'SHIPPED' ELSE 'DELIVERED' END, 'PAID', 'STANDARD', 54.00, 0.00, 54.00,
       now() - make_interval(mins => n)
FROM generate_series(1, 20000) AS n;
INSERT INTO order_addresses (id, order_id, recipient_name, address_line1, city, state, postal_code, country_code)
SELECT gen_random_uuid(), id, 'Synthetic Buyer', '1 Test St', 'Seattle', 'WA', '98101', 'US' FROM orders WHERE contact_email LIKE 'synthetic-%';
INSERT INTO order_items (id, order_id, product_id, product_name, product_slug, image_path, unit_price, quantity, line_total)
SELECT gen_random_uuid(), o.id, p.id, p.name, p.slug, p.image_path, 18.00, 1, 18.00
FROM orders o CROSS JOIN LATERAL (SELECT id, name, slug, image_path FROM products ORDER BY id LIMIT 3) p
WHERE o.contact_email LIKE 'synthetic-%';
ANALYZE orders; ANALYZE order_items; ANALYZE order_addresses;

\echo '--- 1. Order page (50 newest), with the indexes of V10'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT o.id FROM orders o JOIN order_addresses a ON a.order_id = o.id
ORDER BY o.created_at DESC, o.id LIMIT 50;

\echo '--- 2. Order page for a rare status (cancelled), with the indexes of V10'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT o.id FROM orders o JOIN order_addresses a ON a.order_id = o.id
WHERE o.order_status = 'CANCELLED' ORDER BY o.created_at DESC, o.id LIMIT 50;

\echo '--- 3. Items of the 50 orders in one query (current read side)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT order_id, product_name FROM order_items
WHERE order_id IN (SELECT id FROM orders ORDER BY created_at DESC, id LIMIT 50) ORDER BY order_id, product_name, id;

-- The same order page without the V10 indexes, for comparison (dropped only inside this transaction).
DROP INDEX orders_created; DROP INDEX orders_status_created;
\echo '--- 4. Order page (50 newest), without the V10 indexes'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT o.id FROM orders o JOIN order_addresses a ON a.order_id = o.id
ORDER BY o.created_at DESC, o.id LIMIT 50;
\echo '--- 5. Order page for a rare status (cancelled), without the V10 indexes'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)
SELECT o.id FROM orders o JOIN order_addresses a ON a.order_id = o.id
WHERE o.order_status = 'CANCELLED' ORDER BY o.created_at DESC, o.id LIMIT 50;

ROLLBACK;
