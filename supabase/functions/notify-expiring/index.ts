// Supabase Edge Function: envia push para itens perto de vencer ou vencidos.
// Agende para rodar a cada 15 minutos (veja supabase/cron.sql).
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/** Chaves VAPID: usa as variáveis de ambiente se existirem; senão gera uma vez e guarda no banco. */
async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const envPub = Deno.env.get("VAPID_PUBLIC_KEY"), envPriv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (envPub && envPriv) return { publicKey: envPub, privateKey: envPriv };
  const { data } = await supabase.from("vapid_keys").select("public_key, private_key").eq("id", 1).maybeSingle();
  if (data) return { publicKey: data.public_key, privateKey: data.private_key };
  const k = webpush.generateVAPIDKeys();
  await supabase.from("vapid_keys").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  const { data: again } = await supabase.from("vapid_keys").select("public_key, private_key").eq("id", 1).single();
  return { publicKey: again!.public_key, privateKey: again!.private_key };
}

type Item = {
  id: string; code: string; product_name: string; expires_at: string;
  alert_before_hours: number; warned_at: string | null; expired_notified_at: string | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: Deno.env.get("TZ_LOJA") ?? "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const keys = await vapidKeys();
  // GET ?vapid=1 -> devolve a chave pública para o app assinar as notificações
  if (new URL(req.url).searchParams.has("vapid")) {
    return Response.json({ publicKey: keys.publicKey }, { headers: cors });
  }
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:validade@ttburger.app", keys.publicKey, keys.privateKey);
  const now = new Date();
  const { data: items, error } = await supabase
    .from("items")
    .select("id, code, product_name, expires_at, alert_before_hours, warned_at, expired_notified_at")
    .eq("status", "ativo")
    .or("warned_at.is.null,expired_notified_at.is.null");
  if (error) return new Response(error.message, { status: 500 });

  const expired: Item[] = [];
  const soon: Item[] = [];
  for (const it of (items ?? []) as Item[]) {
    const exp = new Date(it.expires_at);
    const warnAt = new Date(exp.getTime() - it.alert_before_hours * 3600_000);
    if (exp <= now && !it.expired_notified_at) expired.push(it);
    else if (exp > now && warnAt <= now && !it.warned_at) soon.push(it);
  }

  const messages: { title: string; body: string; tag: string }[] = [];
  const list = (arr: Item[]) =>
    arr.slice(0, 5).map((i) => `${i.product_name} (${fmt(i.expires_at)})`).join(", ") +
    (arr.length > 5 ? ` e mais ${arr.length - 5}` : "");
  if (expired.length) {
    messages.push({
      title: `⛔ ${expired.length} item(ns) VENCIDO(S)`,
      body: `Descarte: ${list(expired)}`,
      tag: "vencidos",
    });
  }
  if (soon.length) {
    messages.push({
      title: `⚠️ ${soon.length} item(ns) perto de vencer`,
      body: list(soon),
      tag: "vencendo",
    });
  }

  let sent = 0;
  if (messages.length) {
    const { data: subs } = await supabase.from("push_subscriptions").select("*");
    for (const s of subs ?? []) {
      for (const m of messages) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ ...m, url: "/" }),
          );
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) {
            await supabase.from("push_subscriptions").delete().eq("id", s.id);
          } else console.error("push falhou", code, e);
        }
      }
    }
    const ts = now.toISOString();
    if (expired.length) {
      await supabase.from("items").update({ expired_notified_at: ts, warned_at: ts })
        .in("id", expired.map((i) => i.id));
    }
    if (soon.length) {
      await supabase.from("items").update({ warned_at: ts }).in("id", soon.map((i) => i.id));
    }
  }

  return Response.json({ expired: expired.length, soon: soon.length, sent });
});
