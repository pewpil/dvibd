import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";
import BrandMark from "../../components/BrandMark";
import Button from "../../components/Button";
import MarketingShell from "../../components/MarketingShell";
import style from "../../styles/pages/(gui)/notFound.module.css";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound(): JSX.Element {
  return (
    <MarketingShell>
      <Title>Page not found</Title>
      <main id={style.notFound}>
        <div id={style.markSlot}>
          <BrandMark brand="dvibd" size={64} />
        </div>
        <p id={style.code}>404</p>
        <h1>Page not found</h1>
        <p id={style.body}>The page you asked for does not exist.</p>
        <div id={style.buttonSlot}>
          <Button variant="primary" href="/">
            Back to dvibd
          </Button>
        </div>
      </main>
    </MarketingShell>
  );
}
