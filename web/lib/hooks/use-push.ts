"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PushApp } from "@/lib/db/schema/enums";
import { deletePushSubscriptionAction, savePushSubscriptionAction, sendTestPushAction } from "@/lib/actions/push";
import type { TestPushResult } from "@/lib/services/push";
import {
  announcePushChange,
  applicationServerKey,
  madeForKey,
  pushAvailability,
  pushOwner,
  pushRegistration,
  readPushEnv,
  type PushAvailability,
} from "@/lib/push/client";

export type PushView = "loading" | Exclude<PushAvailability, "ready"> | "off" | "on";
export type PushProblem = "failed" | "denied" | null;

const SYNCED_KEY = "gc-push-synced";

/**
 * Push notifications on this phone for the signed-in user (P6-T02): the state ("on" only when
 * this browser has a subscription *and* this user turned it on), turn on (from a tap), turn off,
 * and the test notification. With `sync`, an "on" phone re-saves its subscription once per visit,
 * so new keys or a changed endpoint reach the server.
 */
export function usePush({ publicKey, app, userId, sync = false }: { publicKey: string; app: PushApp; userId: string; sync?: boolean }) {
  const [view, setView] = useState<PushView>("loading");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<PushProblem>(null);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  /** This browser can take push (not an iPhone tab, an in-app browser or blocked). */
  const available = useRef(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const env = readPushEnv();
      const availability = pushAvailability(env);
      if (availability !== "ready") return setView(availability);
      available.current = true;
      // No permission yet means no subscription: "off" right away, without waiting for the service
      // worker, whose first install can take seconds on a phone (P8-T06).
      const granted = env.permission === "granted";
      if (!granted) setView("off");
      const reg = await pushRegistration();
      if (!live) return;
      if (!reg) return setView("unsupported");
      registration.current = reg;
      if (!granted) return;
      const sub = await reg.pushManager.getSubscription();
      if (!live) return;
      const on = Boolean(sub) && pushOwner.get() === userId;
      setView(on ? "on" : "off");
      if (on && sync && sub && sessionStorage.getItem(SYNCED_KEY) !== userId) {
        sessionStorage.setItem(SYNCED_KEY, userId);
        void savePushSubscriptionAction({ ...sub.toJSON(), app });
      }
    })().catch(() => {
      if (live) setView("unsupported");
    });
    return () => {
      live = false;
    };
  }, [app, userId, sync]);

  /** Call straight from a tap: Safari only asks for permission inside the gesture. */
  const turnOn = useCallback(async () => {
    if (!available.current) return;
    setBusy(true);
    setProblem(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        if (permission === "denied") {
          setProblem("denied");
          setView("denied");
        }
        return;
      }
      // Tapped while the service worker was still installing: wait for it here.
      const reg = registration.current ?? (await pushRegistration());
      if (!reg) return setProblem("failed");
      registration.current = reg;
      let sub = await reg.pushManager.getSubscription();
      if (sub && !madeForKey(sub, publicKey)) {
        await sub.unsubscribe(); // made for an old key pair: the push services would refuse our sends
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) });
      const saved = await savePushSubscriptionAction({ ...sub.toJSON(), app });
      if (!saved.ok) return setProblem("failed");
      pushOwner.set(userId);
      setView("on");
      announcePushChange();
    } catch {
      setProblem("failed");
    } finally {
      setBusy(false);
    }
  }, [publicKey, app, userId]);

  const turnOff = useCallback(async () => {
    const reg = registration.current;
    if (!reg) return;
    setBusy(true);
    setProblem(null);
    try {
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await deletePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe();
      }
      pushOwner.clear();
      setView("off");
      announcePushChange();
    } catch {
      setProblem("failed");
    } finally {
      setBusy(false);
    }
  }, []);

  /** The profile's test notification; a dead subscription turns the switch off. */
  const sendTest = useCallback(async (): Promise<TestPushResult> => {
    const sub = await registration.current?.pushManager.getSubscription();
    const r = sub ? await sendTestPushAction(sub.endpoint) : null;
    const result: TestPushResult = !r ? "gone" : r.ok ? r.result : r.code === "NOT_FOUND" ? "gone" : "failed";
    if (result === "gone") {
      pushOwner.clear();
      await sub?.unsubscribe().catch(() => undefined);
      setView("off");
      announcePushChange();
    }
    return result;
  }, []);

  return { view, busy, problem, turnOn, turnOff, sendTest };
}
