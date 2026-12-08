import { useNavigate } from "@solidjs/router";
import {
  createMemo,
  createSignal,
  Show,
  type Setter,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import FeedHeader from "../../components/(home)/FeedHeader";
import { useAuth } from "../../contexts/AuthContext";
import {
  getNotificationPreferences,
  getSettingsPage,
  updateNotificationPreferences,
  updateProfile,
} from "../../lib/demo";
import {
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_WEBSITE_LENGTH,
  type NotificationPreferences,
  type SettingsProfile,
  type UpdateNotificationPreferencesResult,
  type UpdateProfileResult,
} from "../../types/social";
import style from "../../styles/pages/(home)/settings.module.css";

const AVATAR_FALLBACK: string = "/profile-picture.svg";

const COVER_FALLBACK: string = "/profile-cover.svg";

type FieldEvent = InputEvent & {
  currentTarget: HTMLInputElement;
  target: Element;
};

type BioEvent = InputEvent & {
  currentTarget: HTMLTextAreaElement;
  target: Element;
};

type ToggleEvent = Event & {
  currentTarget: HTMLInputElement;
  target: Element;
};

interface SettingsFormProps {
  profile: SettingsProfile;
}

interface NotificationPreferencesFormProps {
  preferences: NotificationPreferences;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    window.setTimeout(resolve, milliseconds);
  });
}

export default function Settings(): JSX.Element {
  const settings = createMemo<SettingsProfile | null>(() => getSettingsPage());

  return [
    <FeedHeader>
      <h1 id={style.headerTitle}>Settings</h1>
      <p id={style.headerSubtitle}>Manage your profile and notifications.</p>
    </FeedHeader>,
    <Show when={settings()}>
      {(profile) => <SettingsForm profile={profile()} />}
    </Show>,
    <Show when={settings() === null}>
      <section id={style.signedOut}>
        <h2 id={style.signedOutTitle}>Sign in to edit your profile</h2>
        <p id={style.signedOutText}>
          Your settings are only available to a signed-in account.
        </p>
        <a id={style.signedOutLink} href="/login">
          Go to login
        </a>
      </section>
    </Show>,
  ];
}

function SettingsForm(props: SettingsFormProps): JSX.Element {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = createSignal<string>(() => props.profile.name);
  const [bio, setBio] = createSignal<string>(() => props.profile.bio);
  const [website, setWebsite] = createSignal<string>(() => props.profile.website);
  const [avatarUrl, setAvatarUrl] = createSignal<string>(() => props.profile.avatarUrl);
  const [coverUrl, setCoverUrl] = createSignal<string>(() => props.profile.coverUrl);
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [saved, setSaved] = createSignal<boolean>(false);
  const [signOutError, setSignOutError] = createSignal<string | undefined>(
    undefined,
  );

  const avatarPreview = (): string => {
    const value: string = avatarUrl().trim();
    return value === "" ? AVATAR_FALLBACK : value;
  };

  const coverPreview = (): string => {
    const value: string = coverUrl().trim();
    return value === "" ? COVER_FALLBACK : value;
  };

  const clearStatus = (): void => {
    setError(undefined);
    setSaved(false);
  };

  const handleDisplayName = (event: FieldEvent): void => {
    setDisplayName(event.currentTarget.value);
    clearStatus();
  };

  const handleBio = (event: BioEvent): void => {
    setBio(event.currentTarget.value);
    clearStatus();
  };

  const handleWebsite = (event: FieldEvent): void => {
    setWebsite(event.currentTarget.value);
    clearStatus();
  };

  const handleAvatarUrl = (event: FieldEvent): void => {
    setAvatarUrl(event.currentTarget.value);
    clearStatus();
  };

  const handleCoverUrl = (event: FieldEvent): void => {
    setCoverUrl(event.currentTarget.value);
    clearStatus();
  };

  const handleSave = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (pending()) {
      return;
    }
    setPending(true);
    clearStatus();
    await pause(220);
    const result: UpdateProfileResult = updateProfile({
      displayName: displayName(),
      bio: bio(),
      website: website(),
      avatarUrl: avatarUrl(),
      coverUrl: coverUrl(),
    });
    if (result.ok) {
      setSaved(true);
    } else {
      setError(result.error);
    }
    setPending(false);
  };

  const handleSignOut = async (): Promise<void> => {
    setSignOutError(undefined);
    try {
      await logout();
      navigate("/login");
    } catch {
      setSignOutError("Could not sign out. Try again.");
    }
  };

  return (
    <div id={style.settings}>
      <form id={style.profilePanel} onSubmit={handleSave}>
        <header id={style.panelHeader}>
          <h2>Profile</h2>
          <p>Your name, bio, links and images on your public profile.</p>
        </header>
        <div id={style.preview}>
          <img id={style.coverPreview} src={coverPreview()} alt="" />
          <img id={style.avatarPreview} src={avatarPreview()} alt="" />
        </div>
        <label>
          <span>Display name</span>
          <input
            type="text"
            name="displayName"
            maxlength={MAX_DISPLAY_NAME_LENGTH}
            value={displayName()}
            onInput={handleDisplayName}
            disabled={pending()}
            required
          />
        </label>
        <label>
          <span>Bio</span>
          <textarea
            name="bio"
            rows="3"
            maxlength={MAX_BIO_LENGTH}
            value={bio()}
            onInput={handleBio}
            disabled={pending()}
          />
          <span id={style.bioCount} aria-hidden="true">
            {bio().length}/{MAX_BIO_LENGTH}
          </span>
        </label>
        <label>
          <span>Website</span>
          <input
            type="text"
            inputmode="url"
            name="website"
            placeholder="https://example.com"
            maxlength={MAX_WEBSITE_LENGTH}
            value={website()}
            onInput={handleWebsite}
            disabled={pending()}
          />
          <small>
            A domain or a full URL. We add https:// when it is missing.
          </small>
        </label>
        <label>
          <span>Avatar URL</span>
          <input
            type="text"
            inputmode="url"
            name="avatarUrl"
            placeholder="/profile-picture.svg"
            maxlength={MAX_IMAGE_URL_LENGTH}
            value={avatarUrl()}
            onInput={handleAvatarUrl}
            disabled={pending()}
          />
          <small>A full URL or a path starting with /.</small>
        </label>
        <label>
          <span>Cover URL</span>
          <input
            type="text"
            inputmode="url"
            name="coverUrl"
            placeholder="/profile-cover.svg"
            maxlength={MAX_IMAGE_URL_LENGTH}
            value={coverUrl()}
            onInput={handleCoverUrl}
            disabled={pending()}
          />
          <small>A full URL or a path starting with /.</small>
        </label>
        <Show when={error() !== undefined}>
          <p id={style.formError} role="alert">
            {error()}
          </p>
        </Show>
        <Show when={saved()}>
          <p id={style.formSuccess} role="status">
            Profile updated.
          </p>
        </Show>
        <footer id={style.formActions}>
          <button id={style.saveButton} type="submit" disabled={pending()}>
            {pending() ? "Saving..." : "Save changes"}
          </button>
        </footer>
      </form>
      <NotificationSettings />
      <section id={style.accountPanel}>
        <h2>Account</h2>
        <p>These details identify your account and cannot be changed here.</p>
        <dl id={style.accountDetails}>
          <div>
            <dt>Username</dt>
            <dd>@{props.profile.handle}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{props.profile.email}</dd>
          </div>
          <div>
            <dt>Joined</dt>
            <dd>{props.profile.joined}</dd>
          </div>
        </dl>
        <button id={style.signOutButton} type="button" onClick={handleSignOut}>
          Sign out
        </button>
        <Show when={signOutError() !== undefined}>
          <p id={style.signOutError} role="alert">
            {signOutError()}
          </p>
        </Show>
      </section>
    </div>
  );
}

function NotificationSettings(): JSX.Element {
  const preferences = createMemo<NotificationPreferences | null>(() =>
    getNotificationPreferences(),
  );

  return (
    <Show when={preferences()}>
      {(current) => (
        <NotificationPreferencesForm preferences={current()} />
      )}
    </Show>
  );
}

function NotificationPreferencesForm(
  props: NotificationPreferencesFormProps,
): JSX.Element {
  const [likes, setLikes] = createSignal<boolean>(() => props.preferences.likes);
  const [replies, setReplies] = createSignal<boolean>(() => props.preferences.replies);
  const [follows, setFollows] = createSignal<boolean>(() => props.preferences.follows);
  const [reposts, setReposts] = createSignal<boolean>(() => props.preferences.reposts);
  const [mentions, setMentions] = createSignal<boolean>(() => props.preferences.mentions);
  const [pending, setPending] = createSignal<boolean>(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [saved, setSaved] = createSignal<boolean>(false);

  const clearStatus = (): void => {
    setError(undefined);
    setSaved(false);
  };

  const handleToggle = (setter: Setter<boolean>, event: ToggleEvent): void => {
    setter(event.currentTarget.checked);
    clearStatus();
  };

  const handleSave = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (pending()) {
      return;
    }
    setPending(true);
    clearStatus();
    await pause(180);
    const result: UpdateNotificationPreferencesResult =
      updateNotificationPreferences({
        likes: likes(),
        replies: replies(),
        follows: follows(),
        reposts: reposts(),
        mentions: mentions(),
      });
    if (result.ok) {
      setSaved(true);
    } else {
      setError(result.error);
    }
    setPending(false);
  };

  return (
    <form id={style.notificationPanel} onSubmit={handleSave}>
      <input type="hidden" name="form" value="notifications" />
      <header id={style.notificationHeader}>
        <h2>Notifications</h2>
        <p>
          Choose which activity shows up in your notifications. This is stored
          on your account.
        </p>
      </header>
      <label>
        <span>
          <strong>Likes</strong>
          <small>When someone likes your post or comment.</small>
        </span>
        <input
          type="checkbox"
          name="likes"
          checked={likes()}
          onChange={(event) => handleToggle(setLikes, event)}
          disabled={pending()}
        />
      </label>
      <label>
        <span>
          <strong>Replies</strong>
          <small>When someone replies to your post.</small>
        </span>
        <input
          type="checkbox"
          name="replies"
          checked={replies()}
          onChange={(event) => handleToggle(setReplies, event)}
          disabled={pending()}
        />
      </label>
      <label>
        <span>
          <strong>Follows</strong>
          <small>When someone follows you.</small>
        </span>
        <input
          type="checkbox"
          name="follows"
          checked={follows()}
          onChange={(event) => handleToggle(setFollows, event)}
          disabled={pending()}
        />
      </label>
      <label>
        <span>
          <strong>Reposts</strong>
          <small>When someone reposts your post.</small>
        </span>
        <input
          type="checkbox"
          name="reposts"
          checked={reposts()}
          onChange={(event) => handleToggle(setReposts, event)}
          disabled={pending()}
        />
      </label>
      <label>
        <span>
          <strong>Mentions</strong>
          <small>When someone mentions you.</small>
        </span>
        <input
          type="checkbox"
          name="mentions"
          checked={mentions()}
          onChange={(event) => handleToggle(setMentions, event)}
          disabled={pending()}
        />
      </label>
      <Show when={error() !== undefined}>
        <p id={style.notificationError} role="alert">
          {error()}
        </p>
      </Show>
      <Show when={saved()}>
        <p id={style.notificationSuccess} role="status">
          Notification settings updated.
        </p>
      </Show>
      <footer id={style.notificationActions}>
        <button
          id={style.notificationSaveButton}
          type="submit"
          disabled={pending()}
        >
          {pending() ? "Saving..." : "Save notifications"}
        </button>
      </footer>
    </form>
  );
}
