export type User = { id: string; email: string; role: string };
export type Campaign = {
  id: string; name: string; subject: string; status: string;
  total_recipients: number; sent_count: number; failed_count: number;
  created_at: string; completed_at?: string | null;
};
export type Recipient = {
  id: string; email: string; status: string; error_message?: string | null; sent_at?: string | null;
};
export type MailSettings = {
  provider: string; sender_name: string; sender_address: string;
  smtp_host: string; smtp_port: number; configured: boolean; updated_at?: string;
};
