-- Virtual printers now keep their state in the browser. Their devices are revoked, so the
-- registrations they leave behind can never sign in again, and their two tables go. Production
-- never had these tables, so there this does nothing.
DO $$
BEGIN
  IF to_regclass('virtual_printer') IS NOT NULL THEN
    UPDATE device_registration SET revoked_at = now()
      WHERE revoked_at IS NULL AND device_id IN (SELECT device_id FROM virtual_printer);
  END IF;
END $$;--> statement-breakpoint
DROP TABLE IF EXISTS virtual_print_attempt;--> statement-breakpoint
DROP TABLE IF EXISTS virtual_printer;
