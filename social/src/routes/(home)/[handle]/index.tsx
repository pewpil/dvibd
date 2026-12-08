import { useParams } from "@solidjs/router";
import type { RouteDefinition } from "@solidjs/router";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useAuth } from "../../../contexts/AuthContext";
import { getProfilePage } from "../../../lib/demo";
import type { PostCard, ProfilePage } from "../../../types/social";
import BackButton from "../../../components/(home)/BackButton";
import FeedHeader from "../../../components/(home)/FeedHeader";
import ProfileCard from "../../../components/(home)/profile/ProfileCard";
import ProfileTabs from "../../../components/(home)/profile/ProfileTabs";
import Post from "../../../components/(home)/post/Post";
import style from "../../../styles/pages/(home)/profile.module.css";

const profileTabs: string[] = ["Posts", "Likes", "Replies", "Media"];

export const route: RouteDefinition = {
  matchFilters: { handle: /^@.+$/ },
};

export default function Profile(): JSX.Element {
  const params = useParams<{ handle: string }>();
  const { user } = useAuth();
  const [tab, setTab] = createSignal<string>("Posts");
  const [tabsStuck, setTabsStuck] = createSignal<boolean>(false);
  const [headerHeight, setHeaderHeight] = createSignal<number>(0);
  let headerEl: HTMLElement | undefined;

  const handle = (): string => {
    const raw: string = params.handle;
    return raw.startsWith("@") ? raw.slice(1) : raw;
  };
  const requestedHandle = (): string => {
    const raw: string = params.handle;
    return raw.startsWith("@") ? raw : `@${raw}`;
  };
  const page = createMemo<ProfilePage | null>(() => getProfilePage(handle()));

  const pageTitle = (): string => {
    const data: ProfilePage | null = page();
    if (data === null) {
      return requestedHandle();
    }
    return `@${data.profile.handle}`;
  };

  const ownProfile = (): boolean => {
    const data: ProfilePage | null = page();
    const current = user();
    if (data === null || current === null) {
      return false;
    }
    return data.profile.handle.toLowerCase() === current.username.toLowerCase();
  };

  const measureHeader = (): void => {
    if (!tabsStuck() && headerEl !== undefined) {
      setHeaderHeight(headerEl.offsetHeight);
    }
  };

  onSettled((): (() => void) => {
    measureHeader();
    window.addEventListener("resize", measureHeader);
    return () => window.removeEventListener("resize", measureHeader);
  });

  const visible = (): PostCard[] => {
    const data: ProfilePage | null = page();
    if (data === null) {
      return [];
    }
    switch (tab()) {
      case "Likes":
        return data.likes;
      case "Replies":
        return data.replies;
      case "Media":
        return data.media;
      default:
        return data.posts;
    }
  };

  return [
    <FeedHeader
      ref={(el: HTMLElement) => {
        headerEl = el;
      }}
      noBottomBorder={tabsStuck()}
    >
      <div id={style.profileHeaderRow}>
        <BackButton />
        <h1 id={style.profileTitle}>{pageTitle()}</h1>
      </div>
      <Show when={tabsStuck()}>
        <ProfileTabs
          tabs={profileTabs}
          value={tab()}
          onChange={setTab}
          inHeader
        />
      </Show>
    </FeedHeader>,
    <Show when={page()}>
      {(data) => (
        <section id={style.profileSection}>
          <img id={style.cover} src={data().profile.cover} alt="" />
          <ProfileCard
            user={data().profile}
            complete={tabsStuck()}
            own={ownProfile()}
          />
          <ProfileTabs
            tabs={profileTabs}
            value={tab()}
            onChange={setTab}
            headerHeight={headerHeight()}
            onStuckChange={setTabsStuck}
          />
          <div id={style.profilePosts}>
            <Show when={visible().length === 0}>
              <p id={style.profileEmpty}>No {tab().toLowerCase()} yet.</p>
            </Show>
            <For each={visible()}>
              {(post) => (
                <Post
                  id={post.id}
                  type={post.type}
                  name={post.name}
                  handle={post.handle}
                  time={post.time}
                  avatar={post.avatar}
                  text={post.text}
                  media={post.media}
                  views={post.views}
                  repost={post.repost}
                  like={post.like}
                  liked={post.liked}
                  save={post.save}
                  edited={post.edited}
                />
              )}
            </For>
          </div>
        </section>
      )}
    </Show>,
    <Show when={page() === null}>
      <section id={style.profileMissing}>
        <h2 id={style.profileMissingTitle}>This account doesn't exist</h2>
        <p id={style.profileMissingText}>
          The handle {requestedHandle()} is not attached to an account.
        </p>
      </section>
    </Show>,
  ];
}
