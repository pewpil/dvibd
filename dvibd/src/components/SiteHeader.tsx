import type { JSX } from "@solidjs/web";
import { createSignal, onSettled } from "solid-js";
import { isServer } from "@solidjs/web";
import { useLocation } from "@solidjs/router";
import { env } from "virtual:solid-env/client";
import BrandMark from "./BrandMark";
import Button from "./Button";
import ThemeToggle from "./ThemeToggle";
import style from "../styles/components/SiteHeader.module.css";

/**
 * Floating glass header: 1408 x 72 on desktop, 64 high bar with a menu sheet
 * below 60em. Links to the product apps come from the typed client env.
 */
export default function SiteHeader(): JSX.Element {
  const [menuOpen, setMenuOpen] = createSignal<boolean>(false);
  const [stuck, setStuck] = createSignal<boolean>(false);
  const location = useLocation();
  let menuButton: HTMLButtonElement | undefined;

  onSettled(() => {
    if (isServer) {
      return;
    }
    const update = (): void => {
      setStuck(window.scrollY > 8);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  });

  const closeMenu = (): void => {
    setMenuOpen(false);
  };

  const toggleMenu = (): void => {
    setMenuOpen((open: boolean): boolean => !open);
  };

  const isActive = (path: string): boolean => location.pathname === path;

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && menuOpen()) {
      setMenuOpen(false);
      menuButton?.focus();
    }
  };

  return (
    <header
      id={style.siteHeader}
      class={stuck() ? style.stuck : undefined}
      onKeyDown={handleKeyDown}
    >
      <div id={style.headerBar}>
        <a id={style.brand} href="/" aria-label="dvibd home">
          <BrandMark brand="dvibd" size={40} />
          <span id={style.brandName}>dvibd</span>
        </a>
        <nav id={style.desktopNav} aria-label="Primary">
          <a href="/#products">Products</a>
          <a href={env.VITE_SOCIAL_URL}>social</a>
          <a href={env.VITE_MESSAGE_URL}>message</a>
          <a
            class={isActive("/about") ? style.active : undefined}
            href="/about"
            aria-current={isActive("/about") ? "page" : undefined}
          >
            About
          </a>
          <a
            class={isActive("/contact") ? style.active : undefined}
            href="/contact"
            aria-current={isActive("/contact") ? "page" : undefined}
          >
            Contact
          </a>
        </nav>
        <div id={style.headerActions}>
          <ThemeToggle />
          <Button variant="secondary" href="/login">
            Log in
          </Button>
          <Button variant="primary" href="/signup">
            Sign up
          </Button>
        </div>
        <div id={style.mobileActions}>
          <ThemeToggle />
          <button
            id={style.menuButton}
            ref={(element: HTMLButtonElement) => {
              menuButton = element;
            }}
            class={menuOpen() ? style.isOpen : undefined}
            type="button"
            aria-label={menuOpen() ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen() ? "true" : "false"}
            aria-controls={style.menuSheet}
            onClick={toggleMenu}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
      </div>
      <div
        id={style.menuSheet}
        class={menuOpen() ? style.menuOpen : undefined}
        aria-hidden={menuOpen() ? undefined : "true"}
      >
        <div id={style.menuDivider} />
        <nav id={style.mobileNav} aria-label="Mobile">
          <a href="/#products" onClick={closeMenu}>
            Products
          </a>
          <a href={env.VITE_SOCIAL_URL} onClick={closeMenu}>
            social
          </a>
          <a href={env.VITE_MESSAGE_URL} onClick={closeMenu}>
            message
          </a>
          <a href="/about" onClick={closeMenu}>
            About
          </a>
          <a href="/contact" onClick={closeMenu}>
            Contact
          </a>
        </nav>
        <div id={style.menuAccount}>
          <Button variant="secondary" href="/login" onClick={closeMenu}>
            Log in
          </Button>
          <Button variant="primary" href="/signup" onClick={closeMenu}>
            Sign up
          </Button>
        </div>
      </div>
    </header>
  );
}
