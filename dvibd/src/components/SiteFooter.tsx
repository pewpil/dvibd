import type { JSX } from "@solidjs/web";
import { env } from "virtual:solid-env/client";
import BrandMark from "./BrandMark";
import ThemeToggle from "./ThemeToggle";
import style from "../styles/components/SiteFooter.module.css";

/**
 * Marketing footer: Apps, Explore and Account columns plus the theme toggle
 * on desktop; two stacked link rows on mobile.
 */
export default function SiteFooter(): JSX.Element {
  return (
    <footer id={style.siteFooter}>
      <div id={style.footerTop}>
        <div id={style.brandColumn}>
          <a id={style.brandRow} href="/" aria-label="dvibd home">
            <BrandMark brand="dvibd" size={40} />
            <span>dvibd</span>
          </a>
          <p id={style.tagline}>Two apps for the quiet part of the internet.</p>
        </div>
        <nav id={style.linkColumns} aria-label="Footer">
          <div id={style.appsColumn}>
            <h2>Apps</h2>
            <ul>
              <li>
                <a href={env.VITE_SOCIAL_URL}>social</a>
              </li>
              <li>
                <a href={env.VITE_MESSAGE_URL}>message</a>
              </li>
            </ul>
          </div>
          <div id={style.exploreColumn}>
            <h2>Explore</h2>
            <ul>
              <li>
                <a href="/">Home</a>
              </li>
              <li class={style.productsItem}>
                <a href="/#products">Products</a>
              </li>
              <li>
                <a href="/about">About</a>
              </li>
              <li>
                <a href="/contact">Contact</a>
              </li>
            </ul>
          </div>
          <div id={style.accountColumn}>
            <h2>Account</h2>
            <ul>
              <li>
                <a href="/login">Log in</a>
              </li>
              <li>
                <a href="/signup">Sign up</a>
              </li>
            </ul>
          </div>
        </nav>
        <div id={style.themeSlot}>
          <ThemeToggle />
        </div>
      </div>
      <div id={style.footerBottom}>
        <span>dvibd</span>
        <span>Indigo dusk</span>
      </div>
    </footer>
  );
}
