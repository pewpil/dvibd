import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getNotifications } from "../../../server/notifications";
import type { NotificationCard } from "../../../types/social";
import Icon from "../../../components/Icon";
import FeedHeader from "../../../components/(home)/FeedHeader";
import FeedTabs from "../../../components/(home)/FeedTabs";
import NotificationItem from "../../../components/(home)/notification/NotificationItem";
import style from "../../../styles/pages/(gui)/(home)/notifications.module.css";

interface NotificationsStateAction {
  label: string;
  run: () => void;
}

function NotificationsState(props: {
  title: string;
  text?: string;
  action?: NotificationsStateAction;
  alert?: boolean;
  busy?: boolean;
}): JSX.Element {
  return (
    <section
      id={style.emptyState}
      aria-busy={props.busy === true ? "true" : undefined}
      role={props.alert === true ? "alert" : undefined}
    >
      <h2 id={style.emptyTitle}>{props.title}</h2>
      <Show when={props.text !== undefined}>
        <p id={style.emptyText}>
          {props.text}
          <Show when={props.action}>
            {(action) => (
              <>
                {" "}
                <button type="button" onClick={() => action().run()}>
                  {action().label}
                </button>
              </>
            )}
          </Show>
        </p>
      </Show>
    </section>
  );
}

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
    <Loading
      fallback={<NotificationsState title="Loading notifications." busy />}
    >
      <Errored
        fallback={(_error, reset) => (
          <NotificationsState
            title="Could not load notifications"
            text="Check your connection and try again."
            action={{ label: "Try again", run: reset }}
            alert
          />
        )}
      >
        <Show
          when={visible().length === 0}
          fallback={
            <ul id={style.notificationList}>
              <For each={visible()}>
                {(notification) => (
                  <NotificationItem notification={notification} />
                )}
              </For>
            </ul>
          }
        >
          <NotificationsState
            title={tab() === "Mentions" ? "No mentions" : "No notifications"}
            text={
              tab() === "Mentions"
                ? "Mentions of you will show up here."
                : "You're all caught up. Activity you have enabled will show up here."
            }
          />
        </Show>
      </Errored>
    </Loading>,
  ];
}
