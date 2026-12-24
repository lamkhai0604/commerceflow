package com.commerceflow.backend.commerce;

import com.commerceflow.backend.commerce.CommerceModels.Order;
import com.commerceflow.backend.commerce.CommerceModels.OrderAddress;
import com.commerceflow.backend.commerce.CommerceModels.OrderItem;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Read side of orders. Members only ever see their own orders; guests look orders up by number and email.
 * Every read takes two queries, whatever the number of orders: the order rows, then all of their items at once.
 */
@Repository
@Transactional(readOnly = true)
public class OrderQueries {
    private static final String ORDER_COLUMNS = """
            o.id, o.order_number, o.order_status, o.payment_status, o.delivery_method, o.contact_email,
            o.subtotal_amount, o.shipping_amount, o.total_amount, o.created_at, o.user_id,
            a.recipient_name, a.address_line1, a.address_line2, a.city, a.state, a.postal_code, a.country_code""";
    private static final String FROM = " FROM commerceflow.orders o JOIN commerceflow.order_addresses a ON a.order_id = o.id";

    private final JdbcClient jdbc;

    public OrderQueries(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<Order> forUser(UUID userId) {
        return withItems(jdbc.sql("SELECT " + ORDER_COLUMNS + FROM + " WHERE o.user_id = :user ORDER BY o.created_at DESC, o.id LIMIT 100")
                .param("user", userId).query(this::header).list());
    }

    public Optional<Order> forUser(UUID userId, UUID orderId) {
        return withItems(jdbc.sql("SELECT " + ORDER_COLUMNS + FROM + " WHERE o.user_id = :user AND o.id = :id")
                .param("user", userId).param("id", orderId).query(this::header).optional());
    }

    /** Guest lookup. A wrong number and a wrong email are indistinguishable to the caller. */
    public Optional<Order> lookup(String orderNumber, String email) {
        return withItems(jdbc.sql("SELECT " + ORDER_COLUMNS + FROM + " WHERE o.order_number = :number AND o.contact_email = :email")
                .param("number", orderNumber).param("email", email).query(this::header).optional());
    }

    /** Administration list: newest first, optionally one status and a search on order number or email. */
    public List<Order> adminList(String status, String search, int limit, int offset) {
        var sql = new StringBuilder("SELECT " + ORDER_COLUMNS + FROM + " WHERE true");
        var statement = new java.util.HashMap<String, Object>();
        if (status != null) { sql.append(" AND o.order_status = :status"); statement.put("status", status); }
        if (search != null) {
            sql.append(" AND (o.order_number = :number OR o.contact_email LIKE :email ESCAPE '\\')");
            statement.put("number", search.toUpperCase(java.util.Locale.ROOT));
            statement.put("email", "%" + search.toLowerCase(java.util.Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
        }
        sql.append(" ORDER BY o.created_at DESC, o.id LIMIT :limit OFFSET :offset");
        statement.put("limit", limit);
        statement.put("offset", offset);
        return withItems(jdbc.sql(sql.toString()).params(statement).query(this::header).list());
    }

    public Optional<Order> find(UUID orderId) {
        return withItems(jdbc.sql("SELECT " + ORDER_COLUMNS + FROM + " WHERE o.id = :id").param("id", orderId).query(this::header).optional());
    }

    Order byId(UUID orderId) {
        return withItems(jdbc.sql("SELECT " + ORDER_COLUMNS + FROM + " WHERE o.id = :id").param("id", orderId).query(this::header).single());
    }

    /** An order row without its items; {@link #withItems} adds them. */
    private Order header(ResultSet rs, int row) throws SQLException {
        var address = new OrderAddress(rs.getString("recipient_name"), rs.getString("address_line1"),
                rs.getString("address_line2"), rs.getString("city"), rs.getString("state"), rs.getString("postal_code"),
                rs.getString("country_code"));
        return new Order(rs.getObject("id", UUID.class), rs.getString("order_number"), rs.getString("order_status"),
                rs.getString("payment_status"), rs.getString("delivery_method"), rs.getString("contact_email"),
                Money.format(rs.getBigDecimal("subtotal_amount")), Money.format(rs.getBigDecimal("shipping_amount")),
                Money.format(rs.getBigDecimal("total_amount")), "USD", List.of(), address,
                rs.getTimestamp("created_at").toInstant(), rs.getObject("user_id") == null);
    }

    private Optional<Order> withItems(Optional<Order> order) {
        return order.map(this::withItems);
    }

    private Order withItems(Order order) {
        return withItems(List.of(order)).get(0);
    }

    /** Reads the items of all given orders in one query and keeps the orders in their original sequence. */
    private List<Order> withItems(List<Order> orders) {
        if (orders.isEmpty()) return orders;
        Map<UUID, List<OrderItem>> items = new HashMap<>();
        jdbc.sql("""
                SELECT order_id, product_id, product_name, product_slug, image_path, unit_price, quantity, line_total
                FROM commerceflow.order_items WHERE order_id IN (:orders) ORDER BY order_id, product_name, id""")
                .param("orders", orders.stream().map(Order::id).toList())
                .query((r, n) -> {
                    items.computeIfAbsent(r.getObject("order_id", UUID.class), id -> new ArrayList<>())
                            .add(new OrderItem(r.getObject("product_id", UUID.class), r.getString("product_name"),
                                    r.getString("product_slug"), r.getString("image_path"),
                                    Money.format(r.getBigDecimal("unit_price")), r.getInt("quantity"),
                                    Money.format(r.getBigDecimal("line_total"))));
                    return null;
                })
                .list();
        return orders.stream().map(o -> new Order(o.id(), o.orderNumber(), o.orderStatus(), o.paymentStatus(),
                o.deliveryMethod(), o.contactEmail(), o.subtotalAmount(), o.shippingAmount(), o.totalAmount(), o.currency(),
                List.copyOf(items.getOrDefault(o.id(), List.of())), o.shippingAddress(), o.createdAt(), o.guest())).toList();
    }
}
