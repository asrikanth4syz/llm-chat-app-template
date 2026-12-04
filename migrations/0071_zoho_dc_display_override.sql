-- Per-DC display-name override for the Zoho delivery-challan register. The display name
-- normally resolves from the linked client (clients.zoho_contact_id = customer_id); this
-- is a one-off escape hatch to pin a display name on a single DC when the automatic pick
-- is wrong. The durable fix is linking the Zoho customer to the right client; this is for
-- exceptions. Self-healed at runtime in ensureZohoDCTable.
ALTER TABLE zoho_delivery_challans ADD COLUMN display_name_override TEXT;
