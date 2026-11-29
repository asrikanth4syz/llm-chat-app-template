-- Manual product-category classification of a Zoho delivery challan
-- (Pantry / Stationary / Water / Fruit / Detox). Also self-healed at runtime.
ALTER TABLE zoho_delivery_challans ADD COLUMN category TEXT;
