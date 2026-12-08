import { For, Show } from "solid-js";
import type { CommunityDTO } from "../types/message";
import { useStuckScroll } from "../hooks/useStuckScroll";
import style from "../styles/components/CommunitiesList.module.css";
import type { JSX } from "@solidjs/web";

interface CommunitiesListProps {
  communities: CommunityDTO[];
  activeCommunityId: string | null;
  onSelectCommunity(id: string): void;
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function CommunitiesList(
  props: CommunitiesListProps,
): JSX.Element {
  let rootElement: HTMLElement | undefined;
  let headerElement: HTMLElement | undefined;
  const stuck = useStuckScroll(
    () => rootElement ?? null,
    () => headerElement ?? null,
  );

  return (
    <section
      id={style.communities}
      ref={(element: HTMLElement): void => {
        rootElement = element;
      }}
    >
      <header
        id={style.communitiesHeader}
        ref={(element: HTMLElement): void => {
          headerElement = element;
        }}
        class={{ [style.stuck]: stuck() }}
      >
        <h1 id={style.communitiesTitle}>Communities</h1>
      </header>
      <Show
        when={props.communities.length > 0}
        fallback={<p id={style.emptyState}>No communities yet.</p>}
      >
        <ul id={style.communityList}>
          <For
            each={props.communities}
            keyed={(community: CommunityDTO): string => community.id}
          >
            {(community) => (
              <li id={style.communityItem}>
                <button
                  type="button"
                  id={style.communityButton}
                  class={{
                    [style.communityActive]:
                      props.activeCommunityId === community().id,
                  }}
                  aria-current={
                    props.activeCommunityId === community().id
                      ? "true"
                      : undefined
                  }
                  onClick={(): void =>
                    props.onSelectCommunity(community().id)
                  }
                >
                  <img
                    id={style.communityAvatar}
                    src={community().avatar}
                    alt=""
                  />
                  <div id={style.communityContent}>
                    <span id={style.communityName}>{community().name}</span>
                    <Show when={community().description.length > 0}>
                      <p id={style.communityDescription}>
                        {community().description}
                      </p>
                    </Show>
                    <span id={style.communityMeta}>
                      {`${countLabel(
                        community().channelCount,
                        "channel",
                        "channels",
                      )}, ${countLabel(
                        community().memberCount,
                        "member",
                        "members",
                      )}`}
                    </span>
                  </div>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    id={style.communityChevron}
                    aria-hidden="true"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}