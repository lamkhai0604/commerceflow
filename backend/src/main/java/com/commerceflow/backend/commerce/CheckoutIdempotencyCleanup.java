package com.commerceflow.backend.commerce;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Removes expired checkout outcomes (ADR-006 retention cleanup, NFR-03A, decision S8-D01).
 *
 * <p>Only rows whose {@code expires_at} has passed are deleted; the schema guarantees {@code expires_at} is at least
 * 24 hours after creation, so the minimum retention is kept. Every stored outcome is terminal (201, 402 or 409), so
 * there is no in-progress record to protect. Rows are deleted in small batches, each its own statement, with at most {@link #MAX_BATCHES_PER_RUN} batches per run, and rows locked
 * by a concurrent checkout are skipped and picked up on a later run. Orders are never touched.
 */
@Component
public class CheckoutIdempotencyCleanup {
    static final int BATCH_SIZE = 500;
    /** At most this many batches per run (5,000 rows); a larger backlog is finished by later runs. */
    static final int MAX_BATCHES_PER_RUN = 10;
    private static final Logger LOG = LoggerFactory.getLogger(CheckoutIdempotencyCleanup.class);

    private final JdbcClient jdbc;

    public CheckoutIdempotencyCleanup(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Deletes expired records that are not locked right now, up to the per-run limit, and returns how many were removed. */
    public int purgeExpired() {
        int total = 0;
        int deleted;
        int batches = 0;
        do {
            deleted = jdbc.sql("""
                    DELETE FROM commerceflow.checkout_idempotency
                    WHERE id IN (SELECT id FROM commerceflow.checkout_idempotency
                                 WHERE expires_at < now() ORDER BY expires_at LIMIT :batch FOR UPDATE SKIP LOCKED)""")
                    .param("batch", BATCH_SIZE).update();
            total += deleted;
            batches++;
        } while (deleted == BATCH_SIZE && batches < MAX_BATCHES_PER_RUN);
        if (total > 0) LOG.info("Removed {} expired checkout idempotency records", total);
        return total;
    }

    /** Runs the cleanup on a schedule. Disable with {@code commerceflow.checkout.idempotency-cleanup.enabled=false}. */
    @Configuration(proxyBeanMethods = false)
    @EnableScheduling
    @ConditionalOnProperty(name = "commerceflow.checkout.idempotency-cleanup.enabled", havingValue = "true", matchIfMissing = true)
    static class Schedule {
        private final CheckoutIdempotencyCleanup cleanup;

        Schedule(CheckoutIdempotencyCleanup cleanup) {
            this.cleanup = cleanup;
        }

        @Scheduled(initialDelayString = "${commerceflow.checkout.idempotency-cleanup.initial-delay:PT5M}",
                fixedDelayString = "${commerceflow.checkout.idempotency-cleanup.interval:PT1H}")
        void run() {
            try {
                cleanup.purgeExpired();
            } catch (RuntimeException e) {
                // A failed run changes nothing that matters for checkout; the next run tries again.
                LOG.warn("Checkout idempotency cleanup failed; it will run again at the next interval", e);
            }
        }
    }
}
