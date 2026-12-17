import type { JSX } from "@solidjs/web";
import SiteFooter from "./SiteFooter";
import SiteHeader from "./SiteHeader";
import style from "../styles/components/MarketingShell.module.css";

export interface MarketingShellProps {
  children: JSX.Element;
}

/** Page frame shared by every marketing route: header, content, footer. */
export default function MarketingShell(props: MarketingShellProps): JSX.Element {
  return (
    <div id={style.marketingShell}>
      <SiteHeader />
      {props.children}
      <SiteFooter />
    </div>
  );
}
