-- Normalize the outgoing sender and built-in email template names to the approved brand casing.
UPDATE email_settings
SET sender_name = 'Airvox Logistics'
WHERE LOWER(TRIM(sender_name)) = 'airvox logistics';

UPDATE email_templates
SET name = 'Airvox Logistics Minimal'
WHERE id = 'builtin-airvox-minimal';

UPDATE email_templates
SET name = 'Airvox Logistics Growth'
WHERE id = 'builtin-airvox-growth';
