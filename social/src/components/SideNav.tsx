import { createSignal, For, Show } from "solid-js";
import AccountMenu from "./AccountMenu";
import Icon from "./Icon";
import ThemeToggle from "./ThemeToggle";
import { useAuth } from "../contexts/AuthContext";
import style from "../styles/components/SideNav.module.css";

const MESSAGE_HREF: string = import.meta.env.DEV
  ? "http://localhost:3003"
  : "https://message-dvibd.netlify.app/";

const navIcons: ReadonlyArray<{
  href: string;
  label: string;
  icon: "home" | "explore" | "notifications" | "bookmarks" | "settings";
}> = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/explore", label: "Explore", icon: "explore" },
  { href: "/notifications", label: "Notifications", icon: "notifications" },
  { href: "/bookmarks", label: "Bookmarks", icon: "bookmarks" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

function SideNav() {
  const [menuOpen, setMenuOpen] = createSignal(false);
  const { loggedIn, user } = useAuth();

  return (
    <nav id={style.sideNav} aria-label="Primary">
      <Show
        when={loggedIn() === true}
        fallback={[
          <a
            href="/login"
            id={style.navLogin}
            aria-label="Log in"
            data-tooltip="Log in"
          >
            <Icon name="login" />
          </a>,
          <ThemeToggle placement="inline" />,
        ]}
      >
        <ul id={style.navList}>
          <For each={navIcons}>
            {(item) => (
              <li>
                <a
                  href={item.href}
                  aria-label={item.label}
                  data-tooltip={item.label}
                >
                  <Icon name={item.icon} />
                </a>
              </li>
            )}
          </For>
          <li>
            <a href={MESSAGE_HREF} aria-label="Message" data-tooltip="Message">
              <Icon name="message" />
            </a>
          </li>
        </ul>
        <ThemeToggle placement="inline" />
        <button
          type="button"
          id={style.navProfile}
          aria-haspopup="menu"
          aria-expanded={menuOpen() ? "true" : "false"}
          aria-label="Account menu"
          data-tooltip={`@${user()?.username ?? ""}`}
          onClick={() => setMenuOpen(!menuOpen())}
        >
          <img
            src={user()?.avatarUrl ?? "/profile-picture.svg"}
            alt="profile picture"
          />
        </button>
        <Show when={menuOpen()}>
          <AccountMenu onClose={() => setMenuOpen(false)} />
        </Show>
      </Show>
    </nav>
  );
}

export default SideNav;
