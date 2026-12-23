// Supabase Edge Function: send-push
// Dán nội dung này vào Supabase Dashboard → Edge Functions → Deploy a new function (tên: send-push)
// Nhớ tắt "Verify JWT with legacy secret" khi gọi từ Database Webhook (hoặc bật header Authorization phù hợp).

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com';

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return new Response(JSON.stringify({ error: 'Thiếu VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY trong Secrets' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    // Payload từ Supabase Database Webhook có dạng { type: 'INSERT', table, record }
    const record = body?.record;
    if (!record || !record.file_name) {
      return new Response(JSON.stringify({ ok: true, skipped: 'Không có dữ liệu record' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const roomCode = record.room_code || 'phong-chinh';
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: subs, error } = await supabase
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('room_code', roomCode);

    if (error) throw error;
    if (!subs || subs.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0 }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const sender = record.sender_device || 'Thiết bị khác';
    const payload = JSON.stringify({
      title: `Tệp mới từ ${sender}`,
      body: `${record.file_name} (${formatBytes(record.file_size)}) — Thư mục #${roomCode}`,
      tag: `file-${record.id || Date.now()}`,
      folder: roomCode,
      url: `./index.html?folder=${encodeURIComponent(roomCode)}`,
    });

    let sent = 0;
    let removed = 0;

    await Promise.all(
      subs.map(async (sub) => {
        const pushSub = {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        };
        try {
          await webpush.sendNotification(pushSub, payload);
          sent++;
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          // Tự xóa các đăng ký đã hết hạn hoặc bị người dùng thu hồi
          if (statusCode === 404 || statusCode === 410) {
            await supabase.from('push_subscriptions').delete().eq('id', sub.id);
            removed++;
          }
        }
      })
    );

    return new Response(JSON.stringify({ ok: true, sent, removed }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
