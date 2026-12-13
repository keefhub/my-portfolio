"use client";

import { useEffect, useRef, useState } from "react";
import {
  createHttpSubscriptionTagsStore,
  SubscriptionOfTagChoiceGone,
  SubscriptionTagChoiceGone,
  SubscriptionTagGone,
  SubscriptionTagRejected,
  type SubscriptionTagsStore,
} from "@/lib/admin/subscriptionTagsClient";
import {
  SUBSCRIPTION_TAG_MESSAGES,
  sortTags,
  subscriptionTagGoneMessage,
  subscriptionTagProblemMessage,
  type SubscriptionTag,
  type SubscriptionTagLink,
  type TagOutcome,
} from "@/lib/admin/subscriptionTags";
import { subscriptionGoneMessage } from "@/lib/admin/subscriptions";

export type { SubscriptionTagsStore } from "@/lib/admin/subscriptionTagsClient";

export function useSubscriptionTags(store?: SubscriptionTagsStore): {
  load: "loading" | "failed" | "ready";
  tags: SubscriptionTag[];
  links: SubscriptionTagLink[];
  busy: boolean;
  add(name: string): Promise<TagOutcome>;
  rename(id: string, name: string): Promise<TagOutcome>;
  remove(id: string): Promise<TagOutcome>;
  setTag(subscriptionId: string, tagId: string | null, subscriptionName: string): Promise<TagOutcome>;
} {
  const [source] = useState<SubscriptionTagsStore>(() => store ?? createHttpSubscriptionTagsStore());
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [tags, setTags] = useState<SubscriptionTag[]>([]);
  const [links, setLinks] = useState<SubscriptionTagLink[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const live = useRef(true);
  const held = useRef<SubscriptionTag[]>([]);

  function hold(next: SubscriptionTag[]): void {
    held.current = next;
    setTags(next);
  }

  useEffect(() => {
    live.current = true;
    source
      .list()
      .then((answer) => {
        if (!live.current) return;
        hold(answer.tags);
        setLinks(answer.links);
        setLoad("ready");
      })
      .catch(() => {
        if (live.current) setLoad("failed");
      });
    return () => {
      live.current = false;
    };
  }, [source]);

  async function write(
    failure: string,
    goneName: string,
    run: () => Promise<void>,
    subscriptionName = "",
  ): Promise<TagOutcome> {
    if (running.current) return { ok: false, message: failure, gone: false };
    running.current = true;
    setBusy(true);
    try {
      await run();
      return { ok: true };
    } catch (error) {
      if (error instanceof SubscriptionTagRejected) {
        return { ok: false, message: subscriptionTagProblemMessage(error.problem), gone: false };
      }
      if (error instanceof SubscriptionOfTagChoiceGone) {
        return { ok: false, message: subscriptionGoneMessage(subscriptionName), gone: false };
      }
      if (error instanceof SubscriptionTagGone || error instanceof SubscriptionTagChoiceGone) {
        try {
          const answer = await source.list();
          if (live.current) {
            hold(answer.tags);
            setLinks(answer.links);
          }
        } catch {
          // a failed re-read is ignored
        }
        return { ok: false, message: subscriptionTagGoneMessage(goneName), gone: true };
      }
      return { ok: false, message: failure, gone: false };
    } finally {
      running.current = false;
      if (live.current) setBusy(false);
    }
  }

  const nameOf = (id: string, fallback: string): string =>
    held.current.find((tag) => tag.id === id)?.name ?? fallback;

  return {
    load,
    tags: sortTags(tags),
    links,
    busy,
    add: (name) =>
      write(SUBSCRIPTION_TAG_MESSAGES.saveFailed, name, async () => {
        const saved = await source.add(name);
        if (live.current) hold([...held.current, saved]);
      }),
    rename: (id, name) =>
      write(SUBSCRIPTION_TAG_MESSAGES.saveFailed, nameOf(id, name), async () => {
        const saved = await source.rename(id, name);
        if (live.current) hold(held.current.map((tag) => (tag.id === saved.id ? saved : tag)));
      }),
    remove: (id) =>
      write(SUBSCRIPTION_TAG_MESSAGES.deleteFailed, nameOf(id, ""), async () => {
        await source.remove(id);
        if (live.current) {
          hold(held.current.filter((tag) => tag.id !== id));
          setLinks((current) => current.filter((link) => link.tagId !== id));
        }
      }),
    setTag: (subscriptionId, tagId, subscriptionName) =>
      write(
        SUBSCRIPTION_TAG_MESSAGES.choiceFailed,
        tagId === null ? "" : nameOf(tagId, ""),
        async () => {
          const saved = await source.setForSubscription(subscriptionId, tagId);
          if (!live.current) return;
          setLinks((current) => {
            const rest = current.filter((link) => link.subscriptionId !== subscriptionId);
            return saved === null ? rest : [...rest, { subscriptionId, tagId: saved }];
          });
        },
        subscriptionName,
      ),
  };
}
