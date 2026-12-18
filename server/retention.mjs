// Per-project lifetime in days. Existing installations keep the original 180 days.
export const expireReceipts = `DELETE FROM receipts WHERE created < ? - 86400000 *
 COALESCE((SELECT json_extract(config,'$.retentionDays') FROM projects WHERE projects.id=receipts.project),180)`;
