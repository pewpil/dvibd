import type { JSX } from "@solidjs/web";
import BrandMark from "./BrandMark";
import Button from "./Button";
import style from "../styles/components/ProductCard.module.css";

export interface ProductCardProps {
  app: "social" | "message";
  title: string;
  description: string;
  actionLabel: string;
  href: string;
}

export default function ProductCard(props: ProductCardProps): JSX.Element {
  return (
    <article id={style.productCard}>
      <header id={style.productHead}>
        <BrandMark brand={props.app} size={64} />
        <span id={style.productName}>{props.app}</span>
      </header>
      <h3 id={style.productTitle}>{props.title}</h3>
      <p id={style.productBody}>{props.description}</p>
      <div id={style.productAction}>
        <Button variant="ghost" href={props.href}>
          {props.actionLabel}
        </Button>
      </div>
    </article>
  );
}
