import { useParams } from "@solidjs/router";
import type { RouteDefinition } from "@solidjs/router";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useAuth } from "../../../../contexts/AuthContext";
import { getProfilePage } from "../../../../server/profiles";
import type { PostCard, ProfilePage } from "../../../../types/social";
import BackButton from "../../../../components/(home)/BackButton";
import FeedHeader from "../../../../components/(home)/FeedHeader";
import ProfileCard from "../../../../components/(home)/profile/ProfileCard";
import ProfileTabs from "../../../../components/(home)/profile/ProfileTabs";
import Post from "../../../../components/(home)/post/Post";
import style from "../../../../styles/pages/(gui)/(home)/profile.module.css";

const profileTabs: string[] = ["Posts", "Likes", "Replies", "Media"];

export const route: RouteDefinition = {
  matchFilters: { handle: /^@.+$/ },
};

function ProfileLoading(): JSX.Element {
  return (
    <section id={style.profileMissing} aria-busy="true">
      <h2 id={style.profileMissingTitle}>Loading profile.</h2>
    </section>
  );
}

function ProfileError(props: { onRetry: () => void }): JSX.Element {
  return (
    <section id={style.profileMissing} role="alert">
      <h2 id={style.profileMissingTitle}>Could not load this profile</h2>
      <p id={style.profileMissingText}>
        Check your connection and try again.{" "}
        <button type="button" onClick={() => props.onRetry()}>
          Try again
        </button>
      </p>
    </section>
  );
}

function ProfileMissing(props: { requestedHandle: string }): JSX.Element {
  return (
    <section id={style.profileMissing}>
      <h2 id={style.profileMissingTitle}>This account doesn't exist</h2>
      <p id={style.profileMissingText}>
        The handle {props.requestedHandle} is not attached to an account.
      </p>
    </section>
  );
}

interface ProfileBodyProps {
  data: ProfilePage;
  tab: string;
  onTab: (tab: string) => void;
  tabsStuck: boolean;
  headerHeight: number;
  onStuckChange: (stuck: boolean) => void;
}

function ProfileBody(props: ProfileBodyProps): JSX.Element {
  const { user } = useAuth();

  const ownProfile = (): boolean => {
    const current = user();
    if (current === null) {
      return false;
    }
    return (
      props.data.profile.handle.toLowerCase() ===
      current.username.toLowerCase()
    );
  };

  const visible = (): PostCard[] => {
    switch (props.tab) {
      case "Likes":
        return props.data.likes;
      case "Replies":
        return props.data.replies;
      case "Media":
        return props.data.media;
      default:
        return props.data.posts;
    }
  };

  return (
    <section id={style.profileSection}>
      <img id={style.cover} src={props.data.profile.cover} alt="" />
      <ProfileCard
        user={props.data.profile}
        complete={props.tabsStuck}
        own={ownProfile()}
      />
      <ProfileTabs
        tabs={profileTabs}
        value={props.tab}
        onChange={props.onTab}
        headerHeight={props.headerHeight}
        onStuckChange={props.onStuckChange}
      />
      <div id={style.profilePosts}>
        <Show when={visible().length === 0}>
          <p id={style.profileEmpty}>
            No {props.tab.toLowerCase()} yet.
          </p>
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
              saved={post.saved}
              reposted={post.reposted}
              edited={post.edited}
            />
          )}
        </For>
      </div>
    </section>
  );
}

export default function Profile(): JSX.Element {
  const params = useParams<{ handle: string }>();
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

  return [
    <FeedHeader
      ref={(el: HTMLElement) => {
        headerEl = el;
      }}
      noBottomBorder={tabsStuck()}
    >
      <div id={style.profileHeaderRow}>
        <BackButton />
        <h1 id={style.profileTitle}>{requestedHandle()}</h1>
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
    <Loading fallback={<ProfileLoading />}>
      <Errored
        fallback={(_error, reset) => <ProfileError onRetry={reset} />}
      >
        <Show
          when={page()}
          fallback={<ProfileMissing requestedHandle={requestedHandle()} />}
        >
          {(data) => (
            <ProfileBody
              data={data()}
              tab={tab()}
              onTab={setTab}
              tabsStuck={tabsStuck()}
              headerHeight={headerHeight()}
              onStuckChange={setTabsStuck}
            />
          )}
        </Show>
      </Errored>
    </Loading>,
  ];
}
