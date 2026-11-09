import { A } from "@solidjs/router";
import type { JSX } from "solid-js";
import moreIcon from "../../../assets/components/post/header/more.svg?raw";
import style from "../../../styles/components/(home)/post/Header.module.css";

interface HeaderProps {
  avatar?: string;
  name: string;
  handle: string;
  time: string;
  edited?: boolean;
  canEdit?: boolean;
  onEdit?: () => void;
}

export default function Header(props: HeaderProps): JSX.Element {
  const avatar = (): string => props.avatar ?? "/profile-picture.svg";
  const profileHref = (): string => `/@${encodeURIComponent(props.handle)}`;
  const editMode = (): boolean =>
    props.canEdit === true && props.onEdit !== undefined;
  const handleEdit = (): void => {
    props.onEdit?.();
  };
  return (
    <header id={style.postHeader}>
      <img id={style.postHeaderAvatar} src={avatar()} alt={`${props.name} avatar`} />
      <div id={style.postHeaderMeta}>
        <p id={style.postHeaderName}>
          <A id={style.postHeaderNameLink} href={profileHref()}>
            {props.name}
          </A>
        </p>
        <p id={style.postHeaderTime}>
          <A id={style.postHeaderHandle} href={profileHref()}>
            @{props.handle}
          </A>
          <span>{props.time}</span>
          {props.edited === true ? (
            <span id={style.postHeaderEdited}>edited</span>
          ) : null}
        </p>
      </div>
      <button
        type="button"
        aria-label={editMode() ? "Edit post" : "More options"}
        title={editMode() ? "Edit post" : undefined}
        id={style.postHeaderMore}
        onClick={editMode() ? handleEdit : undefined}
      >
        <span id={style.moreIcon} innerHTML={moreIcon} />
      </button>
    </header>
  );
}
