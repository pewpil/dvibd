import { useRef, type ReactNode } from "react";
import type { CommunityDTO } from "../types/message";
import { useStuckScroll } from "../hooks/useStuckScroll";
import style from "../styles/components/CommunitiesList.module.css";

interface CommunitiesListProps {
  communities: CommunityDTO[];
  activeCommunityId: string | null;
  onSelectCommunity: (id: string) => void;
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function CommunitiesList(
  props: CommunitiesListProps,
): ReactNode {
  const rootRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const stuck: boolean = useStuckScroll(rootRef, headerRef);

  return (
    <section id={style.communities} ref={rootRef}>
      <header
        id={style.communitiesHeader}
        ref={headerRef}
        className={stuck ? style.stuck : undefined}
      >
        <h1 id={style.communitiesTitle}>Communities</h1>
      </header>
      {props.communities.length === 0 ? (
        <p id={style.emptyState}>No communities yet.</p>
      ) : (
        <ul id={style.communityList}>
          {props.communities.map((community: CommunityDTO): ReactNode => {
            const isActive: boolean =
              props.activeCommunityId === community.id;
            const meta: string = `${countLabel(
              community.channelCount,
              "channel",
              "channels",
            )}, ${countLabel(community.memberCount, "member", "members")}`;

            return (
              <li key={community.id} id={style.communityItem}>
                <button
                  type="button"
                  id={style.communityButton}
                  className={isActive ? style.communityActive : undefined}
                  aria-current={isActive ? "true" : undefined}
                  onClick={(): void => props.onSelectCommunity(community.id)}
                >
                  <img
                    id={style.communityAvatar}
                    src={community.avatar}
                    alt=""
                  />
                  <div id={style.communityContent}>
                    <span id={style.communityName}>{community.name}</span>
                    {community.description.length > 0 ? (
                      <p id={style.communityDescription}>
                        {community.description}
                      </p>
                    ) : null}
                    <span id={style.communityMeta}>{meta}</span>
                  </div>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    id={style.communityChevron}
                    aria-hidden="true"
                    focusable="false"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
