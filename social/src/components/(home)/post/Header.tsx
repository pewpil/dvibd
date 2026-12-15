import { createEffect, createSignal, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { useAuth } from "../../../contexts/AuthContext";
import Icon from "../../Icon";
import style from "../../../styles/components/(home)/post/Header.module.css";

interface HeaderProps {
  avatar?: string;
  name: string;
  handle: string;
  time: string;
  edited?: boolean;
  canEdit?: boolean;
  isOwn?: boolean;
  onEdit?: () => void;
  onMenuOpenChange?: (open: boolean) => void;
}

export default function Header(props: HeaderProps): JSX.Element {
  let trigger: HTMLButtonElement | undefined;
  let menuElement: HTMLDivElement | undefined;
  const navigate = useNavigate();
  const { loggedIn } = useAuth();
  const [menuOpen, setMenuOpen] = createSignal<boolean>(false);
  const avatar = (): string => props.avatar ?? "/profile-picture.svg";
  const profileHref = (): string => `/@${encodeURIComponent(props.handle)}`;
  const editMode = (): boolean =>
    props.canEdit === true && props.onEdit !== undefined;

  const setOpen = (open: boolean): void => {
    setMenuOpen(open);
    props.onMenuOpenChange?.(open);
  };

  const toggleMenu = (): void => {
    if (loggedIn() === false) {
      navigate("/login");
      return;
    }
    setOpen(!menuOpen());
  };

  const closeMenu = (): void => {
    setOpen(false);
  };

  const closeMenuWithFocus = (): void => {
    closeMenu();
    trigger?.focus();
  };

  const menuButtons = (): HTMLButtonElement[] => {
    if (menuElement === undefined) {
      return [];
    }
    return Array.from(
      menuElement.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
  };

  const focusMenuItem = (index: number): void => {
    const items: HTMLButtonElement[] = menuButtons();
    if (items.length === 0) {
      return;
    }
    const target: HTMLButtonElement | undefined =
      items[((index % items.length) + items.length) % items.length];
    target?.focus();
  };

  const moveFocus = (offset: number): void => {
    const items: HTMLButtonElement[] = menuButtons();
    if (items.length === 0) {
      return;
    }
    const active: Element | null = document.activeElement;
    const current: number = items.findIndex(
      (item: HTMLButtonElement): boolean => item === active,
    );
    focusMenuItem(current === -1 ? 0 : current + offset);
  };

  const handleEditSelect = (): void => {
    closeMenu();
    props.onEdit?.();
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (!menuOpen()) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenuWithFocus();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusMenuItem(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusMenuItem(menuButtons().length - 1);
    }
  };

  createEffect(
    () => menuOpen(),
    (open: boolean) => {
      if (!open) {
        return;
      }
      queueMicrotask((): void => {
        menuButtons()[0]?.focus();
      });
    },
  );

  return (
    <header id={style.postHeader}>
      <img
        id={style.postHeaderAvatar}
        src={avatar()}
        alt={`${props.name} avatar`}
      />
      <div id={style.postHeaderMeta}>
        <p id={style.postHeaderName}>
          <a id={style.postHeaderNameLink} href={profileHref()}>
            {props.name}
          </a>
        </p>
        <p id={style.postHeaderTime}>
          <a id={style.postHeaderHandle} href={profileHref()}>
            @{props.handle}
          </a>
          <span>{props.time}</span>
          <Show when={props.edited === true}>
            <span id={style.postHeaderEdited}>edited</span>
          </Show>
        </p>
      </div>
      <div id={style.postHeaderMenuWrap} onKeyDown={handleKeyDown}>
        <button
          ref={trigger}
          type="button"
          id={style.postHeaderMore}
          aria-label="More options"
          aria-haspopup={loggedIn() === false ? undefined : "menu"}
          aria-expanded={
            loggedIn() === false
              ? undefined
              : menuOpen()
                ? "true"
                : "false"
          }
          onClick={toggleMenu}
        >
          <span id={style.moreIcon}><Icon name="more" /></span>
        </button>
        <Show when={menuOpen()}>
          <div
            id={style.postMenuBackdrop}
            role="presentation"
            onClick={closeMenu}
          />
          <div
            ref={menuElement}
            id={style.postMenu}
            role="menu"
            aria-label="Post options"
          >
            <Show when={editMode()}>
              <button type="button" role="menuitem" onClick={handleEditSelect}>
                <span data-menu-icon aria-hidden="true"><Icon name="edit" /></span>
                Edit post
              </button>
            </Show>
            <button type="button" role="menuitem" onClick={closeMenuWithFocus}>
              <span data-menu-icon aria-hidden="true"><Icon name="notInterested" /></span>
              Not Interested
            </button>
            <Show when={props.isOwn !== true}>
              <button
                type="button"
                role="menuitem"
                onClick={closeMenuWithFocus}
              >
                <span data-menu-icon aria-hidden="true"><Icon name="follow" /></span>
                Follow @{props.handle}
              </button>
            </Show>
            <button type="button" role="menuitem" onClick={closeMenuWithFocus}>
              <span data-menu-icon aria-hidden="true"><Icon name="mute" /></span>
              Mute
            </button>
            <button type="button" role="menuitem" onClick={closeMenuWithFocus}>
              <span data-menu-icon aria-hidden="true"><Icon name="block" /></span>
              Block
            </button>
            <button type="button" role="menuitem" onClick={closeMenuWithFocus}>
              <span data-menu-icon aria-hidden="true"><Icon name="impression" /></span>
              Impression
            </button>
            <button type="button" role="menuitem" onClick={closeMenuWithFocus}>
              <span data-menu-icon aria-hidden="true"><Icon name="report" /></span>
              Report
            </button>
          </div>
        </Show>
      </div>
    </header>
  );
}
