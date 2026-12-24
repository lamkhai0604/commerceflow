-- Administration order list (OrderQueries.adminList): newest first across all orders, optionally for one status.
-- The only orders index so far covered member orders (orders_user_created), so the list sorted every order.
CREATE INDEX orders_created ON commerceflow.orders (created_at DESC, id);
CREATE INDEX orders_status_created ON commerceflow.orders (order_status, created_at DESC, id);
