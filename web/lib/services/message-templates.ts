import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { messageTemplates, profiles, pushSubscriptions } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { loadMessages } from "@/lib/i18n/messages";
import { allowedVariables, previewText, unknownVariables, usedVariables, type Draft } from "@/lib/comms/templates";
import { templateInput } from "@/lib/validation/comms";
import { clearTemplateCache } from "@/lib/data/message-templates";
import { isEditableType, isNotificationType, noticeAudience, type NotificationType } from "@/lib/notifications/catalog";
import { pushMessage } from "@/lib/push/message";
import { sendPush } from "@/lib/push/send";
import { readVapidKeys, type VapidKeys } from "@/lib/push/vapid";
import { siteUrl } from "./push";
import { writeAudit } from "./audit";

/*
 * Notification templates (AC-T08, 09 §6.6): saving an edit as a new active version, restoring an
 * old one, going back to the built-in text, and a test push of a draft to the staff member's own
 * phones. `comms.templates`; each change is audited and clears the template cache.
 */

function editableType(actor: Actor, type: unknown): NotificationType {
  if (!hasPermission(actor, "comms.templates")) throw new AppError("FORBIDDEN");
  if (typeof type !== "string" || !isNotificationType(type) || !isEditableType(type)) throw new AppError("NOT_FOUND");
  return type;
}

/** The draft, trimmed and checked: lengths, both languages, only the type's own variables. */
async function parseDraft(type: NotificationType, input: unknown) {
  const r = templateInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const [en, hi] = await Promise.all([loadMessages("en"), loadMessages("hi")]);
  const unknown = unknownVariables(r.data, allowedVariables(type, en.notifications, hi.notifications));
  if (unknown.length) throw new AppError("TEMPLATE_UNKNOWN_VARIABLE", unknown.map((v) => `{${v}}`).join(", "));
  return r.data;
}

/** Locks the type's versions and answers the next number. */
async function nextVersion(tx: Tx, type: NotificationType): Promise<number> {
  const [last] = await tx
    .select({ version: messageTemplates.version })
    .from(messageTemplates)
    .where(and(eq(messageTemplates.event, type), eq(messageTemplates.channel, "push")))
    .orderBy(desc(messageTemplates.version))
    .limit(1)
    .for("update");
  return (last?.version ?? 0) + 1;
}

async function deactivate(tx: Tx, type: NotificationType) {
  await tx
    .update(messageTemplates)
    .set({ isActive: false })
    .where(and(eq(messageTemplates.event, type), eq(messageTemplates.channel, "push"), eq(messageTemplates.isActive, true)));
}

/** Saves the draft as version n+1 and makes it the text from now on. */
export async function saveTemplate(actor: Actor, type: unknown, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ version: number }> {
  const t = editableType(actor, type);
  const draft = await parseDraft(t, input);
  const result = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const version = await nextVersion(tx, t);
      await deactivate(tx, t);
      const id = uuidv7();
      const { note, ...texts } = draft;
      await tx.insert(messageTemplates).values({ id, event: t, channel: "push", ...texts, variables: usedVariables(draft), version, isActive: true, note: note || null, updatedBy: actor.userId, createdAt: now });
      await writeAudit(tx, actor, { action: "template.save", targetTable: "message_templates", targetId: id, payload: { event: t, version, note: note || null } });
      return { version };
    }),
  );
  clearTemplateCache();
  return result;
}

/** Copies an old version as a new active one (the history stays as it was). */
export async function restoreTemplate(actor: Actor, type: unknown, versionId: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ version: number }> {
  const t = editableType(actor, type);
  if (typeof versionId !== "string") throw new AppError("NOT_FOUND");
  const result = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const version = await nextVersion(tx, t);
      const [old] = await tx
        .select()
        .from(messageTemplates)
        .where(and(eq(messageTemplates.id, versionId), eq(messageTemplates.event, t), eq(messageTemplates.channel, "push")))
        .limit(1);
      if (!old) throw new AppError("NOT_FOUND");
      await deactivate(tx, t);
      const id = uuidv7();
      await tx.insert(messageTemplates).values({
        id,
        event: t,
        channel: "push",
        titleEn: old.titleEn,
        titleHi: old.titleHi,
        bodyEn: old.bodyEn,
        bodyHi: old.bodyHi,
        variables: old.variables,
        version,
        isActive: true,
        note: `v${old.version}`,
        updatedBy: actor.userId,
        createdAt: now,
      });
      await writeAudit(tx, actor, { action: "template.restore", targetTable: "message_templates", targetId: id, payload: { event: t, version, from: old.version } });
      return { version };
    }),
  );
  clearTemplateCache();
  return result;
}

/** Back to the built-in text: every version off (they stay in the history). */
export async function resetTemplate(actor: Actor, type: unknown): Promise<void> {
  const t = editableType(actor, type);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await deactivate(tx, t);
      await writeAudit(tx, actor, { action: "template.reset", targetTable: "message_templates", targetId: t, payload: { event: t } });
    }),
  );
  clearTemplateCache();
}

export type TemplateTestResult = "sent" | "no_phone" | "push_off" | "failed";

/**
 * "Send test to me": the draft, filled with the sample values, in the staff member's language, to
 * every phone where they turned push on. Nothing is stored.
 */
export async function sendTemplateTest(
  actor: Actor,
  type: unknown,
  input: unknown,
  { keys = readVapidKeys(), fetchImpl, now = new Date() }: { keys?: VapidKeys | null; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<TemplateTestResult> {
  const t = editableType(actor, type);
  const draft: Draft = await parseDraft(t, input);
  if (!keys) return "push_off";
  const db = requireDb();
  const [me] = await db.select({ locale: profiles.preferredLocale }).from(profiles).where(eq(profiles.id, actor.userId)).limit(1);
  const subs = await db
    .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, actor.userId));
  if (subs.length === 0) return "no_phone";
  const locale = me?.locale ?? "en";
  const text = previewText(t, draft, locale, await loadMessages(locale));
  const page = noticeAudience(t) === "admin" ? `/${locale}/admin` : `/${locale}/admin/communication/templates/${t}`;
  const message = pushMessage({ ...text, navigate: siteUrl(page), lang: locale, tag: "template-test" });
  const results = await Promise.all(subs.map((s) => sendPush(keys, s, message, { ttlSeconds: 120, urgency: "high" }, { fetchImpl, now: now.getTime() })));
  const gone = subs.filter((_, i) => {
    const r = results[i]!;
    return !r.ok && r.gone;
  });
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone.map((s) => s.id)));
  return results.some((r) => r.ok) ? "sent" : gone.length === subs.length ? "no_phone" : "failed";
}
