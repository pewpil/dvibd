import { useAuth } from "../contexts/AuthContext";
import Icon from "./Icon";
import style from "../styles/components/AccountMenu.module.css";

interface AccountMenuProps {
  onClose: () => void;
}

export default function AccountMenu(props: AccountMenuProps) {
  const { logout, user } = useAuth();
  const profileHref = (): string => {
    const handle: string | undefined = user()?.username;
    return handle === undefined
      ? "/"
      : `/@${encodeURIComponent(handle)}`;
  };
  const handleSignOut = (): void => {
    // The menu has no error surface; a failed request keeps the session and
    // the signed-in shell, so the failure is not destructive.
    void logout().catch(() => undefined);
    props.onClose();
  };
  return (
    <div id={style.accountMenu} role="menu" aria-label="Account">
      <div
        id={style.menuBackdrop}
        role="presentation"
        aria-hidden="true"
        onClick={() => props.onClose()}
      />
      <a
        href={profileHref()}
        id={style.menuAccount}
        role="menuitem"
        onClick={() => props.onClose()}
      >
        <img src={user()?.avatarUrl ?? "/profile-picture.svg"} alt="" />
        <span id={style.menuAccountText}>
          <span id={style.menuName}>
            {user()?.displayName ?? user()?.username}
          </span>
          <span id={style.menuHandle}>@{user()?.username}</span>
        </span>
      </a>
      <hr id={style.menuDivider} />
      <a
        href={profileHref()}
        id={style.menuItem}
        role="menuitem"
        onClick={() => props.onClose()}
      >
        <span id={style.menuIcon}><Icon name="profile" /></span>
        Go to profile
      </a>
      <a
        href="/login"
        id={style.menuItem}
        role="menuitem"
        onClick={() => props.onClose()}
      >
        <span id={style.menuIcon}><Icon name="addAccount" /></span>
        Add another account
      </a>
      <button
        type="button"
        id={style.menuItem}
        role="menuitem"
        onClick={handleSignOut}
      >
        <span id={style.menuIcon}><Icon name="signOut" /></span>
        Sign out
      </button>
    </div>
  );
}
