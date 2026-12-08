import { createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getNotifications } from "../../lib/demo";
import type { NotificationCard } from "../../types/social";
import Icon from "../../components/Icon";
import FeedHeader from "../../components/(home)/FeedHeader";
import FeedTabs from "../../components/(home)/FeedTabs";
import NotificationItem from "../../components/(home)/notification/NotificationItem";
import style from "../../styles/pages/(home)/notifications.module.css";

export default function Notifications(): JSX.Element {
  const [tab, setTab] = createSignal<string>("All");
  const notifications = createMemo<NotificationCard[]>(() =>
    getNotifications(),
  );
  const visible = createMemo<NotificationCard[]>(() => {
    const items: NotificationCard[] = notifications();
    if (tab() === "Mentions") {
      return items.filter(
        (item: NotificationCard): boolean =>
          item.kind === "MENTIONED" || item.kind === "MENTIONED_COMMUNITY",
      );
    }
    return items;
  });

  return [
    <FeedHeader>
      <div id={style.headerTop}>
        <h1 id={style.headerTitle}>Notifications</h1>
        <a href="/settings" aria-label="Settings" id={style.headerSettings}>
          <span id={style.settingsIcon}><Icon name="settings" /></span>
        </a>
      </div>
      <FeedTabs tabs={["All", "Mentions"]} value={tab()} onChange={setTab} />
    </FeedHeader>,
    <Show when={visible().length === 0}>
      <section id={style.emptyState}>
        <h2 id={style.emptyTitle}>
          {tab() === "Mentions" ? "No mentions" : "No notifications"}
        </h2>
        <p id={style.emptyText}>
          {tab() === "Mentions"
            ? "Mentions of you will show up here."
            : "You're all caught up. Activity you have enabled will show up here."}
        </p>
      </section>
    </Show>,
    <ul id={style.notificationList}>
      <For each={visible()}>
        {(notification) => (
          <NotificationItem notification={notification} />
        )}
      </For>
    </ul>,
  ];
}
